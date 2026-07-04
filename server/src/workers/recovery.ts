import { ProcessStatus, type RequestType } from "../constants/enums";
import { Job } from "../entities/job";
import { calculateJobPriority } from "../services/priority";
import type { WorkerContext } from "./context";

// ── recoverInterruptedJobs ──────────────────────────────────────

/**
 * Quét tất cả các Job ở trạng thái PENDING hoặc PROCESSING trong DB
 * và đẩy lại vào BullMQ queue. Chạy khi server khởi động.
 */
export async function recoverInterruptedJobs(ctx: WorkerContext): Promise<void> {
	console.log("Booting up JobsProcessor. Scanning for interrupted jobs...");
	try {
		// Quét tất cả các Job ở trạng thái PENDING hoặc PROCESSING trong DB
		const interruptedJobs = await ctx.em.find(
			Job,
			{
				status: {
					$in: [ProcessStatus.PENDING, ProcessStatus.PROCESSING],
				} as any,
			},
			{ populate: ["media"] },
		);

		console.log(`Found ${interruptedJobs.length} interrupted jobs to recover.`);

		for (const job of interruptedJobs) {
			console.log(`Re-queueing interrupted job: ${job.type} for media ${job.media.id}`);

			// Reset trạng thái về PENDING để đảm bảo tính nhất quán
			job.status = ProcessStatus.PENDING;
			if (job.media) {
				job.media.status = ProcessStatus.PENDING;
				job.media.error = undefined;
			}
			await ctx.em.flush();

			let priority: number | undefined;
			if (job.media?.video?.crt) {
				priority = calculateJobPriority(
					job.media.video.crt,
					job.type as RequestType,
					job.media.video.metadata?.priority,
				);
			}

			const existingJob = await ctx.requestQueue.getJob(job.id.toString());
			if (existingJob) {
				console.log(
					`Found existing job ${existingJob.id} in BullMQ (state: ${await existingJob.getState()}). Removing it...`,
				);
				try {
					await existingJob.remove();
					console.log(`Successfully removed existing job ${job.id}`);
				} catch (e: any) {
					console.error(`Failed to remove existing job ${job.id}: ${e.message}`);
				}
			} else {
				console.log(`No existing job found in BullMQ for ${job.id}`);
			}

			// Đẩy ngược lại vào BullMQ
			const addedJob = await ctx.requestQueue.add(
				job.type,
				{
					id: job.media.id.toString(),
				},
				{
					jobId: job.id.toString(),
					attempts: 2,
					backoff: { type: "randomDelay" },
					delay: 5000, // Ưu tiên chạy sớm để phục hồi hệ thống
					priority,
				},
			);
			console.log(`Successfully added job ${addedJob.id} to BullMQ queue`);
		}

		console.log("Interrupted jobs recovery complete.");
	} catch (e: any) {
		console.error(`Failed to recover interrupted jobs on boot: ${e.message}`);
	}
}

// ── setupExtensionListeners ─────────────────────────────────────

/**
 * Lắng nghe extension.disconnected / extension.ready events
 * để pause/resume BullMQ queue tự động.
 */
export function setupExtensionListeners(ctx: WorkerContext): void {
	ctx.emitter.on("extension.disconnected", async () => {
		console.warn("Extension disconnected. Pausing BullMQ request queue to prevent job failures...");
		try {
			await ctx.requestQueue.pause();
		} catch (e: any) {
			console.error(`Failed to pause request queue: ${e.message}`);
		}
	});

	ctx.emitter.on("extension.pause", async () => {
		console.warn("Extension sent PAUSE command. Pausing BullMQ request queue...");
		try {
			await ctx.requestQueue.pause();
		} catch (e: any) {
			console.error(`Failed to pause request queue: ${e.message}`);
		}
	});

	ctx.emitter.on("extension.resume", async () => {
		console.log("Extension sent RESUME command. Resuming BullMQ request queue...");
		try {
			await ctx.requestQueue.resume();
		} catch (e: any) {
			console.error(`Failed to resume request queue: ${e.message}`);
		}
	});

	ctx.emitter.on("extension.ready", async () => {
		console.log("Extension is ready. Resuming BullMQ request queue...");
		try {
			await ctx.requestQueue.resume();
		} catch (e: any) {
			console.error(`Failed to resume request queue: ${e.message}`);
		}
	});
}
