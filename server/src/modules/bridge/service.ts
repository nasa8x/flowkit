import { writeFile } from "node:fs/promises";
import type { Emitter } from "mitt";
import type { AppEvents } from "../../plugins/events";
import { fetchWithTimeout } from "../../workers/helpers";

// ── Interfaces ──────────────────────────────────────────────────

interface PendingRequest {
	resolve: (value: any) => void;
	reject: (reason: Error) => void;
	timer: ReturnType<typeof setTimeout>;
}

interface ConnectionWaiter {
	resolve: () => void;
	reject: (err: Error) => void;
	timer: ReturnType<typeof setTimeout>;
}

// ── Constants ───────────────────────────────────────────────────

const RECONNECT_WAIT_MS = 10 * 60 * 1000; // 10 phút
const DEFAULT_TIMEOUT_MS = 300_000; // 5 phút
const HEALTH_CHECK_INTERVAL_MS = 30_000; // 30 giây
const HEARTBEAT_TIMEOUT_MS = 60_000; // 60 giây
const READY_TIMEOUT_MS = 10_000; // 10 giây

// ── BridgeService ───────────────────────────────────────────────

/**
 * Hợp nhất FlowService + FlowGateway thành một lớp duy nhất.
 * Quản lý kết nối WebSocket tới extension, gửi request/chờ response,
 * và xử lý health check / ready timeout.
 */
export class BridgeService {
	private extensionSocket: any | null = null;
	private readonly pendingRequests = new Map<string, PendingRequest>();
	private connectionWaiters: ConnectionWaiter[] = [];
	private _isReady = false;
	private lastHeartbeat = 0;
	private healthCheckInterval: ReturnType<typeof setInterval> | null = null;
	private readyTimeout: ReturnType<typeof setTimeout> | null = null;

	constructor(private readonly emitter: Emitter<AppEvents>) {}

	// ── Socket Management (từ FlowService) ──────────────────────

	/** Lưu socket mới, đánh thức tất cả các jobs đang chờ kết nối */
	setExtensionSocket(socket: any): void {
		this.extensionSocket = socket;
		console.log("[Bridge] Extension connected via WebSocket");

		// Đánh thức tất cả các jobs đang chờ kết nối
		if (this.connectionWaiters.length > 0) {
			console.log(
				`[Bridge] Waking up ${this.connectionWaiters.length} pending request(s) waiting for extension connection.`,
			);
			for (const waiter of this.connectionWaiters) {
				clearTimeout(waiter.timer);
				waiter.resolve();
			}
			this.connectionWaiters = [];
		}
	}

	/** Kiểm tra socket hiện tại có phải là socket đang active không */
	isCurrentSocket(socket: any): boolean {
		return !!this.extensionSocket && this.extensionSocket.id === socket.id;
	}

	/** Xoá socket, reject tất cả pending requests (KHÔNG reject connectionWaiters) */
	clearExtensionSocket(): void {
		this.extensionSocket = null;
		console.warn("[Bridge] Extension disconnected");

		// Reject all pending requests (đã gửi đi và đang chờ response)
		for (const [, pending] of this.pendingRequests) {
			pending.reject(new Error("Extension disconnected"));
			clearTimeout(pending.timer);
		}
		this.pendingRequests.clear();
		// KHÔNG reject connectionWaiters — để chúng tiếp tục chờ reconnect
	}

	/** Kiểm tra extension đã kết nối chưa (readyState = OPEN) */
	get isConnected(): boolean {
		// Bun ServerWebSocket readyState: 0 = CONNECTING, 1 = OPEN, 2 = CLOSING, 3 = CLOSED
		return !!this.extensionSocket && this.extensionSocket.readyState === 1;
	}

	/**
	 * Chờ extension kết nối lại (tối đa waitMs).
	 * Nếu extension connect trong thời gian chờ → resolve.
	 * Nếu hết thời gian → reject với lỗi.
	 */
	private waitForConnection(waitMs: number): Promise<void> {
		if (this.isConnected) return Promise.resolve();

		return new Promise<void>((resolve, reject) => {
			const timer = setTimeout(() => {
				const index = this.connectionWaiters.findIndex((w) => w.timer === timer);
				if (index !== -1) this.connectionWaiters.splice(index, 1);
				reject(new Error("Extension not connected (timed out waiting for reconnection)"));
			}, waitMs);

			this.connectionWaiters.push({ resolve, reject, timer });
		});
	}

	// ── Request/Response (từ FlowService) ───────────────────────

