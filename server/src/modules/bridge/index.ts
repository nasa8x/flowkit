import Elysia from "elysia";
import type { BridgeService } from "./service";

/**
 * Bridge module — REST endpoints + WebSocket cho giao tiếp với extension.
 * Sử dụng factory function vì cần inject BridgeService (stateful).
 */
export function createBridgeModule(bridgeService: BridgeService) {
	return new Elysia({ name: "bridge" })
		.group("/ext", (app) =>
			app
				.post("/callback", ({ body }) => {
					if (body && (body as any).id) {
						bridgeService.handleExtensionResponse(body);
						return { status: "ok" };
					}
					return { status: "ignored" };
				})
				.post("/test-image", ({ body }) => bridgeService.generateImages(body))
				.post("/test-video", ({ body }) => bridgeService.generateVideo(body))
				.post("/test-video-i2v", ({ body }) => bridgeService.generateVideo(body))
				.post("/test-audio", ({ body }) => bridgeService.generateAudio(body as any))
				.post("/test-upload", ({ body }) => bridgeService.uploadImage(body as any)),
		)
		.ws("/ws/flow", {
			open(ws) {
				bridgeService.handleConnection(ws);
			},
			message(ws, data) {
				bridgeService.processMessage(ws, data);
			},
			close(ws) {
				bridgeService.handleDisconnect(ws);
			},
		});
}
