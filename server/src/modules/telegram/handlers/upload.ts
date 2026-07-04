import * as fs from "node:fs";
import * as path from "node:path";
import type { Bot } from "grammy";
import { fetchWithTimeout } from "../../../workers/helpers";
import type { BotDeps, UploadSession } from "../types";

// ── Upload Handlers ─────────────────────────────────────────────

function isAdmin(adminIds: number[], userId?: number, chatId?: number): boolean {
	if (adminIds.length === 0) return true;
	if (userId && adminIds.includes(userId)) return true;
	if (chatId && adminIds.includes(chatId)) return true;
	return false;
}

export function registerUploadHandlers(
	bot: Bot,
	deps: BotDeps,
	uploadSessions: Map<string, UploadSession>,
) {
	// Xử lý ảnh gửi vào trong phiên upload
	bot.on("message:photo", async (ctx) => {
		if (!isAdmin(deps.adminIds, ctx.from?.id, ctx.chat?.id)) return;

		const chatId = ctx.chat?.id;
		const messageThreadId = ctx.message?.message_thread_id;
		const sessionKey = `${chatId}_${messageThreadId || ""}`;

		const session = uploadSessions.get(sessionKey);
		if (!session) return;

		const photo = ctx.message.photo;
		if (!photo || photo.length === 0) return;

		// Lấy ảnh có độ phân giải cao nhất
		const highestResPhoto = photo[photo.length - 1];

		try {
			const file = await ctx.api.getFile(highestResPhoto.file_id);
			const fileUrl = `https://api.telegram.org/file/bot${bot.token}/${file.file_path}`;

			const uploadDir = path.join(process.cwd(), "uploads");
			if (!fs.existsSync(uploadDir)) {
				fs.mkdirSync(uploadDir, { recursive: true });
			}

			const fileName = `${crypto.randomUUID()}.jpg`;
			const localPath = path.join(uploadDir, fileName);

			// Tải ảnh về local bằng fetch (thay vì axios)
			const response = await fetchWithTimeout(fileUrl);
			if (!response.ok) throw new Error(`Failed to download: ${response.statusText}`);

			const buffer = await response.arrayBuffer();
			fs.writeFileSync(localPath, Buffer.from(buffer));

			session.files.push(`file://${localPath}`);
		} catch (error) {
			console.error("[Bot] Failed to download photo:", error);
		}
	});

	// Xử lý file JSON gửi kèm caption /create
	bot.on("message:document", async (ctx) => {
		if (!isAdmin(deps.adminIds, ctx.from?.id, ctx.chat?.id)) return;

		const document = ctx.message.document;
		const caption = ctx.message.caption || "";
		const chatId = ctx.chat?.id;

		if (!document || !chatId) return;

		// Bỏ qua nếu caption không phải là /create
		if (caption.trim() !== "/create") return;

		if (document.mime_type !== "application/json" && !document.file_name?.endsWith(".json")) {
			await ctx.reply("❌ File tải lên phải là định dạng JSON.");
			return;
		}

		const msg = await ctx.reply("⏳ Đang xử lý file JSON...");

		try {
			const file = await ctx.api.getFile(document.file_id);
			const fileUrl = `https://api.telegram.org/file/bot${bot.token}/${file.file_path}`;

			const response = await fetchWithTimeout(fileUrl);
			if (!response.ok) throw new Error(`Failed to fetch file: ${response.statusText}`);
			const payload = (await response.json()) as any;

			if (!payload.metadata) payload.metadata = {};

			// Cập nhật message_thread_id (Topic ID) nếu đang ở trong Topic
			const messageThreadId = ctx.message?.message_thread_id;
			if (messageThreadId) {
				payload.metadata.message_thread_id = messageThreadId;
			}

			// Lưu lại chatId
			payload.metadata.chat_id = chatId.toString();

			// Import generate từ workflow
			const { generate } = await import("../../videos/workflow");

			const em = deps.getEm();

			// Gọi generate trực tiếp — cần bridgeService nhưng ở đây chỉ dùng em
			// Tạm thời dùng pattern đơn giản: import workflow.generate
			const video = await generate(em, deps.bridgeService, deps.requestQueue, payload);

			await ctx.api.editMessageText(
				chatId,
				msg.message_id,
				`🚀 Đã nạp kịch bản vào Queue thành công!\n🎬 **Video ID:** ${video.id}\n📝 **Tiêu đề:** ${video.title || "Không có tiêu đề"}\n\nHệ thống đang render, xin vui lòng chờ...`,
			);
		} catch (error: any) {
			console.error("[Bot] Error processing JSON document:", error);
			await ctx.api.editMessageText(
				chatId,
				msg.message_id,
				`❌ Lỗi xử lý file JSON: ${error.message}`,
			);
		}
	});
}
