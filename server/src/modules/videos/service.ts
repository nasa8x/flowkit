import * as fs from "node:fs/promises";
import type { EntityManager } from "@mikro-orm/mongodb";
import type { Queue } from "bullmq";
import { MediaType, ProcessStatus, RequestType } from "../../constants/enums";
import { Job } from "../../entities/job";
import { Media } from "../../entities/media";
import { Video } from "../../entities/video";
import { getVideoOutputDir } from "../../services/path";
import { calculateJobPriority } from "../../services/priority";

// ── Helper ──────────────────────────────────────────────────────

/**
 * Tạo Job record trong DB và đẩy vào BullMQ queue.
 * Đặt jobId trùng với ID trong DB để dễ quản lý/xoá.
 */
export async function createAndDispatchJob(
	em: EntityManager,
	requestQueue: Queue,
	media: Media,
	type: RequestType,
	delayMs = 0,
): Promise<void> {
	let priority: number | undefined;
	if (media.video?.crt) {
		priority = calculateJobPriority(media.video.crt, type, media.video.metadata?.priority);
	}

	const jobRecord = em.create(Job, {
		media,
		type,
		status: ProcessStatus.PENDING,
	} as any);
	await em.persist(jobRecord).flush();

	await requestQueue.add(
		type,
		{ id: media.id.toString(), maxAttempts: 3 },
		{
			jobId: jobRecord.id.toString(),
			attempts: 3,
			backoff: { type: "randomDelay" },
			delay: delayMs,
			priority,
		},
	);

	console.log(`[Videos] Dispatched job ${type} for media ${media.id} with delay ${delayMs}ms`);
}

// ── Retry / Regenerate ──────────────────────────────────────────

export async function retryMedia(
	em: EntityManager,
	requestQueue: Queue,
	mediaId: string,
): Promise<any> {
	const media = await em.findOne(
		Media,
		{ id: mediaId, status: { $in: [ProcessStatus.FAILED, ProcessStatus.PROCESSING] } as any },
		{ populate: ["video"] },
	);
	if (!media) {
		return { success: false, message: "Media not found or not in FAILED/PROCESSING status" };
	}

	const jobType = (media.step as RequestType) || (media.type as unknown as RequestType);

	media.status = ProcessStatus.PENDING;
	media.error = undefined;
	media.retry = (media.retry || 0) + 1;

	if (
		jobType === RequestType.SCENE ||
		jobType === RequestType.CHARACTER ||
		jobType === RequestType.FRAME ||
		jobType === RequestType.COVER
	) {
		media.url = undefined;
		media.mediaId = undefined; // Reset ID của Google Flow
	} else if (jobType === RequestType.UPSCALE) {
		// Ở UPSCALE, url có thể là bản upscaled nếu đã chạy xong, nhưng retry thì ta mất url base cũ.
		// Dù sao việc retry UPSCALE trên Luma thường là gen mới từ ảnh/text chứ không phải từ video cũ,
		// nên xóa hay không cũng không ảnh hưởng nếu model chạy lại từ db refs.
		media.url = undefined;
	}
	// JOIN → Giữ nguyên tất cả

	if (media.video) {
		media.video.status = ProcessStatus.PENDING;
	}

	let priority: number | undefined;
	if (media.video?.crt) {
		priority = calculateJobPriority(media.video.crt, jobType, media.video.metadata?.priority);
	}

	const job = em.create(Job, {
		type: jobType,
		media,
		status: ProcessStatus.PENDING,
	} as any);
	await em.persist(media).persist(job).flush();

	await requestQueue.add(
		job.type,
		{ id: media.id.toString(), maxAttempts: 3 },
		{
			jobId: job.id.toString(),
			attempts: 3,
			backoff: { type: "randomDelay" },
			delay: 0,
			priority,
		},
	);

	console.log(`[Videos] Retried job ${job.type} for media ${media.id}`);
	return { success: true, message: `Retried job ${job.type} for media ${media.id}` };
}

