import { Bot } from "grammy";
import type { Emitter } from "mitt";
import type { AppEvents } from "../../plugins/events";
import { AiService } from "../../services/ai";
import * as VideosService from "../videos/service";
import { registerCallbacks } from "./handlers/callbacks";
import { registerCommands } from "./handlers/commands";
import { registerEventHandlers } from "./handlers/events";
import { registerUploadHandlers } from "./handlers/upload";
import type { BotDeps, UploadSession } from "./types";

// ── Helper ──────────────────────────────────────────────────────

function isAdmin(adminIds: number[], userId?: number, chatId?: number): boolean {
	if (adminIds.length === 0) return true;
	if (userId && adminIds.includes(userId)) return true;
	if (chatId && adminIds.includes(chatId)) return true;
	return false;
}

// ── Bot Factory ─────────────────────────────────────────────────

export function createBot(token: string, emitter: Emitter<AppEvents>, deps: BotDeps): Bot {
	const bot = new Bot(token);
	const uploadSessions = new Map<string, UploadSession>();

	// Đăng ký menu commands
	bot.api
		.setMyCommands([
			{ command: "chuot", description: "Tự động làm video về Chuột" },
			{ command: "trietly", description: "Tự động làm video về Triết Lý" },
			{ command: "phatphap", description: "Tự động làm video về Phật Pháp" },
			{ command: "bong", description: "Tự động làm video về Gia đình Bông" },
			{ command: "conhan", description: "Tự động làm video về Cổ Nhân" },
			{ command: "retry", description: "Thử lại các job bị lỗi" },
			{ command: "list", description: "Danh sách 20 video mới nhất" },
			{ command: "error", description: "Danh sách 20 video lỗi mới nhất" },
			{ command: "pending", description: "Danh sách 20 video chưa hoàn thành" },
			{ command: "cleanup", description: "Xóa video cũ, VD: /cleanup 7" },
		])
		.catch((err) => console.error("[Bot] Failed to register Telegram commands", err));

	// 1. Command handlers
	registerCommands(bot, deps, uploadSessions);

	// 2. Callback query (inline button) handlers
	registerCallbacks(bot, deps, uploadSessions);

	// 3. Upload handlers (photo + document)
	registerUploadHandlers(bot, deps, uploadSessions);

	// 4. Event handlers (mitt → Telegram notifications)
	registerEventHandlers(bot, emitter, deps);

	// 5. Text handler LAST (catch-all: reply-based dialogue editing + AI chat)
	const aiService = new AiService();

	bot.on("message:text", async (ctx) => {
		if (!isAdmin(deps.adminIds, ctx.from?.id, ctx.chat?.id)) return;

		const text = ctx.message.text || "";
		const replyToMessage = ctx.message.reply_to_message;

		// Reply-based dialogue editing: nếu reply một tin nhắn có [ID: xxx]
		if (replyToMessage && "text" in replyToMessage && replyToMessage.text) {
			const match = replyToMessage.text.match(/\[ID: (.+)\]/);
			if (match?.[1]) {
				const mediaId = match[1].trim();
				await ctx.reply(`🔄 Đang cập nhật lời thoại và regenerate Cảnh ${mediaId}...`);
				try {
					const em = deps.getEm();
					await VideosService.updateMediaDialogue(em, mediaId, text);
					await VideosService.regenerateMedia(em, deps.requestQueue, mediaId);
					await ctx.reply(`✅ Đã cập nhật và đẩy Cảnh ${mediaId} vào hàng chờ!`);
				} catch (e: any) {
					await ctx.reply(`❌ Lỗi cập nhật thoại: ${e.message}`);
				}
				return;
			}
		}

		// Bỏ qua các lệnh có dấu /
		if (text.startsWith("/")) return;

		const chatId = ctx.chat?.id;
		if (!chatId) return;

		// Hiển thị trạng thái "đang gõ..."
		await ctx.api.sendChatAction(chatId, "typing");

		try {
			const response = await aiService.chatWithAI(text);
			await ctx.reply(response);
		} catch (e: any) {
			await ctx.reply(`❌ ${e.message}`);
		}
	});

	// Global error handler
	bot.catch((err) => {
		const ctx = err.ctx;
		console.error(`[Bot] Error while handling update ${ctx.update.update_id}:`, err.error);
	});

	return bot;
}
