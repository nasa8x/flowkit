import * as fs from "node:fs/promises";
import * as path from "node:path";
import type { Media } from "../entities/media";
import * as pathUtils from "../services/path";
import type { WorkerContext } from "./context";
import { getExtId } from "./helpers";

// ── pollWorkflows ───────────────────────────────────────────────

/**
 * Poll trạng thái các workflow đã submit lên Google Flow.
 * Lập tức lưu primaryMediaId vào DB để recovery khi server crash.
 * Hỗ trợ AI sanitization khi gặp safety filter.
 */
export async function pollWorkflows(
	ctx: WorkerContext,
	workflows: { name: string; mediaId: string }[],
	media: Media,
	timeoutS = 600,
): Promise<any> {
	const intervalMs = 15000;
	const completed = new Map<string, string>();
	const videoTitle = media.video?.title || "Unknown Video";
	const sceneIndex = media.index + 1;
	const startTime = Date.now();
	const timeoutMs = timeoutS * 1000;

	// Lập tức lưu mediaId vào Database để nếu có sập Server cũng không bị mất
	const primaryMid = workflows[0].mediaId;
	if (primaryMid && media.mediaId !== primaryMid) {
		media.mediaId = primaryMid;
		await ctx.em.flush();
		console.log(`Saved primaryMediaId ${primaryMid} to database instantly.`);
	}

	while (Date.now() - startTime < timeoutMs) {
		await new Promise((resolve) => setTimeout(resolve, intervalMs));
		let hadNetworkError = false;

		for (const wf of workflows) {
			const mid = wf.mediaId;
			if (!mid || completed.has(mid)) continue;

			try {
				// 1. Dùng API chuẩn để hỏi thăm tình trạng (Tránh 404)
				const statusResp = await ctx.bridgeService.checkVideoStatus({
					media: [{ name: mid }],
				});

				// Lấy mã lỗi từ HTTP status hoặc từ JSON error của Google
				const errorCode = statusResp.data?.error?.code || statusResp.status;
				if (errorCode >= 500) {
					console.error(
						`Google API Server Error (${errorCode}) during polling for ${mid}. Forcing immediate regeneration...`,
					);
					throw new Error(`Google API Server Error (${errorCode}) for ${mid}`);
				}

				const mediaObj = statusResp.data?.media?.[0];
				const status = mediaObj?.mediaMetadata?.mediaStatus?.mediaGenerationStatus;

				if (status === "MEDIA_GENERATION_STATUS_FAILED") {
					const errorDetails =
						mediaObj?.mediaMetadata?.mediaStatus?.error ||
						mediaObj?.mediaMetadata?.error ||
						"No detailed error provided by Google";
					const errorMsg = JSON.stringify(errorDetails);

					let shouldRetry = false;

					if (
						(errorMsg.includes("PUBLIC_ERROR_AUDIO_FILTERED") ||
							errorMsg.includes("PUBLIC_ERROR_IP_INPUT_IMAGE") ||
							errorMsg.includes("PUBLIC_ERROR_DANGER_FILTER")) &&
						(media.dialogue || (media.dialogs && media.dialogs.length > 0))
					) {
						console.warn(
							`Audio/IP/Danger safety filter triggered for media ${mid}. Attempting AI sanitization...`,
						);
						try {
							if (media.dialogue) {
								media.dialogue = await ctx.aiService.sanitizeAudio(media.dialogue);
							}

							if (media.dialogs && media.dialogs.length > 0) {
								await Promise.all(
									media.dialogs.map(async (block: any) => {
										if (block.text) {
											block.text = await ctx.aiService.sanitizeAudio(block.text);
										}
									}),
								);
							}

							shouldRetry = true;
							console.log("Sanitized audio successfully.");
						} catch (aiError: any) {
							console.error(`AI Audio Sanitization failed: ${aiError.message}`);
						}
					} else if (errorMsg.includes("PUBLIC_ERROR_UNSAFE_GENERATION") && media.prompt) {
						console.warn(
							`Visual safety filter triggered for media ${mid}. Attempting AI sanitization...`,
						);
						try {
							const safePrompt = await ctx.aiService.sanitizeVisual(media.prompt);
							media.prompt = safePrompt;
							shouldRetry = true;
							console.log(
								`Sanitized visual successfully. New prompt: "${safePrompt.substring(0, 100)}..."`,
							);
						} catch (aiError: any) {
							console.error(`AI Visual Sanitization failed: ${aiError.message}`);
						}
					}

					if (shouldRetry) {
						await ctx.em.flush();
						throw new Error("Auto-sanitized due to safety filter. Will retry automatically.");
					}

					throw new Error(
						`Google Flow reported FAILED status for media ${mid}. Details: ${errorMsg}`,
					);
				}

				if (
					status === "MEDIA_GENERATION_STATUS_SUCCESSFUL" ||
					status === "MEDIA_GENERATION_STATUS_COMPLETED"
				) {
					// 2. Khi đã chắc chắn 100% hoàn thành, mới dùng getMedia để lấy File
					const mediaResp = await ctx.bridgeService.getMedia({
						mediaId: mid,
					});
					if (mediaResp.status !== 200) continue;

					const payload = mediaResp.data || mediaResp;
					const videoUrl =
						payload.servingUri ||
						payload.fifeUrl ||
						payload.video?.servingUri ||
						payload.video?.fifeUrl;

					if (videoUrl) {
						completed.set(mid, videoUrl);
						console.log(`Workflow media ${mid} ready with URL: ${videoUrl}`);
						continue;
					}

					const encoded = payload.video?.encodedVideo;
					if (encoded) {
						const binary = Buffer.from(encoded, "base64");
						if (binary.length >= 12 && binary.slice(4, 8).toString("ascii") === "ftyp") {
							const outDir = path.join(
								pathUtils.getVideoOutputDir(videoTitle, media.video?.seriesName),
								"raw",
							);
							await pathUtils.ensureDir(outDir);
							const outPath = path.join(
								outDir,
								`${sceneIndex.toString().padStart(2, "0")}_${mid}.mp4`,
							);
							await fs.writeFile(outPath, binary);

							completed.set(mid, `file://${outPath}`);
							console.log(`Workflow media ${mid} ready and saved to ${outPath}`);
						}
					}
				} else {
					console.debug(`Workflow for ${mid} is ${status || "PROCESSING"}...`);
				}
			} catch (e: any) {
				if (e.message.includes("404")) {
					console.debug(`Media ${mid} still initializing (404). Waiting...`);
				} else if (
					e.message.includes("Google Flow reported FAILED") ||
					e.message.includes("Auto-sanitized")
				) {
					throw e;
				} else {
					console.warn(
						`Lỗi kết nối hoặc API khi poll ${mid}: ${e.message}. Tạm ngủ 60s chờ kết nối lại...`,
					);
					hadNetworkError = true;
					break;
				}
			}
		}

		if (hadNetworkError) {
			await new Promise((resolve) => setTimeout(resolve, 60000));
			continue;
		}

		if (completed.size === workflows.length) {
			const mid = workflows[0].mediaId;
			return {
				mediaId: mid,
				url: completed.get(mid),
			};
		}
	}
	throw new Error("Workflow polling timed out");
}

