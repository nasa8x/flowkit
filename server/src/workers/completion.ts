import { MediaType, ProcessStatus, RequestType } from "../constants/enums";
import { Job } from "../entities/job";
import type { Media } from "../entities/media";
import { Video } from "../entities/video";
import * as MediaService from "../modules/media/service";
import { calculateJobPriority } from "../services/priority";
import type { WorkerContext } from "./context";

/**
 * Tracks videoIds that have already emitted retry/notification events
 * within the current process lifecycle. Prevents duplicate notifications
 * when multiple failed jobs call checkVideoCompletion() concurrently.
 */
const emittedRetryVideos = new Set<string>();

// ── handleCompletion ────────────────────────────────────────────

/**
 * Xử lý sau khi một job hoàn thành:
 * - Cập nhật trạng thái COMPLETED cho media và job
 * - Kích hoạt các dependent jobs (CHARACTER → SCENE, SCENE → UPSCALE, v.v.)
 * - Kiểm tra video completion cho UPSCALE và JOIN
 */
export async function handleCompletion(
	ctx: WorkerContext,
	jobId: string,
	mediaId: string,
	result: any,
	type: RequestType,
): Promise<void> {
	// Only strip the ephemeral Google CDN url if it's not a local file URL
	const persistableResult = { ...result };
	if (persistableResult.url && !persistableResult.url.startsWith("file://")) {
		delete persistableResult.url;
	}
	const media = await MediaService.updateMediaStatus(
		ctx.em,
		mediaId,
		ProcessStatus.COMPLETED,
		persistableResult,
	);
	const jobRecord = await ctx.em.findOne(Job, jobId);
	if (jobRecord) {
		jobRecord.status = ProcessStatus.COMPLETED;
		await ctx.em.flush();
	}

	if (type === RequestType.CHARACTER || type === RequestType.FRAME || type === RequestType.FILE) {
		const dependents = await MediaService.findDependentMedia(ctx.em, mediaId);
		for (const dependent of dependents) {
			if (await MediaService.isMediaReady(ctx.em, dependent.id)) {
				// Giai đoạn tiếp theo tự suy diễn từ media.type của dependent
				await dispatchNextJob(ctx, dependent, dependent.type as unknown as RequestType, 0);
			}
		}
	}

	if (type === RequestType.SCENE) {
		await dispatchNextJob(ctx, media, RequestType.UPSCALE);
	}

	if (type === RequestType.UPSCALE && media.video) {
		await checkVideoCompletion(ctx, media.video.id);
	}

	if (type === RequestType.JOIN && media.video) {
		const video = await ctx.em.findOne(Video, media.video.id);
		if (video) {
			if (video.status === ProcessStatus.COMPLETED) {
				console.log(`Video ${video.id} is already marked as COMPLETED. Skipping event emission.`);
				return;
			}
			video.status = ProcessStatus.COMPLETED;
			video.finalVideoUrl = result.final_url;
			await ctx.em.flush();
			console.log(`Video ${video.id} fully completed and joined!`);
			ctx.emitter.emit("video.completed", {
				videoId: video.id,
				chatId: video.metadata?.chatId,
				messageThreadId: video.metadata?.messageThreadId,
			});
		}
	}
}

// ── dispatchNextJob ─────────────────────────────────────────────

/**
 * Tạo Job record mới và đẩy vào BullMQ queue.
 * Sử dụng priority calculation dựa trên video.crt.
 */
export async function dispatchNextJob(
	ctx: WorkerContext,
	media: Media,
	type: RequestType,
	delayMs = 0,
): Promise<void> {
	media.step = type;
	media.status = ProcessStatus.PENDING;
	const jobRecord = ctx.em.create(Job, {
		media,
		type,
		status: ProcessStatus.PENDING,
	} as any);
	await ctx.em.persist(media).persist(jobRecord).flush();

	if (media.video) {
		await ctx.em.populate(media.video, ["scenes"]);
	}

	// BullMQ limiter đã tự động điều phối khoảng cách giữa các job (1 job / 35s)
	const finalDelay = delayMs > 0 ? delayMs : 0;

	let priority: number | undefined;
	if (media.video?.crt) {
		priority = calculateJobPriority(media.video.crt, type, media.video.metadata?.priority);
	}

	console.log(`[Worker] Adding job ${type} to BullMQ for media ${media.id}...`);
	try {
		await ctx.requestQueue.add(
			type,
			{
				id: media.id.toString(),
				maxAttempts: 2,
			},
			{
				jobId: jobRecord.id.toString(),
				attempts: 2,
				backoff: { type: "randomDelay" },
				delay: finalDelay,
				priority,
			},
		);
		console.log(`[Worker] Successfully added job ${type} to BullMQ`);
	} catch (err: any) {
		console.error(`[Worker] Failed to add job ${type} to BullMQ:`, err);
		throw err;
	}
}

