import "./polyfill";
import { cors } from "@elysiajs/cors";
import { Elysia } from "elysia";
import { config } from "./config";
import { createBridgeModule } from "./modules/bridge/index";
import { BridgeService } from "./modules/bridge/service";
import { commandModule } from "./modules/command/index";
import { mediaModule } from "./modules/media/index";
import { createBot } from "./modules/telegram/bot";
import { createVideosModule } from "./modules/videos/index";
import { initORM } from "./plugins/db";
import { emitter } from "./plugins/events";
import { requestQueue } from "./plugins/queue";
import { AiService } from "./services/ai";
import { TtsService } from "./services/tts";
import type { WorkerContext } from "./workers/context";
import { startWorker } from "./workers/main";

async function main() {
	// 1. Init ORM
	const orm = await initORM();
	console.log("[DB] Connected to MongoDB");

	// 2. Create service instances (manual wiring, no DI)
	const bridgeService = new BridgeService(emitter);
	const aiService = new AiService();
	const ttsService = new TtsService();

	// 3. Create worker context
	const workerCtx: WorkerContext = {
		em: orm.em.fork(),
		requestQueue,
		bridgeService,
		aiService,
		ttsService,
		emitter,
	};

	// 4. Start BullMQ Worker
	const worker = await startWorker(workerCtx);
	console.log("[Worker] BullMQ worker started");

	// 5. Create & start Telegram Bot
	const botDeps = {
		getEm: () => orm.em.fork(),
		requestQueue,
		adminIds: config.telegram.adminIds,
		groupChatId: config.telegram.groupChatId,
		bridgeService,
	};
	const bot = createBot(config.telegram.token, emitter, botDeps);
	bot.start();
	console.log("[Bot] Telegram bot started");

	// 6. Create & start Elysia
	const _app = new Elysia()
		.use(cors())
		.get("/health", () => ({ status: "ok", uptime: process.uptime() }))
		.use(createBridgeModule(bridgeService))
		.use(mediaModule)
		.use(createVideosModule(bridgeService))
		.use(commandModule)
		.listen(config.port);

	console.log(`[Server] Elysia running at http://localhost:${config.port}`);

	// Graceful shutdown
	const shutdown = async (signal: string) => {
		console.log(`[Server] Shutting down (${signal})...`);
		await worker.close();
		bot.stop();
		await orm.close();
		process.exit(0);
	};

	process.on("SIGTERM", () => shutdown("SIGTERM"));
	process.on("SIGINT", () => shutdown("SIGINT"));
}

main().catch(console.error);
