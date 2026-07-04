import Elysia from "elysia";
import type { Emitter } from "mitt";
import mitt from "mitt";

export type AppEvents = {
	"extension.ready": undefined;
	"extension.disconnected": undefined;
	"extension.pause": undefined;
	"extension.resume": undefined;
	"video.completed": { videoId: string; chatId?: string | number; messageThreadId?: number };
	"video.needs_auto_retry": { videoId: string };
	"video.needs_manual_retry": { videoId: string; failedMedia: any[] };
	"agent.command.updated": {
		commandId: string;
		status: string;
		chatId?: string | number;
		messageThreadId?: number;
	};
};

export const emitter: Emitter<AppEvents> = mitt<AppEvents>();

export const eventsPlugin = new Elysia({ name: "events" }).decorate("emitter", emitter);
