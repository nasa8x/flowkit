import type { EntityManager } from "@mikro-orm/mongodb";
import type { Queue } from "bullmq";

export interface UploadSession {
	command: string;
	topic: string;
	messageThreadId?: number;
	chatId: number | string;
	files: string[];
}

export interface BotDeps {
	/** Factory trả về EM mới cho mỗi handler (tránh share EM giữa requests) */
	getEm: () => EntityManager;
	requestQueue: Queue;
	adminIds: number[];
	groupChatId: number | null;
	bridgeService: any;
}