	/**
	 * Gửi request tới extension qua WebSocket và chờ response.
	 * Nếu extension chưa kết nối, chờ tối đa 10 phút thay vì throw ngay.
	 */
	async sendRequest(type: string, params: any, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<any> {
		// Nếu extension chưa kết nối, chờ tối đa 10 phút
		if (!this.isConnected) {
			console.warn(
				`[Bridge] Extension not connected. Waiting up to 10 minutes for reconnection before sending ${type}...`,
			);
			await this.waitForConnection(RECONNECT_WAIT_MS);
			console.log(`[Bridge] Extension reconnected. Resuming ${type} request.`);
		}

		const id = crypto.randomUUID();

		// Tạo Promise thay vì RxJS Subject
		const promise = new Promise<any>((resolve, reject) => {
			const timer = setTimeout(() => {
				this.pendingRequests.delete(id);
				reject(new Error(`Request ${type} (${id}) timed out after ${timeoutMs}ms`));
			}, timeoutMs);

			this.pendingRequests.set(id, { resolve, reject, timer });
		});

		try {
			console.log(`[Bridge] Sending ${type} request ${id} to extension`);

			// Double-check: socket có thể chuyển sang CLOSING giữa lúc check và send
			if (!this.isConnected) {
				throw new Error("Extension disconnected before send");
			}

			this.extensionSocket!.send(JSON.stringify({ id, type, params }));

			// Đợi phản hồi với timeout
			const result = await promise;
			console.log(`[Bridge] Received response for request ${id}`);
			return result;
		} catch (error: any) {
			console.error(`[Bridge] Request ${type} (${id}) failed: ${error.message}`);
			throw error;
		} finally {
			// Dọn dẹp nếu chưa được xoá bởi timeout
			const pending = this.pendingRequests.get(id);
			if (pending) {
				clearTimeout(pending.timer);
				this.pendingRequests.delete(id);
			}
		}
	}

	/** Xử lý phản hồi từ extension — resolve hoặc reject pending request */
	handleExtensionResponse(data: any): void {
		const { id, error } = data;
		if (id && this.pendingRequests.has(id)) {
			const pending = this.pendingRequests.get(id)!;
			clearTimeout(pending.timer);
			this.pendingRequests.delete(id);

			if (error) {
				pending.reject(new Error(error));
			} else {
				pending.resolve(data);
			}
		}
	}

	// ── API Methods (ported từ FlowService) ─────────────────────

	async createProject(payload: { projectTitle: string; toolName?: string }): Promise<any> {
		return this.sendRequest("CREATE_PROJECT", payload);
	}

	async generateImages(payload: any): Promise<any> {
		return this.sendRequest("GENERATE_IMAGE", payload);
	}

	async editImage(payload: any): Promise<any> {
		return this.sendRequest("GENERATE_IMAGE", { ...payload, isEdit: true });
	}

	async generateVideo(payload: any): Promise<any> {
		return this.sendRequest("GENERATE_VIDEO", payload);
	}

	async upscaleVideo(payload: any): Promise<any> {
		return this.sendRequest("UPSCALE_VIDEO", payload);
	}

	async getMedia(payload: { mediaId: string }): Promise<any> {
		return this.sendRequest("GET_MEDIA", payload);
	}

	async uploadImage(payload: {
		base64Data: string;
		mimeType: string;
		projectId: string;
		fileName: string;
	}): Promise<any> {
		return this.sendRequest("UPLOAD_IMAGE", payload);
	}

	async checkVideoStatus(payload: { operations?: any[]; media?: any[] }): Promise<any> {
		return this.sendRequest("CHECK_VIDEO_STATUS", payload);
	}

	async generateAudio(payload: {
		dialog?: string;
		voice: string;
		reference?: string;
		projectId?: string;
		modelKey?: string;
		generationType?: string;
		speaker?: string;
	}): Promise<any> {
		return this.sendRequest("GENERATE_AUDIO", payload);
	}

	/** Tải media từ extension về local file (dùng fetch thay vì axios) */
	async downloadMediaLocally(mediaId: string, outPath: string): Promise<string> {
		console.log(`[Bridge] Requesting media info from extension for ${mediaId}...`);

		// Yêu cầu Extension gọi GET_MEDIA
		const mediaInfo = await this.getMedia({ mediaId });
		// Dữ liệu trả về có thể nằm trong mediaInfo.data.uri hoặc url
		const downloadUrl = mediaInfo?.data?.uri || mediaInfo?.data?.url;

		if (!downloadUrl) {
			throw new Error(`Could not find download URL in media info: ${JSON.stringify(mediaInfo)}`);
		}

		console.log(`[Bridge] Downloading media from: ${downloadUrl.substring(0, 50)}...`);

		// Tải ảnh từ Link gốc (KHÔNG dùng Token) — dùng fetch thay vì axios
		const response = await fetchWithTimeout(downloadUrl);
		if (!response.ok) {
			throw new Error(`Download failed with status ${response.status}: ${response.statusText}`);
		}

		const buffer = await response.arrayBuffer();
		await writeFile(outPath, Buffer.from(buffer));
		console.log(`[Bridge] Successfully downloaded media to ${outPath}`);

		return `file://${outPath}`;
	}

	// ── WebSocket Gateway (từ FlowGateway) ──────────────────────

	/** Xử lý khi extension kết nối — gửi callback_secret, bắt đầu health check */
	handleConnection(ws: any): void {
		console.log("[Bridge] Extension connected to WebSocket");
		this.setExtensionSocket(ws);
		this.lastHeartbeat = Date.now();

		// Gửi callback secret (giả lập giống Python)
		ws.send(
			JSON.stringify({
				type: "callback_secret",
				secret: `nest-flow-secret-${Date.now()}`,
			}),
		);

		// Bắt đầu health check để phát hiện zombie connections
		this.startHealthCheck(ws);

		// Auto-resume queue nếu READY không đến trong 10s
		this.scheduleReadyTimeout();
	}

	/** Xử lý khi extension ngắt kết nối */
	handleDisconnect(ws: any): void {
		if (this.isCurrentSocket(ws)) {
			console.log("[Bridge] Active Extension disconnected from WebSocket");
			this.clearExtensionSocket();
			this.stopHealthCheck();
			this.clearReadyTimeout();

			if (this._isReady) {
				this._isReady = false;
				this.emitter.emit("extension.disconnected");
			}
		} else {
			console.log("[Bridge] Zombie/Old Extension disconnected. Ignoring.");
		}
	}

	/** Xử lý message từ extension — READY, ping/pong, heartbeat, hoặc response */
	processMessage(ws: any, rawData: any): void {
		let data: any;
		if (typeof rawData === "string") {
			try {
				data = JSON.parse(rawData);
			} catch {
				console.error(
					`[Bridge] Failed to parse extension message: ${String(rawData).substring(0, 100)}`,
				);
				return;
			}
		} else {
			data = rawData;
		}

		// Track heartbeat từ mọi loại message ping/heartbeat
		if (data.type === "ping" || data.type === "heartbeat") {
			this.lastHeartbeat = Date.now();
		}

		if (data.type !== "ping" && data.type !== "heartbeat") {
			console.debug(`[Bridge] Received message type from extension: ${data.type}`);
		}

		if (data.type === "READY") {
			this.clearReadyTimeout();
			if (!this._isReady) {
				this._isReady = true;
				this.emitter.emit("extension.ready");
			}
			return;
		}

		if (data.type === "PAUSE") {
			this.emitter.emit("extension.pause");
			return;
		}

		if (data.type === "RESUME") {
			this.emitter.emit("extension.resume");
			return;
		}

		if (data.type === "ping") {
			ws.send(JSON.stringify({ type: "pong" }));
			return;
		}

		if (data.type === "heartbeat") {
			return;
		}

		// Xử lý phản hồi cho các request đang chờ
		this.handleExtensionResponse(data);
	}

	// ── Health Check (từ FlowGateway) ───────────────────────────

	/** Kiểm tra heartbeat mỗi 30s, đóng connection nếu > 60s không nhận được */
	private startHealthCheck(ws: any): void {
		this.stopHealthCheck();
		this.healthCheckInterval = setInterval(() => {
			const elapsed = Date.now() - this.lastHeartbeat;
			if (elapsed > HEARTBEAT_TIMEOUT_MS) {
				console.warn(
					`[Bridge] Extension heartbeat timeout (${Math.round(elapsed / 1000)}s). Closing zombie connection.`,
				);
				ws.close();
			}
		}, HEALTH_CHECK_INTERVAL_MS);
	}

	private stopHealthCheck(): void {
		if (this.healthCheckInterval) {
			clearInterval(this.healthCheckInterval);
			this.healthCheckInterval = null;
		}
	}

	// ── Ready Timeout (từ FlowGateway) ──────────────────────────

	/** Nếu 10s sau connect vẫn chưa nhận READY, auto-resume queue */
	private scheduleReadyTimeout(): void {
		this.clearReadyTimeout();
		this.readyTimeout = setTimeout(() => {
			if (this.isConnected && !this._isReady) {
				console.warn(
					"[Bridge] Extension connected but READY not received after 10s. Auto-resuming queue.",
				);
				this._isReady = true;
				this.emitter.emit("extension.ready");
			}
		}, READY_TIMEOUT_MS);
	}

	private clearReadyTimeout(): void {
		if (this.readyTimeout) {
			clearTimeout(this.readyTimeout);
			this.readyTimeout = null;
		}
	}
}
