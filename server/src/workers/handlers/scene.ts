import * as fsSync from "node:fs";
import * as path from "node:path";
import { MediaType, VideoMode } from "../../constants/enums";
import type { Media } from "../../entities/media";
import * as ffmpegService from "../../services/ffmpeg";
import * as pathUtils from "../../services/path";
import type { WorkerContext } from "../context";
import { buildVideoPrompt, downloadFile, getExtId } from "../helpers";
import { pollOperationStatus, pollWorkflows } from "../polling";

// ── handleSceneGeneration ───────────────────────────────────────

/**
 * Handler phức tạp nhất: Tạo video cho một cảnh (scene).
 * Hỗ trợ resume polling, retry logic, mode switching, ref management,
 * SLIDESHOW mode, và TTS merge.
 */
export async function handleSceneGeneration(ctx: WorkerContext, media: Media): Promise<any> {
	// Nếu đã có mediaId (từ lần chạy trước bị gián đoạn), resume polling
	if (media.mediaId) {
		console.log(`Found existing mediaId ${media.mediaId}, resuming polling...`);
		try {
			const pollResult = await pollWorkflows(
				ctx,
				[{ name: "resumed", mediaId: media.mediaId }],
				media,
			);

			if (pollResult.url) {
				pollResult.url = await applyTtsIfNeeded(ctx, pollResult.url, media, "scene");
			}
			return pollResult;
		} catch (e: any) {
			if (
				e.message.includes("404 Not Found") ||
				e.message.includes("FAILED") ||
				e.message.includes("Google Flow reported FAILED") ||
				e.message.includes("Auto-sanitized")
			) {
				console.warn("Không thể khôi phục (404/Failed), xoá mediaId và bắt đầu tạo lại...");
				media.mediaId = undefined;
				await ctx.em.flush();
			} else {
				throw e; // Các lỗi timeout/disconnect sẽ văng ra để BullMQ retry lại
			}
		}
	}

	await media.refs.init();
	await ctx.em.populate(media, ["video"]);
	const extId = getExtId(media);

	let refs = media.refs.getItems();
	if (media.assets && Array.isArray(media.assets) && media.assets.length > 0) {
		const assetRefs = media.assets
			.map((asset: any) => {
				const name = typeof asset === "string" ? asset.toUpperCase() : asset.name?.toUpperCase();
				const type = typeof asset === "string" ? MediaType.CHARACTER : asset.type;
				let matched = refs.find((r) => r.name?.toUpperCase() === name && r.type === type);
				if (!matched) matched = refs.find((r) => r.name?.toUpperCase() === name);
				return matched;
			})
			.filter((r): r is Media => !!r);
		const nonAssetRefs = refs.filter(
			(r) => r.type !== MediaType.CHARACTER && r.type !== MediaType.FILE,
		);
		refs = [...assetRefs, ...nonAssetRefs];
	} else if (media.characters && Array.isArray(media.characters)) {
		const charRefs = media.characters
			.map((name: string) => refs.find((r) => r.type === MediaType.CHARACTER && r.name === name))
			.filter((r): r is Media => !!r);
		const nonCharRefs = refs.filter((r) => r.type !== MediaType.CHARACTER);
		refs = [...charRefs, ...nonCharRefs];
	}

	// Xác định primary speaker từ dialogs
	let primarySpeakerName: string | undefined;
	if (media.dialogs && Array.isArray(media.dialogs) && media.dialogs.length > 0) {
		primarySpeakerName = media.dialogs[0].speaker;
	}

	let primarySpeaker = primarySpeakerName
		? refs.find(
				(r) =>
					r.name?.toUpperCase() === primarySpeakerName!.toUpperCase() &&
					r.type === MediaType.CHARACTER,
			)
		: undefined;
	if (!primarySpeaker) {
		primarySpeaker = refs.find((r) => r.type === MediaType.CHARACTER);
	}

	let refIds = refs.map((r) => r.mediaId).filter((id) => !!id);
	let currentMode = media.mode;

	if (currentMode === VideoMode.IMAGE_TO_VIDEO) {
		const hasExplicitAssets =
			(media.assets && media.assets.length > 0) ||
			(media.characters && media.characters.length > 0);
		refIds = refs
			.filter(
				(r) =>
					r.type === MediaType.FRAME ||
					(hasExplicitAssets && (r.type === MediaType.CHARACTER || r.type === MediaType.FILE)),
			)
			.map((r) => r.mediaId)
			.filter((id) => !!id);
	}

	// Safety Net: Limit to 3 references (Hardware API limit)
	if (refIds.length > 3) {
		console.warn(
			`Hardware limit exceeded for media ${media.id}: Scene has ${refIds.length} refs. Truncating to 3.`,
		);
		const speakerId = primarySpeaker?.mediaId || refIds[0];
		const backgroundId = refIds[refIds.length - 1];
		const listenerId = refIds.find((id) => id !== speakerId && id !== backgroundId) || refIds[1];
		refIds = [speakerId, listenerId, backgroundId];
	}

	if (currentMode !== "TEXT_TO_VIDEO" && refIds.length === 0) {
		console.warn(`No references found for media ${media.id}. Falling back to TEXT_TO_VIDEO mode.`);
		currentMode = "TEXT_TO_VIDEO" as any;
	}

	// SLIDESHOW mode: Bỏ qua video generation, tạo video từ ảnh + TTS
	if (currentMode === VideoMode.SLIDESHOW) {
		console.log(`[SLIDESHOW MODE] Skipping flowService.generateVideo for media ${media.id}`);
		const frameRef = refs.find((r) => r.type === MediaType.FRAME);
		if (!frameRef?.url) {
			throw new Error(
				`SLIDESHOW mode requires a FRAME with a valid url, but none was found for media ${media.id}.`,
			);
		}
		const videoUrl = await applyTtsToImage(ctx, frameRef.url, media, "scene");
		return {
			mediaId: `static_${media.id}`,
			url: videoUrl,
		};
	}

	console.log(`Generating video using refs: [${refIds.join(", ")}] for project ${extId}`);

	const prompt = await buildVideoPrompt(media, true);

	let resolvedNarrator = media.narrator;
	if (!resolvedNarrator && primarySpeaker?.narrator) {
		resolvedNarrator = primarySpeaker.narrator;
		console.log(`Auto-resolved narrator ${resolvedNarrator} from character ${primarySpeaker.name}`);
	}

	const payload = {
		prompt,
		projectId: extId,
		sceneId: media.id,
		model: media.model,
		ratio: media.ratio,
		mode: currentMode,
		resolution: media.resolution,
		seed: media.seed,
		narrator: currentMode === "TEXT_TO_VIDEO" || media.tts ? undefined : resolvedNarrator,
		refs: refIds,
	};

	try {
		// Retry loop cho network/extension errors
		let result: any;
		for (let i = 0; i < 5; i++) {
			try {
				result = await ctx.bridgeService.generateVideo(payload);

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
						`Lỗi kết nối/API khi generateVideo: ${e.message}. Chờ 60s thử lại... (${i + 1}/5)`,
					);
					if (i === 4) throw e;
					await new Promise((resolve) => setTimeout(resolve, 60000));
				} else {
					throw e;
				}
			}
		}
		if (!result)
			throw new Error("Failed to generate video after 5 retries due to network/extension issues.");

		const data = result.data || result;

		let pollResult: any;
		if (data.workflows?.length > 0) {
			const workflows = data.workflows.map((wf: any) => ({
				name: wf.name,
				mediaId: wf.metadata?.primaryMediaId,
			}));
			pollResult = await pollWorkflows(ctx, workflows, media);
		} else {
			const opName = data.operations?.[0]?.operation?.name || data.name;
			if (!opName) throw new Error(`No operation ID returned. Payload: ${JSON.stringify(data)}`);
			pollResult = await pollOperationStatus(ctx, opName, 15000, 60, media);
		}

		if (pollResult.url) {
			pollResult.url = await applyTtsIfNeeded(ctx, pollResult.url, media, "scene");
		}

		return pollResult;
	} catch (e: any) {
		throw new Error(e.message);
	}
}

