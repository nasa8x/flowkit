import * as fs from "node:fs/promises";
import * as path from "node:path";
import * as yaml from "js-yaml";
import { MediaType, type ProcessStatus } from "../constants/enums";
import { Job } from "../entities/job";
import type { Media } from "../entities/media";
import * as MediaService from "../modules/media/service";
import * as pathUtils from "../services/path";
import type { WorkerContext } from "./context";

// ── updateStatuses ──────────────────────────────────────────────

/**
 * Cập nhật trạng thái của cả Job record và Media record.
 * Bọc trong try/catch để không làm crash worker khi entity bị xoá.
 */
export async function updateStatuses(
	ctx: WorkerContext,
	jobId: string,
	mediaId: string,
	status: ProcessStatus,
	error?: string,
): Promise<void> {
	try {
		const jobRecord = await ctx.em.findOne(Job, jobId);
		if (jobRecord) {
			jobRecord.status = status;
			if (error) jobRecord.error = error;
			await ctx.em.flush();
		}
		try {
			await MediaService.updateMediaStatus(ctx.em, mediaId, status, error ? { error } : {});
		} catch (mediaError: any) {
			console.warn(`Skipped updating media status for ${mediaId}: ${mediaError.message}`);
		}
	} catch (e: any) {
		console.error(`Failed to update statuses safely: ${e.message}`);
	}
}

// ── getExtId ────────────────────────────────────────────────────

/** Lấy External Project ID từ Media hoặc Video */
export function getExtId(media: Media): string {
	const extId = media.projectId || media.video?.projectId;
	if (!extId) throw new Error("External Project ID not found");
	return extId;
}

// ── buildVideoPrompt ────────────────────────────────────────────

/**
 * Xây dựng YAML prompt cho video generation.
 * Bao gồm CAST, DIALOGUE TIMELINE, PREFERRED_ORDER sorting.
 */
export async function buildVideoPrompt(media: Media, includeMetadata = true): Promise<string> {
	if (!media.refs.isInitialized()) {
		await media.refs.init();
	}

	let assets = media.refs.getItems();

	// Sắp xếp lại và lọc theo media.assets (hoặc characters để tương thích ngược)
	const inputAssets = media.assets || media.characters;
	if (inputAssets && Array.isArray(inputAssets)) {
		const assetRefs = inputAssets
			.map((input: any) => {
				const name = typeof input === "string" ? input.toUpperCase() : input.name?.toUpperCase();
				const type = typeof input === "string" ? MediaType.CHARACTER : input.type;
				let matched = assets.find((a) => a.name?.toUpperCase() === name && a.type === type);
				if (!matched) matched = assets.find((a) => a.name?.toUpperCase() === name);
				return matched;
			})
			.filter((a): a is Media => !!a);
		const nonAssetRefs = assets.filter(
			(a) => a.type !== MediaType.CHARACTER && a.type !== MediaType.FILE,
		);
		assets = [...assetRefs, ...nonAssetRefs];
	}

	let aiPromptObject: any = null;
	const basePrompt = media.prompt;

	if (typeof basePrompt === "object" && basePrompt !== null) {
		aiPromptObject = basePrompt;
	} else if (
		typeof basePrompt === "string" &&
		(basePrompt.startsWith("{") || basePrompt.startsWith("["))
	) {
		try {
			aiPromptObject = JSON.parse(basePrompt);
		} catch {
			// ignore
		}
	} else {
		aiPromptObject = { ACTION_TIMELINE: "" };
	}

	if (media.type === MediaType.CHARACTER && media.description) {
		if (!aiPromptObject.CHARACTER) {
			aiPromptObject.CHARACTER = media.description;
		}
	}

	// 1. Prepare CAST and PROPS
	let castObj: any;
	let propsObj: any;

	const refAssets = assets.filter(
		(a) => a.type === MediaType.CHARACTER || a.type === MediaType.FILE,
	);

	const refMap: Record<string, string> = {};

	if (refAssets.length > 0) {
		for (let idx = 0; idx < refAssets.length; idx++) {
			const asset = refAssets[idx];
			const refText = `Reference Image ${idx + 1}`;

			if (asset.name) {
				refMap[asset.name.toUpperCase()] = refText;
			}

			if (asset.type === MediaType.CHARACTER) {
				if (!castObj) castObj = {};
				const charLines: string[] = [];
				if (asset.description) {
					for (const line of asset.description.split("\n")) {
						if (line.trim()) charLines.push(line.trim());
					}
				}
				if (asset.voice) charLines.push(`Voice: ${asset.voice}`);
				castObj[`Character ${asset.name} (${refText})`] =
					charLines.length > 1 ? charLines : charLines[0] || "A character";
			} else if (asset.type === MediaType.FILE) {
				if (!propsObj) propsObj = {};
				propsObj[`Prop ${asset.name} (${refText})`] =
					asset.description || "The exact reference product/garment that the character must wear.";
			}
		}
	}

	// Xử lý nội suy (Interpolation) {{ref:NAME}} trên toàn bộ JSON object
	let aiPromptString = JSON.stringify(aiPromptObject);
	aiPromptString = aiPromptString.replace(/\{\{ref:([^}]+)\}\}/gi, (match, p1) => {
		const key = p1.trim().toUpperCase();
		return refMap[key] ? refMap[key] : match;
	});

	// Fallback thay thế cho các prompt cũ hoặc AI xài sai cú pháp (Asset NAME)
	for (const [key, refText] of Object.entries(refMap)) {
		const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
		const regex = new RegExp(`Asset\\s+${escapedKey}`, "gi");
		aiPromptString = aiPromptString.replace(regex, refText);
	}

	try {
		aiPromptObject = JSON.parse(aiPromptString);
	} catch {
		// ignore fallback
	}

	const finalObject: any = {
		SCENE: media.index + 1,
	};

	if (castObj) {
		finalObject.CAST = castObj;
	}
	if (propsObj) {
		finalObject.PROPS = propsObj;
	}

	// 2. Spread AI Prompt fields (Keys ordering is preserved from the parsed JSON)
	for (const k of Object.keys(aiPromptObject)) {
		finalObject[k.replace(/_/g, " ")] = aiPromptObject[k];
	}

	if (includeMetadata) {
		// 3. Dialogue Timeline from media.dialogs
		if (media.dialogs && Array.isArray(media.dialogs) && media.dialogs.length > 0) {
			finalObject["DIALOGUE TIMELINE"] = media.dialogs.map((b: any) => ({
				[`${b.start}-${b.end}s`]: {
					Speaker: b.speaker,
					Emotion: b.emotion || "neutral",
					Dialogue: `"${b.text}"`,
				},
			}));
		} else if (media.dialogue) {
			finalObject.DIALOGUE = `"${media.dialogue}"`;
			if (media.voice) finalObject.VOICE = media.voice;
			if (media.lipsync) finalObject["LIP SYNC"] = media.lipsync;
		}

		if (media.audio) {
			finalObject.AUDIO = media.audio;
		}
	}

	// 4. Static Tech Params
	if (!finalObject["NEGATIVE PROMPT"]) {
		finalObject["NEGATIVE PROMPT"] =
			media.negative || "adult proportions, text, subtitles, watermarks, typography, wink.";
	}

	const PREFERRED_ORDER = [
		"SCENE",
		"TITLE",
		"STYLE",
		"CAST",
		"PROPS",
		"CHARACTER",
		"PORTRAIT DIRECTIVE",
		"RELATIONSHIPS",
		"ENVIRONMENT",
		"TYPOGRAPHY",
		"BLOCKING",
		"ACTION",
		"ACTION TIMELINE",
		"MODIFIERS",
		"SPEAKER PRIORITY",
		"DIALOGUE",
		"DIALOGUE TIMELINE",
		"SPEECH RULES",
		"LIP SYNC",
		"VOICE RULES",
		"FACIAL PERFORMANCE",
		"CAMERA",
		"LIGHTING",
		"AUDIO",
		"CHARACTER CONSISTENCY",
		"TECHNICAL",
		"NEGATIVE PROMPT",
	];

	const orderedObject: any = {};

	for (const key of PREFERRED_ORDER) {
		if (finalObject[key] !== undefined) {
			orderedObject[key] = finalObject[key];
		}
	}

	for (const key of Object.keys(finalObject)) {
		if (!Object.hasOwn(orderedObject, key)) {
			orderedObject[key] = finalObject[key];
		}
	}

	return yaml.dump(orderedObject, { indent: 2, lineWidth: -1, skipInvalid: true }).trim();
}

