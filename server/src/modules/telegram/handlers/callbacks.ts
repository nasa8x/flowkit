import type { Bot } from "grammy";
import { InlineKeyboard } from "grammy";
import { ProcessStatus } from "../../../constants/enums";
import { AgentCommand } from "../../../entities/command";
import * as VideosService from "../../videos/service";
import type { BotDeps, UploadSession } from "../types";
import { escapeHtml, truncateText } from "../utils";

// ── Helper ──────────────────────────────────────────────────────

function isAdmin(adminIds: number[], userId?: number, chatId?: number): boolean {
	if (adminIds.length === 0) return true;
	if (userId && adminIds.includes(userId)) return true;
	if (chatId && adminIds.includes(chatId)) return true;
	return false;
}

// ── Callbacks ───────────────────────────────────────────────────

export function registerCallbacks(
	bot: Bot,
	deps: BotDeps,
	uploadSessions: Map<string, UploadSession>,
) {
	// retry_video:id
	bot.callbackQuery(/^retry_video:(.+)$/, async (ctx) => {
		if (!isAdmin(deps.adminIds, ctx.from?.id, ctx.chat?.id)) {
			return ctx.answerCallbackQuery({ text: "⛔ Bạn không có quyền.", show_alert: true });
		}
		const videoId = ctx.match[1];
		await ctx
			.answerCallbackQuery({ text: "Đang đẩy lệnh Retry Video..." })
			.catch((e) => console.warn(e.message));
		try {
			const em = deps.getEm();
			await VideosService.retryVideo(em, deps.requestQueue, videoId);
			await ctx.reply(
				`✅ Đã thực thi lệnh Retry cho toàn bộ Video <code>${videoId}</code>. Vui lòng chờ...`,
				{ parse_mode: "HTML" },
			);
		} catch (e: any) {
			await ctx.reply(`❌ Lỗi Retry Video: ${e.message}`);
		}
	});

	// delete_video:id
	bot.callbackQuery(/^delete_video:(.+)$/, async (ctx) => {
		if (!isAdmin(deps.adminIds, ctx.from?.id, ctx.chat?.id)) {
			return ctx.answerCallbackQuery({ text: "⛔ Bạn không có quyền.", show_alert: true });
		}
		const videoId = ctx.match[1];
		await ctx
			.answerCallbackQuery({ text: "Đang tiến hành xoá Video..." })
			.catch((e) => console.warn(e.message));
		try {
			const em = deps.getEm();
			await VideosService.removeVideo(em, deps.requestQueue, videoId);
			await ctx.deleteMessage();
			await ctx.reply(
				`✅ Đã xóa thành công video <code>${videoId}</code> cùng toàn bộ dữ liệu liên quan.`,
				{ parse_mode: "HTML" },
			);
		} catch (e: any) {
			await ctx.reply(`❌ Lỗi khi xoá Video: ${e.message}`);
		}
	});

	// retry_media:id
	bot.callbackQuery(/^retry_media:(.+)$/, async (ctx) => {
		if (!isAdmin(deps.adminIds, ctx.from?.id, ctx.chat?.id)) {
			return ctx.answerCallbackQuery({ text: "⛔ Bạn không có quyền.", show_alert: true });
		}
		const mediaId = ctx.match[1];
		await ctx
			.answerCallbackQuery({ text: "Đang đẩy lệnh Retry Cảnh..." })
			.catch((e) => console.warn(e.message));
		try {
			const em = deps.getEm();
			await VideosService.retryMedia(em, deps.requestQueue, mediaId);
			await ctx.reply(
				`✅ Đã thực thi lệnh Retry cho Cảnh <code>${mediaId}</code>. Vui lòng chờ...`,
				{ parse_mode: "HTML" },
			);
		} catch (e: any) {
			await ctx.reply(`❌ Lỗi Retry Cảnh: ${e.message}`);
		}
	});

	// edit_dialogue:id — yêu cầu reply với lời thoại mới
	bot.callbackQuery(/^edit_dialogue:(.+)$/, async (ctx) => {
		if (!isAdmin(deps.adminIds, ctx.from?.id, ctx.chat?.id)) {
			return ctx.answerCallbackQuery({ text: "⛔ Bạn không có quyền.", show_alert: true });
		}
		const mediaId = ctx.match[1];
		await ctx.answerCallbackQuery().catch((e) => console.warn(e.message));
		await ctx.reply(
			`✍️ *Vui lòng nhập lời thoại mới cho cảnh này bằng cách Reply tin nhắn này.*\n\n[ID: ${mediaId}]`,
			{ parse_mode: "Markdown", reply_markup: { force_reply: true } },
		);
	});

	// regen_media:id
	bot.callbackQuery(/^regen_media:(.+)$/, async (ctx) => {
		if (!isAdmin(deps.adminIds, ctx.from?.id, ctx.chat?.id)) {
			return ctx.answerCallbackQuery({ text: "⛔ Bạn không có quyền.", show_alert: true });
		}
		const mediaId = ctx.match[1];
		await ctx
			.answerCallbackQuery({ text: "Đang đẩy lệnh Regenerate Cảnh..." })
			.catch((e) => console.warn(e.message));
		try {
			const em = deps.getEm();
			await VideosService.regenerateMedia(em, deps.requestQueue, mediaId);
			await ctx.reply(
				`✅ Đã thực thi lệnh Regenerate cho Cảnh <code>${mediaId}</code>. Vui lòng chờ...`,
				{ parse_mode: "HTML" },
			);
		} catch (e: any) {
			await ctx.reply(`❌ Lỗi Regenerate Cảnh: ${e.message}`);
		}
	});

	// view_video:id — hiển thị chi tiết video + danh sách cảnh
	bot.callbackQuery(/^view_video:(.+)$/, async (ctx) => {
		if (!isAdmin(deps.adminIds, ctx.from?.id, ctx.chat?.id)) {
			return ctx.answerCallbackQuery({ text: "⛔ Bạn không có quyền.", show_alert: true });
		}
		const videoId = ctx.match[1];
		await ctx
			.answerCallbackQuery({ text: "Đang tải thông tin video..." })
			.catch((e) => console.warn(e.message));

		try {
			const em = deps.getEm();
			const video = await VideosService.findOneVideo(em, videoId);
			if (!video) {
				return ctx.reply("❌ Không tìm thấy video này.");
			}

			const scenes = await VideosService.getScenes(em, video.id);
			const sortedScenes = scenes.sort((a, b) => a.index - b.index);

			let message = `🎬 <b>Video:</b> <code>${escapeHtml(video.title)}</code>\n`;
			message += `📌 <b>ID:</b> <code>${video.id}</code>\n`;
			message += `📊 <b>Trạng thái:</b> <code>${video.status}</code>\n`;
			message += `🕒 <b>Ngày tạo:</b> ${video.crt.toLocaleString("vi-VN")}\n\n`;
			message += "📝 <b>Danh sách cảnh:</b>\n";

			const keyboard = new InlineKeyboard();

			for (const scene of sortedScenes) {
				if (message.length > 3500) {
					message += "\n... (Danh sách quá dài đã bị cắt bớt)";
					break;
				}
				message += `🔹 <b>Cảnh ${scene.index + 1}:</b> <code>${scene.status}</code>\n`;
				if (scene.step) message += `   ⚙️ <b>Step:</b> <code>${scene.step}</code>\n`;
				if (scene.error)
					message += `   ❌ <b>Lỗi:</b> ${escapeHtml(truncateText(scene.error, 300))}\n`;
				const dialogText =
					scene.dialogs && scene.dialogs.length > 0
						? scene.dialogs.map((d: any) => d.text).join(" | ")
						: scene.dialogue;
				if (dialogText)
					message += `   💬 <b>Thoại:</b> <i>${escapeHtml(truncateText(dialogText, 150))}</i>\n`;
				message += "\n";

				// Thêm nút cho mỗi cảnh
				keyboard
					.text(`🔄 Retry Cảnh ${scene.index + 1}`, `retry_media:${scene.id}`)
					.text(`✏️ Sửa thoại Cảnh ${scene.index + 1}`, `edit_dialogue:${scene.id}`)
					.text(`✨ Regen Cảnh ${scene.index + 1}`, `regen_media:${scene.id}`)
					.row();
			}

			keyboard
				.text("🔄 Retry toàn bộ Video", `retry_video:${video.id}`)
				.text("🗑️ Xoá Video", `delete_video:${video.id}`)
				.row();

			await ctx.reply(message, { parse_mode: "HTML", reply_markup: keyboard });
		} catch (e: any) {
			await ctx.reply(`❌ Lỗi tải video: ${e.message}`);
		}
	});

	// finish_upload_{sessionKey} — chốt phiên upload và tạo lệnh
	bot.callbackQuery(/^finish_upload_(.+)$/, async (ctx) => {
		if (!isAdmin(deps.adminIds, ctx.from?.id, ctx.chat?.id)) {
			return ctx.answerCallbackQuery({ text: "⛔ Bạn không có quyền thao tác.", show_alert: true });
		}

		const sessionKey = ctx.match[1];
		const session = uploadSessions.get(sessionKey);

		if (!session) {
			return ctx.reply("❌ Phiên upload không tồn tại hoặc đã chốt.");
		}

		try {
			const metadata: Record<string, any> = { chat_id: session.chatId.toString() };
			if (session.messageThreadId) metadata.message_thread_id = session.messageThreadId;

			if (session.files.length > 0) {
				metadata.assets = session.files.map((file) => ({ type: "FILE", url: file }));
			}

			const em = deps.getEm();
			const cmd = em.create(AgentCommand, {
				command: session.command,
				text: session.topic,
				metadata,
				status: ProcessStatus.PENDING,
			} as any);
			await em.persist(cmd).flush();
			uploadSessions.delete(sessionKey);

			await ctx.api.editMessageText(
				ctx.chat!.id,
				ctx.callbackQuery.message?.message_id ?? 0,
				`✅ Đã chốt ${session.files.length} ảnh!\nLệnh ${session.command.toUpperCase()} đã được đưa vào kho chờ!\n⏳ Đang chờ AI Agent quét và xử lý...`,
			);
		} catch (error: any) {
			console.error("[Bot] Error in finish_upload:", error);
			await ctx.reply(`❌ Lỗi xảy ra: ${error.message}`);
		}
	});
}