// ── applyTtsIfNeeded ────────────────────────────────────────────

/**
 * Nếu media có bật TTS, tạo audio (multi-voice hoặc single) rồi merge vào video.
 * Nếu không có dialogue, tạo silent audio.
 */
export async function applyTtsIfNeeded(
	ctx: WorkerContext,
	videoUrl: string,
	media: Media,
	suffix: string,
): Promise<string> {
	if (!media.tts || !videoUrl) return videoUrl; // Chỉ bỏ qua nếu không bật TTS hoặc không có video

	try {
		await ctx.em.populate(media, ["video"]);
		const videoTitle = media.video?.title || "Unknown_Video";

		// Tạo thư mục 'audio' nằm chung trong thư mục output của Video
		const ttsDir = await pathUtils.ensureDir(
			path.join(pathUtils.getVideoOutputDir(videoTitle, media.video?.seriesName), "audio"),
		);
		const ttsPath = path.join(ttsDir, `${media.id}_tts.mp3`);

		let ttsUrl = ttsPath;

		// Xử lý tạo Audio (Thực hoặc Im lặng)
		if (!fsSync.existsSync(ttsPath)) {
			if (media.dialogs && Array.isArray(media.dialogs) && media.dialogs.length > 0) {
				console.log(
					`Media ${media.id} has ${media.dialogs.length} dialog blocks. Generating multi-voice audio for ${suffix}...`,
				);

				if (!media.refs.isInitialized()) {
					await media.refs.init();
				}
				let characters = media.refs.getItems().filter((m) => m.type === MediaType.CHARACTER);
				if (media.characters && Array.isArray(media.characters)) {
					characters = media.characters
						.map((name: string) => characters.find((c) => c.name === name))
						.filter((c): c is Media => !!c);
				}

				const chunkPaths: { path: string; startMs: number }[] = [];

				for (let i = 0; i < media.dialogs.length; i++) {
					const block = media.dialogs[i];
					const char = characters.find((c) => c.name === block.speaker);
					const voiceId = char?.narrator || media.narrator || "vbee_default_voice";

					if (!char?.narrator && char?.voice) {
						console.warn(
							`Character ${char?.name} has voice_prompt but no Generative TTS is implemented yet. Falling back to default ID.`,
						);
					}

					const chunkPath = path.join(ttsDir, `${media.id}_chunk_${i}.mp3`);
					await ctx.ttsService.generateSpeech(block.text, voiceId, chunkPath);

					chunkPaths.push({
						path: chunkPath,
						startMs: (block.start || 0) * 1000,
					});
				}

				await ffmpegService.mergeMultiTtsAudio(chunkPaths, ttsPath);

				ttsUrl = ttsPath;
			} else if (media.dialogue && media.dialogue.trim() !== "") {
				console.log(`Media ${media.id} has TTS enabled. Generating Vbee audio for ${suffix}...`);
				ttsUrl = await ctx.ttsService.generateSpeech(
					media.dialogue,
					media.narrator || "vbee_default_voice",
					ttsPath,
				);
			} else {
				console.log(
					`Media ${media.id} has TTS enabled but no dialogue. Generating silent audio for ${suffix}...`,
				);
				// Sinh ra một file âm thanh im lặng bằng FFmpeg (anullsrc)
				let videoPathLocal = videoUrl.replace("file://", "");
				if (videoUrl.startsWith("http")) {
					const localUrl = await downloadFile(videoUrl, suffix, media);
					videoPathLocal = localUrl.replace("file://", "");
				}
				const duration = ffmpegService.getDuration(videoPathLocal) || 5.0;

				// Lệnh FFmpeg tạo file MP3 tĩnh lặng chuẩn (Stereo, 44100Hz)
				ffmpegService.generateSilenceAudio(duration, ttsPath);
				ttsUrl = ttsPath;
			}
		}

		let videoPath = videoUrl.replace("file://", "");
		if (videoUrl.startsWith("http")) {
			const localUrl = await downloadFile(videoUrl, suffix, media);
			videoPath = localUrl.replace("file://", "");
		}

		if (videoPath) {
			const dir = path.dirname(videoPath);
			const indexStr = media.index !== undefined ? `${media.index}_` : "";
			const mergedPath = path.join(dir, `${indexStr}${media.id}_${suffix}_merged.mp4`);
			await ffmpegService.mergeAudioVideo(videoPath, ttsUrl, mergedPath);
			console.log(`Successfully merged TTS/Silent audio into ${mergedPath}`);
			return `file://${mergedPath}`;
		}
	} catch (ttsErr: any) {
		console.error(`Failed to apply TTS to scene ${media.id}: ${ttsErr.message}`);
	}
	return videoUrl;
}

