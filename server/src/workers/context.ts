import type { EntityManager } from "@mikro-orm/mongodb";
import type { Queue } from "bullmq";
import type { Emitter } from "mitt";
import type { BridgeService } from "../modules/bridge/service";
import type { AppEvents } from "../plugins/events";
import type { AiService } from "../services/ai";
import type { TtsService } from "../services/tts";

/**
 * Shared context passed to all worker handlers.
 * Replaces NestJS DI — all dependencies are wired manually.
 */
export interface WorkerContext {
	em: EntityManager;
	requestQueue: Queue;
	bridgeService: BridgeService;
	aiService: AiService;
	ttsService: TtsService;
	emitter: Emitter<AppEvents>;
}
