import * as fs from "node:fs";
import type { Bot } from "grammy";
import { InlineKeyboard } from "grammy";
import type { Emitter } from "mitt";
import { ProcessStatus } from "../../../constants/enums";
import { AgentCommand } from "../../../entities/command";
import type { AppEvents } from "../../../plugins/events";
import * as VideosService from "../../videos/service";
import type { BotDeps } from "../types";
import { escapeHtml } from "../utils";
// ── Event Handlers ──────────────────────────────────────────────

export function registerEventHandlers(bot: Bot, emitter: Emitter<AppEvents>, deps: BotDeps) {
	// ── video.completed ─────────────────────────────────────────
	emitter.on("video.completed", async (data) => {
		if (!data) return;

		const em = deps.getEm();
		const video = await em.findOne((await import("../../../entities/video")).Video, data.videoId);
		if (!video) return;

		// Ưu tiên: metadata.chat_id → groupChatId → adminIds[0]
		const chatId =
			data.chatId ||
			video.metadata?.chat_id ||
			video.metadata?.telegramChatId ||
			deps.groupChatId ||
			(deps.adminIds.length > 0 ? deps.adminIds[0] : null);

		if (!chatId) return;

		try {
			const titleText = video.title || "";
			const descriptionText = video.description || "Không có";
			let tiktokTitle = escapeHtml(titleText.replace(/\\n/g, "\n"));
			let youtubeDescription = escapeHtml(descriptionText.replace(/\\n/g, "\n"));

			if (video.hashtags && Array.isArray(video.hashtags) && video.hashtags.length > 0) {
				const hashtagsLine = `\n\n${escapeHtml(video.hashtags.join(" "))}`;
				tiktokTitle += hashtagsLine;
				if (descriptionText !== "Không có") {
					youtubeDescription += hashtagsLine;
				}
			}

			const caption =
				`📝 <b>Tiêu đề:</b>\n` +
				`<pre>${escapeHtml(titleText.replace(/\\n/g, "\n"))}</pre>\n\n` +
				`📱 <b>Tiêu đề TikTok:</b>\n` +
				`<pre>${tiktokTitle}</pre>\n\n` +
				`🏷️ <b>Từ khóa:</b>\n` +
				`<pre>${escapeHtml((video.keyword || "Không có").replace(/\\n/g, "\n"))}</pre>\n\n` +
				`📖 <b>Mô tả (YouTube):</b>\n` +
				`<pre>${youtubeDescription}</pre>`;

			const messageThreadId =
				data.messageThreadId || video.metadata?.message_thread_id || undefined;

			if (video.finalVideoUrl?.startsWith("file://")) {
				const filePath = video.finalVideoUrl.replace("file://", "");

				await bot.api.sendMessage(chatId, caption, {
					parse_mode: "HTML",
					message_thread_id: messageThreadId,
				});

				// Gửi các ảnh Cover nếu có
				const covers = await VideosService.getCovers(em, video.id);
				if (covers && covers.length > 0) {
					const mediaGroup = covers
						.map((cover) => {
							const coverPath = cover.url?.replace("file://", "") || "";
							if (cover.url?.startsWith("file://") && coverPath && fs.existsSync(coverPath)) {
								return {
									type: "photo" as const,
									media: new (require("grammy").InputFile)(coverPath),
									parse_mode: "HTML" as const,
								};
							}
							if (cover.url && !cover.url.startsWith("file://")) {
								return {
									type: "photo" as const,
									media: cover.url,
									parse_mode: "HTML" as const,
								};
							}
							return null;
						})
						.filter(Boolean) as any[];

					if (mediaGroup.length > 0) {
						await bot.api.sendMediaGroup(chatId, mediaGroup, {
							message_thread_id: messageThreadId,
						});
					}
				}

				// Gửi video
				const { InputFile } = await import("grammy");
				await bot.api.sendVideo(chatId, new InputFile(filePath), {
					message_thread_id: messageThreadId,
				});
			} else {
				await bot.api.sendMessage(
					chatId,
					`${caption}\n\n<i>Các cảnh đã được upscale xong, bạn kiểm tra ở thư mục output nhé!</i>`,
					{ parse_mode: "HTML", message_thread_id: messageThreadId },
				);
			}
		} catch (e) {
			console.error("[Bot] Failed to send completed video to Telegram", e);
		}
	});

	// ── video.needs_auto_retry ──────────────────────────────────
	emitter.on("video.needs_auto_retry", async (data) => {
		if (!data) return;

		try {
			const em = deps.getEm();
			const video = await em.findOne((await import("../../../entities/video")).Video, data.videoId);
			if (!video) return;

			const scenes = await VideosService.getScenes(em, video.id);
			const sortedScenes = scenes.sort((a, b) => a.index - b.index);
			let scenesInfo = "\n\n📝 <b>Danh sách chi tiết các cảnh lỗi:</b>\n";

			for (const scene of sortedScenes) {
				if (scene.status === "FAILED") {
					scenesInfo += `🎬 <b>Cảnh ${scene.index + 1}</b> (<code>${scene.id}</code>):\n`;
					if (scene.step) scenesInfo += `⚙️ <b>Step:</b> <code>${scene.step}</code>\n`;
					if (scene.error) scenesInfo += `❌ <b>Lỗi:</b> ${escapeHtml(scene.error)}\n`;
					const dialogText =
						scene.dialogs && scene.dialogs.length > 0
							? scene.dialogs.map((d: any) => d.text).join(" | ")
							: scene.dialogue;
					scenesInfo += `💬 <b>Thoại:</b> <i>${escapeHtml(dialogText) || "(Không có)"}</i>\n\n`;
				}
			}

			await VideosService.retryVideo(em, deps.requestQueue, video.id);

			for (const adminId of deps.adminIds) {
				try {
					await bot.api.sendMessage(
						adminId,
						`🔄 <b>Tự động retry:</b> Video "${escapeHtml(video.title)}" có cảnh lỗi, hệ thống đang tự động chạy lại (1 lần duy nhất)...${scenesInfo}`,
						{ parse_mode: "HTML" },
					);
				} catch (err: any) {
					console.error(
						`[Bot] Failed to send auto retry notice to admin ${adminId}: ${err.message}`,
					);
				}
			}
		} catch (e) {
			console.error(`[Bot] Failed to auto retry video ${data.videoId}`, e);
		}
	});

	// ── video.needs_manual_retry ────────────────────────────────
	emitter.on("video.needs_manual_retry", async (data) => {
		if (!data) return;

		try {
			const em = deps.getEm();
			const video = await em.findOne((await import("../../../entities/video")).Video, data.videoId);
			if (!video) return;

			const scenes = await VideosService.getScenes(em, video.id);
			const sortedScenes = scenes.sort((a, b) => a.index - b.index);
			let scenesInfo = "\n\n📝 <b>Danh sách chi tiết các cảnh lỗi:</b>\n";
			const keyboard = new InlineKeyboard();

			for (const scene of sortedScenes) {
				if (scene.status === "FAILED") {
					scenesInfo += `🎬 <b>Cảnh ${scene.index + 1}:</b>\n`;
					if (scene.step) scenesInfo += `⚙️ <b>Step:</b> <code>${scene.step}</code>\n`;
					if (scene.error) scenesInfo += `❌ <b>Lỗi:</b> ${escapeHtml(scene.error)}\n`;
					const dialogText =
						scene.dialogs && scene.dialogs.length > 0
							? scene.dialogs.map((d: any) => d.text).join(" | ")
							: scene.dialogue;
					scenesInfo += `💬 <b>Thoại:</b> <i>${escapeHtml(dialogText) || "(Không có)"}</i>\n\n`;

					keyboard
						.text(`🔄 Retry Cảnh ${scene.index + 1}`, `retry_media:${scene.id}`)
						.text(`✏️ Sửa thoại Cảnh ${scene.index + 1}`, `edit_dialogue:${scene.id}`)
						.text(`✨ Regen Cảnh ${scene.index + 1}`, `regen_media:${scene.id}`)
						.row();
				}
			}

			keyboard
				.text("🔄 Retry toàn bộ Video", `retry_video:${video.id}`)
				.text("🗑️ Xoá Video", `delete_video:${video.id}`)
				.row();

			for (const adminId of deps.adminIds) {
				try {
					await bot.api.sendMessage(
						adminId,
						`❌ <b>Báo động:</b> Video: <code>${video.id}</code> "${escapeHtml(video.title)}" vẫn bị lỗi sau khi đã tự động retry.\n👉 Hãy gõ lệnh <code>/retry</code> hoặc bấm vào các nút bên dưới để tiếp tục cứu hộ nhé!${scenesInfo}`,
						{ parse_mode: "HTML", reply_markup: keyboard },
					);
				} catch (err: any) {
					console.error(
						`[Bot] Failed to send manual retry notice to admin ${adminId}: ${err.message}`,
					);
				}
			}
		} catch (e) {
			console.error("[Bot] Failed to send manual retry notice", e);
		}
	});

	// ── extension.disconnected ──────────────────────────────────
	emitter.on("extension.disconnected", async () => {
		if (deps.adminIds.length > 0) {
			try {
				await bot.api.sendMessage(
					deps.adminIds[0],
					"🔴 <b>Cảnh báo:</b> Extension đã mất kết nối!\nHệ thống BullMQ đã tự động TẠM DỪNG (Pause) để bảo toàn dữ liệu. Vui lòng kiểm tra lại trình duyệt Chrome.",
					{ parse_mode: "HTML" },
				);
			} catch (e) {
				console.error("[Bot] Failed to send disconnect notice", e);
			}
		}
	});

	// ── extension.ready ─────────────────────────────────────────
	emitter.on("extension.ready", async () => {
		if (deps.adminIds.length > 0) {
			try {
				await bot.api.sendMessage(
					deps.adminIds[0],
					"🟢 <b>Tin vui:</b> Extension đã kết nối lại thành công!\nHàng đợi BullMQ đã được TIẾP TỤC (Resume). Các tiến trình đang chạy bình thường.",
					{ parse_mode: "HTML" },
				);
			} catch (e) {
				console.error("[Bot] Failed to send ready notice", e);
			}
		}
	});

	// ── agent.command.updated ───────────────────────────────────
	emitter.on("agent.command.updated", async (data) => {
		if (!data) return;
		const chatId = data.chatId;
		if (!chatId) return;

		try {
			const messageThreadId = data.messageThreadId;
			let msg = "";

			if (data.status === ProcessStatus.COMPLETED) {
				let videoDetails = "";
				// Tìm AgentCommand để lấy videoId
				const em = deps.getEm();
				const cmd = await em.findOne(AgentCommand, data.commandId);
				if (cmd?.videoId) {
					try {
						const video = await VideosService.findOneVideo(em, cmd.videoId);
						if (video) {
							videoDetails = `\n🎬 <b>Tiêu đề:</b> ${escapeHtml(video.title) || "Không có"}\n🎞️ <b>Số cảnh:</b> ${video.totalScenes || 0}`;
						}
					} catch (_err) {
						// ignore
					}
				}
				const cmdText = cmd?.command || "unknown";
				msg = `✅ <b>Hoàn tất xử lý lệnh:</b> /${cmdText}\n💬${videoDetails}\n\nAgent đã phân tích xong kịch bản và nạp vào hàng đợi render video! 🎬`;
			} else if (data.status === ProcessStatus.FAILED) {
				const em = deps.getEm();
				const cmd = await em.findOne(AgentCommand, data.commandId);
				msg = `❌ <b>Lệnh thất bại:</b> /${cmd?.command || "unknown"}\n💬 <b>Chủ đề:</b> ${escapeHtml(cmd?.text)}\n\n<b>Lỗi:</b> ${escapeHtml(cmd?.result) || "Lỗi không xác định"}`;
			}

			if (msg) {
				await bot.api.sendMessage(chatId, msg, {
					parse_mode: "HTML",
					message_thread_id: messageThreadId,
				});
			}
		} catch (e) {
			console.error("[Bot] Failed to send agent command status update to Telegram", e);
		}
	});
}
