import { VideoMode } from "../../constants/enums";
import type { Media } from "../../entities/media";
import type { WorkerContext } from "../context";
import { downloadFile, getExtId, saveRawBytes } from "../helpers";
import { pollOperationStatus } from "../polling";
import { applyTtsIfNeeded } from "./scene";

// ── handleUpscale ───────────────────────────────────────────────

/**
 * Nâng cấp chất lượng video (upscale).
 * Hỗ trợ SLIDESHOW bypass, retry loop cho network errors,
 * rawBytes inline, và polling.
 */
export async function handleUpscale(ctx: WorkerContext, media: Media): Promise<any> {
	if (!media.mediaId) throw new Error("Media ID for upscale not found");

	console.log(`Upscaling video ${media.mediaId}`);
	await ctx.em.populate(media, ["video"]);

	// SLIDESHOW mode: bypass upscale, giữ nguyên URL
	if (media.mode === VideoMode.SLIDESHOW || media.video?.mode === VideoMode.SLIDESHOW) {
		console.log(`[SLIDESHOW MODE] Bypassing Upscale for media ${media.id}`);
		return {
			mediaId: media.mediaId,
			url: media.url,
		};
	}

	const extId = getExtId(media);

	// Retry loop cho network/extension errors
	let result: any;
	for (let i = 0; i < 5; i++) {
		try {
			result = await ctx.bridgeService.upscaleVideo({
				mediaId: media.mediaId,
				sceneId: media.id,
				ratio: media.ratio,
				resolution: media.resolution,
				projectId: extId,
				seed: media.seed,
			});

			if (result.error) throw new Error(result.error);
			if (result.status && result.status >= 400) {
				const errorDetail = result.data?.error?.message || JSON.stringify(result.data);
				throw new Error(`Google API Error (${result.status}): ${errorDetail}`);
			}

			break;
		} catch (e: any) {
			if (
				e.message?.includes("Extension disconnected") ||
				e.message?.includes("timeout") ||
				e.message?.includes("reCAPTCHA")
			) {
				console.warn(
					`Lỗi kết nối/API khi upscaleVideo: ${e.message}. Chờ 60s thử lại... (${i + 1}/5)`,
				);
				if (i === 4) throw e;
				await new Promise((resolve) => setTimeout(resolve, 60000));
			} else {
				throw e;
			}
		}
	}
	if (!result)
		throw new Error("Failed to upscale video after 5 retries due to network/extension issues.");

	const data = result.data || result;
	const operations = data.operations || [];

	// Thử lưu rawBytes trực tiếp nếu có
	const rawPath = await saveRawBytes(operations, media);
	if (rawPath) {
		const finalRaw = await applyTtsIfNeeded(ctx, `file://${rawPath}`, media, "upscaled");
		return { url: finalRaw };
	}

	// Nếu không có rawBytes, poll operation status
	const operationName =
		operations[0]?.operation?.name || operations[0]?.mediaGenerationId || data.name;
	if (!operationName)
		throw new Error(`No upscale operation ID returned. Payload: ${JSON.stringify(data)}`);
	const pollResult = await pollOperationStatus(ctx, operationName, 15000, 60, media);

	let finalUrl = pollResult.url;
	if (!finalUrl) {
		throw new Error("Upscale finished but no serving URI or video URL was returned");
	}

	if (finalUrl.startsWith("http")) {
		finalUrl = await downloadFile(finalUrl, "upscaled", media);
	}
	finalUrl = await applyTtsIfNeeded(ctx, finalUrl, media, "upscaled");

	return { url: finalUrl };
}
