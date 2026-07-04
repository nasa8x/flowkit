import type { Bot } from "grammy";
import { InlineKeyboard } from "grammy";
import { MediaType, ProcessStatus } from "../../../constants/enums";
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

// ── Commands ────────────────────────────────────────────────────

export function registerCommands(
	bot: Bot,
	deps: BotDeps,
	uploadSessions: Map<string, UploadSession>,
) {
	// /start
	bot.command("start", async (ctx) => {
		if (!isAdmin(deps.adminIds, ctx.from?.id, ctx.chat?.id)) {
			return ctx.reply("⛔ Bạn không có quyền truy cập Bot này.");
		}
		await ctx.reply(
			"🌿 Chào mừng đến với Tinh Linh Thảo Dược Control Panel!\nSử dụng lệnh: /thaoduoc <tên cây thuốc> để tự động sinh kịch bản và làm video.",
		);
	});

	// Skill commands
	bot.command(
		[
			"chuot",
			"thaoduoc",
			"duongsinh",
			"trietly",
			"giadinh",
			"phatphap",
			"bong",
			"conhan",
			"dongluc",
			"fashion",
		],
		async (ctx) => {
			const chatType = ctx.chat?.type;
			const chatId = ctx.chat?.id;

			if (!isAdmin(deps.adminIds, ctx.from?.id, chatId)) {
				if (chatType === "private") {
					return ctx.reply("⛔ Vui lòng sử dụng trong Nhóm (Group) chính thức.");
				}
			}
			if (!chatId) return;

			const messageText = ctx.message?.text || "";
			const match = messageText.match(/^\/([a-zA-Z0-9_]+)\s*(.*)/s);
			if (!match) return;

			const command = match[1].toLowerCase();
			const topic = match[2].trim();

			if (!topic) {
				return ctx.reply(`⚠️ Vui lòng cung cấp chủ đề. Ví dụ: /${command} Chủ đề của bạn`);
			}

			try {
				const messageThreadId = ctx.message?.message_thread_id;

				// Fashion: mở phiên upload ảnh
				if (command === "fashion") {
					const sessionKey = `${chatId}_${messageThreadId || ""}`;
					uploadSessions.set(sessionKey, {
						command,
						topic,
						chatId: chatId.toString(),
						messageThreadId,
						files: [],
					});

					const keyboard = new InlineKeyboard().text(
						"✅ Xong, bắt đầu tạo!",
						`finish_upload_${sessionKey}`,
					);

					return ctx.reply(
						`📸 Phiên tạo video đã mở cho lệnh /${command}!\n\n🔹 Chủ đề: ${topic}\n\nHãy gửi các ảnh đính kèm (có thể gửi nhiều ảnh cùng lúc). Khi hoàn tất, hãy bấm vào nút bên dưới để bắt đầu.`,
						{ reply_markup: keyboard },
					);
				}

				// Các lệnh skill khác: tạo AgentCommand
				const metadata: Record<string, any> = { chat_id: chatId.toString() };
				if (messageThreadId) metadata.message_thread_id = messageThreadId;

				const em = deps.getEm();
				const cmd = em.create(AgentCommand, {
					command,
					text: topic,
					metadata,
					status: ProcessStatus.PENDING,
				} as any);
				await em.persist(cmd).flush();

				await ctx.reply(
					`✅ Lệnh ${command.toUpperCase()} đã được đưa vào kho chờ!\n⏳ Đang chờ AI Agent quét và xử lý...`,
				);
			} catch (error: any) {
				console.error("[Bot] Error in skill command:", error);
				await ctx.reply(`❌ Lỗi xảy ra: ${error.message}`);
			}
		},
	);

	// /retry
	bot.command("retry", async (ctx) => {
		if (!isAdmin(deps.adminIds, ctx.from?.id, ctx.chat?.id)) {
			return ctx.reply("⛔ Bạn không có quyền thực hiện lệnh này.");
		}

		const msg = await ctx.reply("⏳ Đang kiểm tra và retry các job bị lỗi...");

		try {
			const em = deps.getEm();
			const result = await VideosService.retryAllFailed(em, deps.requestQueue);
			if (result.success) {
				await ctx.api.editMessageText(
					ctx.chat.id,
					msg.message_id,
					`✅ **Hoàn tất:** ${result.message}`,
				);
			} else {
				await ctx.api.editMessageText(
					ctx.chat.id,
					msg.message_id,
					`ℹ️ **Thông báo:** ${result.message}`,
				);
			}
		} catch (error: any) {
			console.error("[Bot] Error in /retry command:", error);
			await ctx.api.editMessageText(
				ctx.chat.id,
				msg.message_id,
				`❌ Lỗi khi retry: ${error.message}`,
			);
		}
	});

	// /list
	bot.command("list", async (ctx) => {
		if (!isAdmin(deps.adminIds, ctx.from?.id, ctx.chat?.id)) {
			return ctx.reply("⛔ Bạn không có quyền thực hiện lệnh này.");
		}

		try {
			const em = deps.getEm();
			const videos = await VideosService.findLatestVideos(em, 20);
			if (videos.length === 0) {
				return ctx.reply("📭 Hiện chưa có video nào trong hệ thống.");
			}

			const keyboard = new InlineKeyboard();
			for (const video of videos) {
				keyboard.text(`🎬 ${video.title} [${video.status}]`, `view_video:${video.id}`).row();
			}

			await ctx.reply(
				"📚 <b>Danh sách 20 video mới nhất:</b>\nBấm vào một video để xem chi tiết và các tùy chọn:",
				{ parse_mode: "HTML", reply_markup: keyboard },
			);
		} catch (error: any) {
			console.error("[Bot] Error in /list command:", error);
			await ctx.reply(`❌ Lỗi khi lấy danh sách video: ${error.message}`);
		}
	});

	// /pending
	bot.command("pending", async (ctx) => {
		if (!isAdmin(deps.adminIds, ctx.from?.id, ctx.chat?.id)) {
			return ctx.reply("⛔ Bạn không có quyền thực hiện lệnh này.");
		}

		try {
			const em = deps.getEm();
			const videos = await VideosService.findUnfinishedVideos(em, 20);
			if (videos.length === 0) {
				return ctx.reply("🎉 Tuyệt vời! Hiện không có video nào đang chờ hoặc bị lỗi.");
			}

			const keyboard = new InlineKeyboard();
			for (const video of videos) {
				keyboard.text(`🎬 ${video.title} [${video.status}]`, `view_video:${video.id}`).row();
			}

			await ctx.reply(
				"⏳ <b>Danh sách 20 video chưa hoàn thành:</b>\nBấm vào một video để xem chi tiết và các tùy chọn:",
				{ parse_mode: "HTML", reply_markup: keyboard },
			);
		} catch (error: any) {
			console.error("[Bot] Error in /pending command:", error);
			await ctx.reply(`❌ Lỗi khi lấy danh sách video: ${error.message}`);
		}
	});

	// /cleanup
	bot.command("cleanup", async (ctx) => {
		if (!isAdmin(deps.adminIds, ctx.from?.id, ctx.chat?.id)) {
			return ctx.reply("⛔ Bạn không có quyền thực hiện lệnh này.");
		}

		const daysStr = ctx.match?.trim();
		if (!daysStr || Number.isNaN(Number(daysStr))) {
			return ctx.reply("⚠️ Vui lòng nhập số ngày hợp lệ. Ví dụ: /cleanup 7");
		}

		const days = Number.parseInt(daysStr, 10);
		const pendingMsg = await ctx.reply(`⏳ Đang xử lý xóa các video cũ hơn ${days} ngày...`);

		try {
			const em = deps.getEm();
			const result = await VideosService.removeOldVideos(em, deps.requestQueue, days);
			await ctx.api.editMessageText(
				ctx.chat.id,
				pendingMsg.message_id,
				`✅ Đã xóa thành công ${result.deletedCount} video cũ hơn ${days} ngày.`,
			);
		} catch (error: any) {
			console.error("[Bot] Error in /cleanup command:", error);
			await ctx.api.editMessageText(
				ctx.chat.id,
				pendingMsg.message_id,
				`❌ Lỗi khi xóa video: ${error.message}`,
			);
		}
	});

	// /assets
	bot.command("assets", async (ctx) => {
		if (!isAdmin(deps.adminIds, ctx.from?.id, ctx.chat?.id)) {
			return ctx.reply("⛔ Bạn không có quyền thực hiện lệnh này.");
		}

		const seriesName = ctx.match?.trim() || undefined;

		try {
			const em = deps.getEm();
			const assets = await VideosService.getAssets(em, seriesName);
			if (assets.length === 0) {
				return ctx.reply(
					seriesName
						? `Không tìm thấy nhân vật nào trong series <b>${seriesName}</b>.`
						: "Không tìm thấy nhân vật nào trong hệ thống.",
					{ parse_mode: "HTML" },
				);
			}

			let message = seriesName
				? `🎭 <b>Danh sách nhân vật (Series: ${seriesName}):</b>\n\n`
				: "🎭 <b>Danh sách nhân vật (Mới nhất):</b>\n\n";
			const keyboard = new InlineKeyboard();

			for (const char of assets) {
				if (message.length > 3500) {
					message += "\n... (Danh sách quá dài đã bị cắt bớt)";
					break;
				}

				const statusIcon =
					char.status === ProcessStatus.COMPLETED
						? "✅"
						: char.status === ProcessStatus.FAILED
							? "❌"
							: "⏳";

				let typeStr = "CHARACTER";
				if (char.type === MediaType.FILE) typeStr = "FILE";
				if (char.type === MediaType.FRAME) typeStr = "FRAME";
				if (char.type === MediaType.COVER) typeStr = "COVER";

				message += `🔹 <b>${char.name}</b> - [${typeStr}] <code>${statusIcon}</code>\n`;
				if (char.prompt) message += `   📝 <i>${escapeHtml(truncateText(char.prompt, 100))}</i>\n`;
				if (char.url) message += `   🖼️ <a href="${char.url}">Xem ảnh</a>\n`;
				message += "\n";

				keyboard.text("✏️ Sửa thoại", `edit_dialogue:${char.id}`);
				keyboard.text("✨ Regen", `regen_media:${char.id}`);
				keyboard.row();
			}

			await ctx.reply(message, {
				parse_mode: "HTML",
				reply_markup: keyboard,
				link_preview_options: { is_disabled: true },
			});
		} catch (e: any) {
			console.error("[Bot] Error fetching assets", e);
			await ctx.reply(`❌ Có lỗi xảy ra: ${e.message}`);
		}
	});

	// /error
	bot.command("error", async (ctx) => {
		if (!isAdmin(deps.adminIds, ctx.from?.id, ctx.chat?.id)) {
			return ctx.reply("⛔ Bạn không có quyền thực hiện lệnh này.");
		}

		try {
			const em = deps.getEm();
			const videos = await VideosService.findLatestFailedVideos(em, 20);
			if (videos.length === 0) {
				return ctx.reply("🎉 Tuyệt vời! Hiện không có video nào bị lỗi trong hệ thống.");
			}

			const keyboard = new InlineKeyboard();
			for (const video of videos) {
				keyboard.text(`🎬 ${video.title} [${video.status}]`, `view_video:${video.id}`).row();
			}

			await ctx.reply(
				"🚨 <b>Danh sách 20 video lỗi mới nhất:</b>\nBấm vào một video để xem chi tiết và các tùy chọn:",
				{ parse_mode: "HTML", reply_markup: keyboard },
			);
		} catch (error: any) {
			console.error("[Bot] Error in /error command:", error);
			await ctx.reply(`❌ Lỗi khi lấy danh sách video lỗi: ${error.message}`);
		}
	});
}