// ── pollOperationStatus ─────────────────────────────────────────

/**
 * Poll trạng thái của một Google operation (dùng cho upscale).
 * Hỗ trợ fallback getMedia và encodedVideo inline.
 */
export async function pollOperationStatus(
	ctx: WorkerContext,
	operationName: string,
	intervalMs = 5000,
	maxRetries = 60,
	media?: Media,
): Promise<any> {
	console.log(`Polling operation status for ${operationName}...`);

	const projectId = media ? getExtId(media) : undefined;
	const videoTitle = media?.video?.title || projectId || "Unknown Video";
	let elapsedMs = 0;
	const timeoutMs = maxRetries * intervalMs;

	while (elapsedMs < timeoutMs) {
		await new Promise((resolve) => setTimeout(resolve, intervalMs));

		const payload: any = { operations: [operationName] };
		if (operationName.includes("_upsampled") && projectId) {
			payload.media = [{ name: operationName, projectId }];
			delete payload.operations;
		}

		let statusResult: any;
		try {
			statusResult = await ctx.bridgeService.checkVideoStatus(payload);
		} catch (err: any) {
			if (err.message.includes("404")) {
				throw new Error(`Entity not found (404) for operation ${operationName}`);
			}
			console.warn(
				`Lỗi kết nối extension khi poll ${operationName}: ${err.message}. Tạm ngủ 60s chờ kết nối lại...`,
			);
			await new Promise((resolve) => setTimeout(resolve, 60000));
			continue;
		}

		if (statusResult.status === 404 || statusResult.data?.error?.code === 404) {
			throw new Error(`Entity not found (404) for operation ${operationName}`);
		}

		if (statusResult.error) {
			console.warn(`Poll error: ${statusResult.error}. Tạm ngủ 60s chờ kết nối lại...`);
			await new Promise((resolve) => setTimeout(resolve, 60000));
			continue;
		}

		const data = statusResult.data || {};
		const op = data.operations?.[0];
		if (op?.done) {
			if (op.error) throw new Error(`Operation failed: ${JSON.stringify(op.error)}`);
			const mediaItem = op.response?.media?.[0];
			return {
				mediaId: mediaItem?.name,
				url: mediaItem?.servingUri || mediaItem?.fifeUrl,
			};
		}

		const mediaItem = data.media?.[0];
		if (mediaItem?.mediaMetadata?.mediaStatus?.mediaGenerationStatus) {
			const status = mediaItem.mediaMetadata.mediaStatus.mediaGenerationStatus;
			if (status === "MEDIA_GENERATION_STATUS_SUCCESSFUL") {
				let url = mediaItem.servingUri || mediaItem.fifeUrl;

				if (!url) {
					const mediaResp = await ctx.bridgeService.getMedia({
						mediaId: mediaItem.name,
					});
					if (mediaResp.status === 404 || mediaResp.data?.error?.code === 404) {
						throw new Error(
							`Media entity ${mediaItem.name} was not found (404) during fallback getMedia`,
						);
					}
					if (mediaResp.status === 200) {
						const respPayload = mediaResp.data || mediaResp;
						url =
							respPayload.servingUri ||
							respPayload.fifeUrl ||
							respPayload.video?.servingUri ||
							respPayload.video?.fifeUrl;

						if (!url && respPayload.video?.encodedVideo) {
							const binary = Buffer.from(respPayload.video.encodedVideo, "base64");
							const outDir = path.join(
								pathUtils.getVideoOutputDir(videoTitle, media?.video?.seriesName),
								"upscaled",
							);
							await pathUtils.ensureDir(outDir);
							const sceneIndexStr = media
								? `${(media.index + 1).toString().padStart(2, "0")}_`
								: "";
							const filename = media ? `${media.id}_upscaled` : mediaItem.name;
							const outPath = path.join(outDir, `${sceneIndexStr}${filename}.mp4`);
							await fs.writeFile(outPath, binary);
							return {
								mediaId: mediaItem.name,
								url: `file://${outPath}`,
							};
						}
					}
				}

				return {
					mediaId: mediaItem.name,
					url,
				};
			}
			if (status === "MEDIA_GENERATION_STATUS_FAILED") {
				throw new Error(`Media generation failed: ${status}`);
			}
		}
		console.debug(`Operation ${operationName} still in progress...`);
		elapsedMs += intervalMs;
	}
	throw new Error(`Polling timeout for operation ${operationName}`);
}