// ── downloadFile ────────────────────────────────────────────────

export async function fetchWithTimeout(
	url: string,
	options: RequestInit = {},
	timeoutMs = 60000,
): Promise<Response> {
	const controller = new AbortController();
	const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
	try {
		return await fetch(url, { ...options, signal: controller.signal });
	} finally {
		clearTimeout(timeoutId);
	}
}

/** Tải file video từ URL về local disk */
export async function downloadFile(url: string, prefix: string, media: Media): Promise<string> {
	try {
		const videoTitle = media.video?.title || "Unknown Video";
		const sceneIndex = media.index + 1;
		const outDir = path.join(
			pathUtils.getVideoOutputDir(videoTitle, media.video?.seriesName),
			prefix,
		);
		await pathUtils.ensureDir(outDir);

		const filename =
			prefix === "upscaled"
				? `${sceneIndex.toString().padStart(2, "0")}_${media.id}_upscaled.mp4`
				: `${sceneIndex.toString().padStart(2, "0")}_${media.mediaId || media.id}.mp4`;

		const outPath = path.join(outDir, filename);

		console.log(`Downloading ${prefix} video from ${url} to ${outPath}`);
		const response = await fetchWithTimeout(url);
		if (!response.ok) {
			throw new Error(`Download failed with status ${response.status}`);
		}
		const buffer = await response.arrayBuffer();
		await fs.writeFile(outPath, Buffer.from(buffer));
		console.log(`Successfully downloaded video to ${outPath}`);
		return `file://${outPath}`;
	} catch (e: any) {
		console.error(`Failed to download video from ${url}: ${e.message}`);
		throw new Error(`Failed to download video: ${e.message}`);
	}
}

// ── saveRawBytes ────────────────────────────────────────────────

/** Lưu rawBytes base64 từ operation response ra file MP4 */
export async function saveRawBytes(operations: any[], media: Media): Promise<string | null> {
	const sceneIndex = media.index + 1;
	for (const op of operations) {
		const rawB64 = op.rawBytes;
		if (!rawB64 || rawB64.length > 685000000) continue;

		try {
			const binary = Buffer.from(rawB64, "base64");
			const videoTitle = media.video?.title || "Unknown Video";
			const outDir = path.join(
				pathUtils.getVideoOutputDir(videoTitle, media.video?.seriesName),
				"upscaled",
			);
			await pathUtils.ensureDir(outDir);
			const outPath = path.join(
				outDir,
				`${sceneIndex.toString().padStart(2, "0")}_${media.id}_upscaled.mp4`,
			);
			await fs.writeFile(outPath, binary);
			return outPath;
		} catch (e: any) {
			console.warn(`Failed to save rawBytes: ${e.message}`);
		}
	}
	return null;
}