export async function regenerateMedia(
	em: EntityManager,
	requestQueue: Queue,
	mediaId: string,
): Promise<any> {
	const media = await em.findOne(Media, mediaId, { populate: ["video"] });
	if (!media) {
		return { success: false, message: "Media not found" };
	}

	// 1. Reset dữ liệu của Media
	media.status = ProcessStatus.PENDING;
	media.error = undefined;
	media.url = undefined;
	media.mediaId = undefined; // Reset ID của Google Flow để gen cái mới
	media.step = undefined;

	// 2. Chuyển trạng thái Video về PENDING
	if (media.video) {
		media.video.status = ProcessStatus.PENDING;
	}

	const jobType = media.type as unknown as RequestType;

	let priority: number | undefined;
	if (media.video?.crt) {
		priority = calculateJobPriority(media.video.crt, jobType, media.video.metadata?.priority);
	}

	// 3. Tạo Job mới tinh
	const jobRecord = em.create(Job, {
		type: jobType,
		media,
		status: ProcessStatus.PENDING,
	} as any);
	await em.persist(media).persist(jobRecord).flush();

	// 4. Đẩy vào hàng đợi
	await requestQueue.add(
		jobRecord.type,
		{ id: media.id.toString(), maxAttempts: 3 },
		{
			jobId: jobRecord.id.toString(),
			attempts: 3,
			backoff: { type: "randomDelay" },
			delay: 5000, // Regenerate ưu tiên chạy sớm hơn
			priority,
		},
	);

	console.log(`[Videos] Forced regeneration of media ${media.id} (Job: ${jobRecord.id})`);
	return { success: true, message: `Regenerating media ${media.id}` };
}

export async function updateMediaDialogue(
	em: EntityManager,
	mediaId: string,
	newDialogue: string,
): Promise<any> {
	const media = await em.findOne(Media, mediaId);
	if (!media) {
		return { success: false, message: "Media not found" };
	}

	if (media.dialogs && media.dialogs.length > 0) {
		const firstSpeaker = media.dialogs[0].speaker;
		media.dialogs = [{ speaker: firstSpeaker, text: newDialogue }];
	} else {
		media.dialogue = newDialogue;
	}

	await em.flush();
	return { success: true };
}

// ── Retry Video / Retry All ─────────────────────────────────────

export async function retryVideo(
	em: EntityManager,
	requestQueue: Queue,
	videoId: string,
): Promise<any> {
	const video = await em.findOne(Video, { id: videoId });
	if (!video) throw new Error("Video not found");

	const failedMedia = await em.find(Media, {
		video: video.id,
		status: { $in: [ProcessStatus.FAILED] } as any,
	});

	if (failedMedia.length === 0) {
		return { success: false, message: "No failed or processing media found for this video" };
	}

	const results = [];
	for (const media of failedMedia) {
		results.push(await retryMedia(em, requestQueue, media.id));
	}

	if (video.status === ProcessStatus.FAILED) {
		video.status = ProcessStatus.PENDING;
		await em.flush();
	}

	return {
		success: true,
		message: `Retried ${results.filter((r) => r.success).length} media items`,
		details: results,
	};
}

export async function retryAllFailed(em: EntityManager, requestQueue: Queue): Promise<any> {
	const failedVideos = await em.find(Video, {
		status: { $in: [ProcessStatus.FAILED, ProcessStatus.PROCESSING] } as any,
	});
	const failedMedia = await em.find(Media, {
		status: { $in: [ProcessStatus.FAILED, ProcessStatus.PROCESSING] } as any,
	});

	if (failedVideos.length === 0 && failedMedia.length === 0) {
		return {
			success: false,
			message: "Không tìm thấy job hoặc video nào bị lỗi/kẹt để retry.",
		};
	}

	let retriedMediaCount = 0;
	for (const media of failedMedia) {
		try {
			await retryMedia(em, requestQueue, media.id);
			retriedMediaCount++;
		} catch (e) {
			console.error(`[Videos] Failed to retry media ${media.id}`, e);
		}
	}

	let retriedVideoCount = 0;
	for (const video of failedVideos) {
		video.status = ProcessStatus.PENDING;
		retriedVideoCount++;
	}

	if (retriedVideoCount > 0) {
		await em.flush();
	}

	return {
		success: true,
		message: `Đã retry thành công ${retriedMediaCount} cảnh/nhân vật và reset ${retriedVideoCount} video về trạng thái PENDING.`,
	};
}

// ── CRUD ────────────────────────────────────────────────────────

export async function createVideo(em: EntityManager, data: any): Promise<Video> {
	const video = em.create(Video, { ...data } as any);
	await em.persist(video).flush();
	return video;
}

export async function getCovers(em: EntityManager, videoId: string): Promise<Media[]> {
	return em.find(Media, {
		video: videoId,
		type: MediaType.COVER,
		status: ProcessStatus.COMPLETED,
	});
}

export async function getScenes(em: EntityManager, videoId: string): Promise<Media[]> {
	return em.find(Media, { video: videoId, type: MediaType.SCENE });
}

export async function getAssets(em: EntityManager, seriesName?: string): Promise<Media[]> {
	if (seriesName) {
		return em.find(Media, { seriesName }, { orderBy: { crt: "DESC" } });
	}
	return em.find(Media, { type: MediaType.CHARACTER }, { orderBy: { crt: "DESC" }, limit: 50 });
}