// ── checkVideoCompletion ────────────────────────────────────────

/**
 * Kiểm tra xem tất cả scene của video đã hoàn tất chưa.
 * Nếu tất cả hoàn tất → dispatch JOIN job.
 * Nếu pipeline bị stuck → emit retry events.
 */
export async function checkVideoCompletion(ctx: WorkerContext, videoId: string): Promise<void> {
	const video = await ctx.em.findOne(Video, videoId, {
		populate: ["scenes"],
	});
	if (!video) return;

	if (video.status === ProcessStatus.COMPLETED) {
		console.log(`Video ${video.id} is already COMPLETED. Skipping check.`);
		return;
	}

	const scenes = video.scenes.getItems().filter((m: Media) => m.type === MediaType.SCENE);
	// Cảnh hoàn tất phải đạt trạng thái COMPLETED ở bước UPSCALE hoặc JOIN
	const completedScenes = scenes.filter(
		(s: Media) =>
			s.status === ProcessStatus.COMPLETED &&
			(s.step === RequestType.UPSCALE || s.step === RequestType.JOIN),
	);

	if (completedScenes.length === video.totalScenes) {
		// Tất cả scenes hoàn tất → xóa khỏi dedup set (video này đã thành công)
		emittedRetryVideos.delete(video.id);

		console.log(`All ${video.totalScenes} scenes upscaled. Checking for existing JOIN job...`);

		// Tránh race condition khi nhiều upscale job hoàn thành đồng thời
		const existingJoinJob = await ctx.em.findOne(Job, {
			type: RequestType.JOIN,
			media: { video: video.id },
			status: {
				$in: [ProcessStatus.PENDING, ProcessStatus.PROCESSING],
			} as any,
		});

		if (existingJoinJob) {
			console.log(
				`A JOIN job for video ${video.id} is already ${existingJoinJob.status}. Skipping dispatch.`,
			);
			return;
		}

		console.log(`Dispatching JOIN job for video ${video.id}.`);
		// video.status sẽ được cập nhật ở JOIN
		if (scenes.length > 0) {
			await dispatchNextJob(ctx, scenes[0], RequestType.JOIN);
		}
	} else {
		// Pipeline is not completed. Check if it's stuck.
		const activeJobsCount = await ctx.em.count(Job, {
			media: { video: video.id },
			status: {
				$in: [ProcessStatus.PENDING, ProcessStatus.PROCESSING],
			} as any,
		});

		if (activeJobsCount === 0) {
			const failedMedia = video.scenes
				.getItems()
				.filter((m: Media) => m.status === ProcessStatus.FAILED);

			if (failedMedia.length > 0 || video.status === ProcessStatus.FAILED) {
				// Dedup: Chỉ emit event 1 lần cho mỗi video trong cùng 1 cycle
				if (emittedRetryVideos.has(video.id)) {
					console.log(
						`Video ${video.id} retry event already emitted. Skipping duplicate notification.`,
					);
					return;
				}
				emittedRetryVideos.add(video.id);

				console.log(
					`Video ${video.id} is stuck with ${failedMedia.length} failed media items and 0 active jobs.`,
				);
				video.status = ProcessStatus.FAILED;

				const autoRetryCount = video.retry || 0;

				if (autoRetryCount < 1) {
					video.retry = autoRetryCount + 1;
					await ctx.em.flush();
					ctx.emitter.emit("video.needs_auto_retry", {
						videoId: video.id,
					});
				} else {
					await ctx.em.flush();
					ctx.emitter.emit("video.needs_manual_retry", {
						videoId: video.id,
						failedMedia: failedMedia.map((m: Media) => ({
							id: m.id,
							name: m.name,
							error: m.error,
						})),
					});
				}

				// Xóa dedup entry sau 60s để cho phép chu kỳ retry tiếp theo thông báo lại
				setTimeout(() => emittedRetryVideos.delete(video.id), 60_000);
			}
		}
	}
}
