import type { Job as BullJob } from "bullmq";
import { Worker } from "bullmq";
import { config } from "../config";
import { ProcessStatus, RequestType } from "../constants/enums";
import * as MediaService from "../modules/media/service";
import { checkVideoCompletion, handleCompletion } from "./completion";
import type { WorkerContext } from "./context";
import {
	handleCharacterGeneration,
	handleCoverGeneration,
	handleFrameGeneration,
	handleUpload,
} from "./handlers/character";
import { handleAssembly } from "./handlers/join";
import { handleSceneGeneration } from "./handlers/scene";
import { handleUpscale } from "./handlers/upscale";
import { updateStatuses } from "./helpers";

// ── createWorker ────────────────────────────────────────────────

/**
 * Tạo BullMQ Worker xử lý request-queue.
 * Cấu hình giống hệt NestJS @Processor: concurrency 2, limiter 1/30s,
 * stagger delay 2-10s, backoff randomDelay.
 */
export function createWorker(ctx: WorkerContext): Worker {
	const worker = new Worker(
		"request-queue",
		async (job: BullJob) => {
			// Fork EntityManager for each job to avoid concurrency issues (Identity Map corruption)
			const jobCtx = { ...ctx, em: ctx.em.fork() };

			// 0. Staggered Start: Ngủ ngẫu nhiên 2-10s để tránh việc các worker nã API cùng lúc
			const staggerDelay = Math.floor(Math.random() * (10000 - 2000 + 1)) + 2000;
			console.debug(`[STAGGER] Job ${job.id} sleeping for ${staggerDelay}ms before starting...`);
			await new Promise((r) => setTimeout(r, staggerDelay));

			const { id: mediaId } = job.data;
			const jobId = job.id!;
			const type = job.name as RequestType;

			console.log(`[START] Processing ${type} for media ${mediaId} (Job: ${jobId})`);

			try {
				// 1. Cập nhật trạng thái Job và Media sang PROCESSING an toàn
				await updateStatuses(jobCtx, jobId, mediaId, ProcessStatus.PROCESSING);

				// 2. Fetch Media để xử lý (Nếu bị xóa sẽ throw)
				let media: any;
				try {
					media = await MediaService.findOneMedia(jobCtx.em, mediaId);
				} catch {
					console.warn(`Media ${mediaId} not found, probably deleted. Skipping job.`);
					return; // Bỏ qua job nếu media đã bị xoá
				}

				let result: any;

				switch (type) {
					case RequestType.CHARACTER:
						result = await handleCharacterGeneration(jobCtx, media);
						break;
					case RequestType.FILE:
						result = await handleUpload(jobCtx, media);
						break;
					case RequestType.FRAME:
						result = await handleFrameGeneration(jobCtx, media);
						break;
					case RequestType.COVER:
						result = await handleCoverGeneration(jobCtx, media);
						break;
					case RequestType.SCENE:
						result = await handleSceneGeneration(jobCtx, media);
						break;
					case RequestType.UPSCALE:
						result = await handleUpscale(jobCtx, media);
						break;
					case RequestType.JOIN:
						result = await handleAssembly(jobCtx, media);
						break;
					default:
						throw new Error(`Unknown request type: ${type}`);
				}

				// Khi xong, cập nhật trạng thái COMPLETED và kích hoạt các bước tiếp theo
				await handleCompletion(jobCtx, jobId, mediaId, result, type);
				return result;
			} catch (error: any) {
				console.error(`Job ${type} failed (Attempt ${job.attemptsMade + 1}): ${error.message}`);

				const maxAttempts = job.data.maxAttempts || job.opts?.attempts || 1;

				// Nếu là lần thử cuối cùng thì mới FAILED và báo lỗi
				if (job.attemptsMade >= maxAttempts - 1) {
					await updateStatuses(
						jobCtx,
						jobId,
						mediaId,
						ProcessStatus.FAILED,
						`[${type}] ${error.message}`,
					);

					try {
						const media = await MediaService.findOneMedia(jobCtx.em, mediaId);
						if (media?.video) {
							media.video.status = ProcessStatus.FAILED;
							await jobCtx.em.flush();
							await checkVideoCompletion(jobCtx, media.video.id);
						}
					} catch (e: any) {
						console.error(`Error updating video status to FAILED: ${e.message}`);
					}
				} else {
					// Nếu vẫn còn retry, giữ status là PENDING
					await updateStatuses(
						jobCtx,
						jobId,
						mediaId,
						ProcessStatus.PENDING,
						`[${type}] Retry ${job.attemptsMade + 1}/${maxAttempts} - ${error.message}`,
					);
				}

				throw error;
			}
		},
		{
			connection: { host: config.redis.host, port: config.redis.port },
			concurrency: 2,
			limiter: { max: 1, duration: 40000 },
			maxStalledCount: 3,
			lockDuration: 60000,
			stalledInterval: 60000,
			settings: {
				backoffStrategy: (_attemptsMade: number, type: string | undefined) => {
					if (type === "randomDelay") {
						return Math.floor(Math.random() * (60000 - 30000 + 1)) + 30000;
					}
					return 15000;
				},
			},
		},
	);

	worker.on("error", (err) => console.error("[Worker] Internal Error:", err));
	worker.on("failed", (job, err) =>
		console.error(`[Worker] Job ${job?.id} failed: ${err.message}`),
	);
	worker.on("stalled", (jobId) => console.warn(`[Worker] Job ${jobId} stalled!`));
	return worker;
}
