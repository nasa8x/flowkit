import * as fs from "node:fs/promises";
import * as path from "node:path";
import { MediaType } from "../../constants/enums";
import type { Media } from "../../entities/media";
import * as pathUtils from "../../services/path";
import type { WorkerContext } from "../context";
import { buildVideoPrompt, fetchWithTimeout, getExtId } from "../helpers";

// ── handleUpload ────────────────────────────────────────────────

/**
 * Upload một file ảnh lên Google Flow project.
 * Hỗ trợ cả URL remote (http/https) lẫn file local (file://).
 */
export async function handleUpload(ctx: WorkerContext, media: Media): Promise<any> {
	await ctx.em.populate(media, ["video"]);
	const extId = getExtId(media);

	console.log(`Uploading FILE image for external project ${extId} from ${media.url}`);

	let base64Data: string;
	let fileName = "upload.jpg";
	let mimeType = "image/jpeg";

	if (media.url!.startsWith("http://") || media.url!.startsWith("https://")) {
		const response = await fetchWithTimeout(media.url!);
		if (!response.ok) throw new Error(`Failed to fetch ${media.url}: ${response.status}`);
		const buffer = await response.arrayBuffer();
		base64Data = Buffer.from(buffer).toString("base64");

		const contentType = response.headers.get("content-type");
		if (contentType) {
			mimeType = String(contentType);
		}

		try {
			const urlObj = new URL(media.url!);
			const baseName = path.basename(urlObj.pathname);
			if (baseName) fileName = baseName;
		} catch {
			// ignore
		}
	} else {
		const filePath = media.url!.replace("file://", "");
		const fileData = await fs.readFile(filePath);
		base64Data = fileData.toString("base64");

		fileName = path.basename(filePath);
		mimeType = fileName.endsWith(".png") ? "image/png" : "image/jpeg";
	}

	const res = await ctx.bridgeService.uploadImage({
		base64Data,
		mimeType,
		projectId: extId,
		fileName,
	});
	if (res.error) throw new Error(res.error);

	// Parse Google Flow's new upload API response structure
	const mediaId =
		res.data?.media?.name ||
		res.data?.workflow?.metadata?.primaryMediaId ||
		res.data?.result?.mediaId ||
		res.data?.mediaId;

	if (!mediaId)
		throw new Error(`Upload failed: No mediaId returned. Response: ${JSON.stringify(res.data)}`);

	return { mediaId, url: media.url };
}

// ── handleCharacterGeneration ───────────────────────────────────

/** Tạo ảnh nhân vật (hoặc delegate sang upload nếu đã có URL) */
export async function handleCharacterGeneration(ctx: WorkerContext, media: Media): Promise<any> {
	if (media.url) {
		console.log(
			`Character ${media.id} has a URL. Delegating to upload handler instead of generating.`,
		);
		return handleUpload(ctx, media);
	}

	await ctx.em.populate(media, ["video"]);
	const extId = getExtId(media);

	console.log(
		`Generating character image for external project ${extId} using model ${media.model}`,
	);

	const fullPrompt = await buildVideoPrompt(media, false);

	const result = await ctx.bridgeService.generateImages({
		prompt: fullPrompt,
		projectId: extId,
		model: media.model,
		ratio: media.ratio,
		seed: media.seed,
	});

	if (result.error) throw new Error(result.error);

	const mediaItem = result.data?.media?.[0];
	if (!mediaItem) throw new Error("No media generated");

	let narratorId: string | undefined;
	if (media.voice) {
		try {
			console.log(`Generating voice for character ${media.name}...`);
			const audioResult = await ctx.bridgeService.generateAudio({
				dialog: media.dialogue,
				voice: media.voice,
				speaker: media.name,
				reference: media.narrator,
			});
			narratorId =
				audioResult?.data?.media?.[0]?.name ||
				audioResult?.data?.workflows?.[0]?.metadata?.primaryMediaId;
			if (narratorId) {
				console.log(`Voice generated for ${media.name}: narrator=${narratorId}`);
			}
		} catch (e: any) {
			console.error(`Failed to generate voice for ${media.name}: ${e.message}`);
		}
	}

	return {
		mediaId: mediaItem.name,
		url: mediaItem.servingUri || mediaItem.fifeUrl,
		...(narratorId && { narrator: narratorId }),
	};
}

// ── handleCoverGeneration ───────────────────────────────────────