// ── applyTtsToImage ─────────────────────────────────────────────

/**
 * Tạo video SLIDESHOW từ ảnh tĩnh + TTS audio.
 * Dùng cho mode SLIDESHOW.
 */
export async function applyTtsToImage(
	ctx: WorkerContext,
	imageUrl: string,
	media: Media,
	suffix: string,
): Promise<string> {
	try {
		let ttsUrl = "";
		const videoTitle = media.video?.title || "Unknown Video";
		const seriesName = media.video?.seriesName || undefined;
		const outDir = pathUtils.getVideoOutputDir(videoTitle, seriesName);
		const ttsDir = path.join(outDir, "tts");
		await pathUtils.ensureDir(ttsDir);

		const ttsPath = path.join(ttsDir, `${media.id}_${suffix}.mp3`);

		// 1. Sinh TTS
		if (media.dialogs && Array.isArray(media.dialogs) && media.dialogs.length > 0) {
			if (!media.refs.isInitialized()) {
				await media.refs.init();
			}
			let characters = media.refs.getItems().filter((m) => m.type === MediaType.CHARACTER);
			if (media.characters && Array.isArray(media.characters)) {
				characters = media.characters
					.map((name: string) => characters.find((c) => c.name === name))
					.filter((c): c is Media => !!c);
			}

			const chunkPaths: { path: string; startMs: number }[] = [];
			for (let i = 0; i < media.dialogs.length; i++) {
				const block = media.dialogs[i];
				const char = characters.find((c) => c.name === block.speaker);
				const voiceId = char?.narrator || media.narrator || "vbee_default_voice";
				const chunkPath = path.join(ttsDir, `${media.id}_chunk_${i}.mp3`);
				await ctx.ttsService.generateSpeech(block.text, voiceId, chunkPath);
				chunkPaths.push({
					path: chunkPath,
					startMs: (block.start || 0) * 1000,
				});
			}
			await ffmpegService.mergeMultiTtsAudio(chunkPaths, ttsPath);
			ttsUrl = ttsPath;
		} else if (media.dialogue && media.dialogue.trim() !== "") {
			ttsUrl = await ctx.ttsService.generateSpeech(
				media.dialogue,
				media.narrator || "vbee_default_voice",
				ttsPath,
			);
		} else {
			const duration = 5.0; // 5 seconds default for silence
			ffmpegService.generateSilenceAudio(duration, ttsPath);
			ttsUrl = ttsPath;
		}

		// 2. Tải Image
		let imagePathLocal = imageUrl.replace("file://", "");
		if (imageUrl.startsWith("http")) {
			const localUrl = await downloadFile(imageUrl, `${suffix}_img`, media);
			imagePathLocal = localUrl.replace("file://", "");
		}

		// 3. Ghép Video
		const indexStr = media.index !== undefined ? `${media.index}_` : "";
		const mergedPath = path.join(outDir, `${indexStr}${media.id}_${suffix}_merged.mp4`);
		await ffmpegService.createVideoFromImage(imagePathLocal, ttsUrl, mergedPath);
		console.log(`Successfully created SLIDESHOW video into ${mergedPath}`);
		return `file://${mergedPath}`;
	} catch (err: any) {
		console.error(`Failed to apply TTS to image ${media.id}: ${err.message}`);
		throw err;
	}
}