export async function findLatestVideos(em: EntityManager, limit = 20): Promise<Video[]> {
	return em.find(Video, {}, { limit, orderBy: { crt: "DESC" } });
}

export async function findUnfinishedVideos(em: EntityManager, limit = 20): Promise<Video[]> {
	return em.find(
		Video,
		{ status: { $ne: ProcessStatus.COMPLETED } },
		{ limit, orderBy: { crt: "DESC" } },
	);
}

export async function findLatestFailedVideos(em: EntityManager, limit = 20): Promise<Video[]> {
	return em.find(Video, { status: ProcessStatus.FAILED }, { limit, orderBy: { crt: "DESC" } });
}

export async function findOneVideo(em: EntityManager, id: string): Promise<Video> {
	const video = await em.findOne(Video, { id });
	if (!video) throw new Error(`Video with ID ${id} not found`);
	return video;
}

export async function updateVideo(em: EntityManager, id: string, data: any): Promise<Video> {
	const video = await findOneVideo(em, id);
	em.assign(video, data);
	await em.flush();
	return video;
}

// ── Remove (Deep Delete) ────────────────────────────────────────

export async function removeVideo(
	em: EntityManager,
	requestQueue: Queue,
	id: string,
): Promise<any> {
	const video = await em.findOne(Video, id, { populate: ["scenes"] });
	if (!video) throw new Error(`Video with ID ${id} not found`);

	const videoTitle = video.title;
	console.log(`[Videos] Deep deleting video ${id} (${videoTitle})...`);

	// 1. Lấy danh sách Media và Jobs liên quan
	const mediaItems = await em.find(Media, { video: video.id });
	const mediaToDelete = mediaItems.filter((m) => m.type !== MediaType.CHARACTER);
	const charactersToKeep = mediaItems.filter((m) => m.type === MediaType.CHARACTER);
	const mediaToDeleteIds = mediaToDelete.map((m) => m.id);

	const jobs = await em.find(Job, { media: { $in: mediaToDeleteIds } as any });
	const jobIds = jobs.map((j) => j.id);

	console.log(
		`[Videos] Found ${mediaToDelete.length} media items and ${jobs.length} jobs to remove.`,
	);

	// 2. Huỷ các Job đang chạy hoặc chờ trong BullMQ
	for (const jobId of jobIds) {
		try {
			const bullJob = await requestQueue.getJob(jobId.toString());
			if (bullJob) {
				await bullJob.remove();
				console.debug(`[Videos] Removed BullMQ job ${jobId}`);
			}
		} catch (e: any) {
			console.warn(`[Videos] Failed to remove BullMQ job ${jobId}: ${e.message}`);
		}
	}

	// 3. Xoá dữ liệu trong Database
	if (jobIds.length > 0) {
		await em.nativeDelete(Job, { id: { $in: jobIds } as any });
	}

	// Xoá Media (Bao gồm cả các mối quan hệ ManyToMany refs)
	for (const media of mediaToDelete) {
		media.refs.removeAll();
		em.remove(media);
	}

	// Gỡ liên kết video cho các nhân vật được giữ lại
	for (const char of charactersToKeep) {
		char.video = null as any;
		em.persist(char);
	}

	// Xoá Video
	em.remove(video);
	await em.flush();

	// 4. Xoá thư mục output vật lý
	try {
		const outDir = getVideoOutputDir(videoTitle, video.seriesName);
		await fs.rm(outDir, { recursive: true, force: true });
		console.log(`[Videos] Deleted output directory: ${outDir}`);
	} catch (e: any) {
		console.warn(`[Videos] Failed to delete output directory for ${videoTitle}: ${e.message}`);
	}

	console.log(`[Videos] Video ${id} and all related data have been purged.`);
	return { success: true, message: `Video ${id} and all related data have been purged.` };
}

export async function removeOldVideos(
	em: EntityManager,
	requestQueue: Queue,
	days: number,
): Promise<{ deletedCount: number }> {
	const cutoffDate = new Date();
	cutoffDate.setDate(cutoffDate.getDate() - days);

	const oldVideos = await em.find(Video, { crt: { $lt: cutoffDate } });

	let deletedCount = 0;
	for (const video of oldVideos) {
		try {
			await removeVideo(em, requestQueue, video.id);
			deletedCount++;
		} catch (error: any) {
			console.error(`[Videos] Failed to deep delete old video ${video.id}: ${error.message}`);
		}
	}

	return { deletedCount };
}