/** Tạo ảnh bìa (Cover) cho Video và tải về local */
export async function handleCoverGeneration(ctx: WorkerContext, media: Media): Promise<any> {
	await media.refs.init();
	await ctx.em.populate(media, ["video"]);
	const extId = getExtId(media);

	let refs = media.refs.getItems();
	if (media.assets && Array.isArray(media.assets) && media.assets.length > 0) {
		refs = media.assets
			.map((asset: any) => {
				const name = typeof asset === "string" ? asset.toUpperCase() : asset.name?.toUpperCase();
				const type = typeof asset === "string" ? MediaType.CHARACTER : asset.type;
				let matched = refs.find((r) => r.name?.toUpperCase() === name && r.type === type);
				if (!matched) matched = refs.find((r) => r.name?.toUpperCase() === name);
				return matched;
			})
			.filter((r): r is Media => !!r);
	} else if (media.characters && Array.isArray(media.characters)) {
		const charRefs = media.characters
			.map((name: string) =>
				refs.find(
					(r) => r.type === MediaType.CHARACTER && r.name?.toUpperCase() === name?.toUpperCase(),
				),
			)
			.filter((r): r is Media => !!r);
		const nonCharRefs = refs.filter((r) => r.type !== MediaType.CHARACTER);
		refs = [...charRefs, ...nonCharRefs];
	}
	const refIds = refs.map((r) => r.mediaId).filter((id) => !!id);

	console.log(
		`Generating cover for project ${extId} using model ${media.model} with refs: [${refIds.join(", ")}]`,
	);

	const finalPrompt = await buildVideoPrompt(media, false);

	const result = await ctx.bridgeService.generateImages({
		prompt: finalPrompt,
		projectId: extId,
		refs: refIds,
		model: media.model,
		ratio: media.ratio,
		seed: media.seed,
	});

	if (result.error) throw new Error(result.error);

	const mediaItem = result.data?.media?.[0];
	if (!mediaItem) throw new Error("No media generated");

	// Download the cover locally
	const videoTitle = media.video?.title || "Unknown Video";
	const outDir = pathUtils.getVideoOutputDir(videoTitle, media.video?.seriesName);
	await pathUtils.ensureDir(outDir);
	const safeName = mediaItem.id || media.id;
	const outPath = path.join(outDir, `${media.index + 1}_${safeName}_cover.jpg`);

	let localUrl = "";
	try {
		const publicUrl =
			mediaItem.image?.generatedImage?.fifeUrl || mediaItem.fifeUrl || mediaItem.servingUri;

		if (!publicUrl) {
			console.error(
				`Could not find URL in mediaItem: ${JSON.stringify(mediaItem).substring(0, 500)}`,
			);
			throw new Error("Không tìm thấy link ảnh từ Google");
		}

		// Tải ảnh về ổ cứng
		const dlResponse = await fetchWithTimeout(publicUrl);
		if (!dlResponse.ok) throw new Error(`Download failed: ${dlResponse.status}`);
		const buffer = await dlResponse.arrayBuffer();
		await fs.writeFile(outPath, Buffer.from(buffer));
		console.log(`Successfully downloaded cover to ${outPath}`);
		localUrl = `file://${outPath}`;
	} catch (e: any) {
		console.error(`Failed to download cover locally: ${e.message}`);
		localUrl = "";
	}

	return {
		mediaId: mediaItem.name,
		url: localUrl,
	};
}

// ── handleFrameGeneration ───────────────────────────────────────

/** Tạo ảnh frame (keyframe) cho scene */
export async function handleFrameGeneration(ctx: WorkerContext, media: Media): Promise<any> {
	await media.refs.init();
	await ctx.em.populate(media, ["video"]);
	const extId = getExtId(media);

	let refs = media.refs.getItems();
	if (media.assets && Array.isArray(media.assets) && media.assets.length > 0) {
		refs = media.assets
			.map((asset: any) => {
				const name = typeof asset === "string" ? asset.toUpperCase() : asset.name?.toUpperCase();
				const type = typeof asset === "string" ? MediaType.CHARACTER : asset.type;
				let matched = refs.find((r) => r.name?.toUpperCase() === name && r.type === type);
				if (!matched) matched = refs.find((r) => r.name?.toUpperCase() === name);
				return matched;
			})
			.filter((r): r is Media => !!r);
	} else if (media.characters && Array.isArray(media.characters)) {
		const charRefs = media.characters
			.map((name: string) =>
				refs.find(
					(r) => r.type === MediaType.CHARACTER && r.name?.toUpperCase() === name?.toUpperCase(),
				),
			)
			.filter((r): r is Media => !!r);
		const nonCharRefs = refs.filter((r) => r.type !== MediaType.CHARACTER);
		refs = [...charRefs, ...nonCharRefs];
	}

	const refIds = refs.map((r) => r.mediaId).filter((id) => !!id);

	console.log(
		`Generating frame for project ${extId} using model ${media.model} with refs: [${refIds.join(", ")}]`,
	);

	const prompt = await buildVideoPrompt(media, false);

	const result = await ctx.bridgeService.generateImages({
		prompt,
		projectId: extId,
		refs: refIds,
		model: media.model,
		ratio: media.ratio,
		seed: media.seed,
	});

	if (result.error) throw new Error(result.error);
	if (result.status && result.status >= 400) {
		const errorDetail = result.data?.error?.message || JSON.stringify(result.data);
		throw new Error(`Google API Error (${result.status}): ${errorDetail}`);
	}

	const mediaItem = result.data?.media?.[0];
	if (!mediaItem) throw new Error("No media generated");

	// Download the frame locally
	const videoTitle = media.video?.title || "Unknown Video";
	const outDir = pathUtils.getVideoOutputDir(videoTitle, media.video?.seriesName);
	await pathUtils.ensureDir(outDir);
	const safeName = mediaItem.id || media.id;
	const outPath = path.join(outDir, `${media.index + 1}_${safeName}_frame.jpg`);

	let localUrl = "";
	try {
		const publicUrl =
			mediaItem.image?.generatedImage?.fifeUrl || mediaItem.fifeUrl || mediaItem.servingUri;

		if (!publicUrl) {
			console.error(
				`Could not find URL in mediaItem: ${JSON.stringify(mediaItem).substring(0, 500)}`,
			);
			throw new Error("Không tìm thấy link ảnh từ Google");
		}

		// Tải ảnh về ổ cứng
		const dlResponse = await fetchWithTimeout(publicUrl);
		if (!dlResponse.ok) throw new Error(`Download failed: ${dlResponse.status}`);
		const buffer = await dlResponse.arrayBuffer();
		await fs.writeFile(outPath, Buffer.from(buffer));
		console.log(`Successfully downloaded frame to ${outPath}`);
		localUrl = `file://${outPath}`;
	} catch (e: any) {
		console.error(`Failed to download frame locally: ${e.message}`);
		localUrl = "";
	}

	return {
		mediaId: mediaItem.name,
		url: localUrl || mediaItem.servingUri || mediaItem.fifeUrl,
	};
}
