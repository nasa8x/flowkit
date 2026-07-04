import type { Worker } from "bullmq";
import type { WorkerContext } from "./context";
import { createWorker } from "./processor";
import { recoverInterruptedJobs, setupExtensionListeners } from "./recovery";

/**
 * Main entry point cho worker initialization.
 * 1. Đăng ký extension listeners (pause/resume queue)
 * 2. Khôi phục các job bị gián đoạn
 * 3. Tạo BullMQ Worker
 */
export async function startWorker(ctx: WorkerContext): Promise<Worker> {
	setupExtensionListeners(ctx);
	await recoverInterruptedJobs(ctx);
	return createWorker(ctx);
}

export type { WorkerContext } from "./context";
