import type { EntityManager } from "@mikro-orm/mongodb";
import type { Queue } from "bullmq";
import type { Static } from "elysia";
import {
	AspectRatio,
	ImageModel,
	MediaType,
	ProcessStatus,
	ReferenceType,
	RequestType,
	VideoMode,
	VideoModel,
	VideoResolution,
	VideoType,
} from "../../constants/enums";
import { Media } from "../../entities/media";
import { Video } from "../../entities/video";
import type { BridgeService } from "../bridge/service";
import { createMedia, isMediaReady } from "../media/service";
import type { VideosModel } from "./model";
import { createAndDispatchJob, retryMedia } from "./service";

type GeneratePayload = Static<typeof VideosModel.generate>;

// ── Generate Workflow ───────────────────────────────────────────

/**
 * Hàm chính tạo Video: tạo project, xử lý assets, scenes, covers, dispatch jobs.
 * Giữ nguyên 100% logic từ NestJS VideosService.generate().
 */
export async function generate(
	em: EntityManager,
	bridgeService: BridgeService,
	requestQueue: Queue,
	payload: GeneratePayload,
): Promise<Video> {
	const {
		title,
		description = "",
		keyword = "",
		assets = [],
		characters = [],
		scenes,
		ratio,
		type,
		mode,
		model,
		imageModel: imgModelStr,
		resolution,
		lipsync,
		seed,
	} = payload;
	const inputAssets = assets.length > 0 ? assets : characters;

	const seriesName = payload.seriesName;
	const videoType = seriesName ? VideoType.SERIES : type || VideoType.STANDALONE;
	let flowProjectId = "";

	// Tìm project ID đã có cho series
	if (videoType === VideoType.SERIES && seriesName) {
		const existingVideo = await em.findOne(
			Video,
			{ type: VideoType.SERIES, seriesName },
			{ orderBy: { crt: "DESC" } },
		);
		if (existingVideo?.projectId) {
			flowProjectId = existingVideo.projectId;
			console.log(`[Videos] Reusing existing project ${flowProjectId} for series ${seriesName}`);
		}
	}

	// Tạo project mới nếu chưa có
	if (!flowProjectId) {
		const projectTitle = videoType === VideoType.SERIES && seriesName ? seriesName : title;
		console.log(`[Videos] Creating external project on Google Flow for: ${projectTitle}`);
		const flowProject = await bridgeService.createProject({ projectTitle });
		if (flowProject.error) {
			throw new Error(`Google Flow project creation failed: ${flowProject.error}`);
		}
		const externalId = flowProject.data?.result?.data?.json?.result?.projectId;
		if (!externalId) {
			throw new Error("No project ID returned from Google Flow");
		}
		flowProjectId = externalId;
		console.log(`[Videos] External project created: ${flowProjectId}`);
	}

	const imageModel = imgModelStr || ImageModel.NANO_BANANA_2;
	const videoModel = model || VideoModel.LITE_LOW_PRIORITY;
	const aspectRatio = ratio || AspectRatio.PORTRAIT;
	const videoMode =
		mode ||
		(inputAssets && inputAssets.length > 0 ? VideoMode.IMAGE_TO_VIDEO : VideoMode.TEXT_TO_VIDEO);

	const _globalResolution = resolution || VideoResolution.FHD_1080P;
	const globalLipsync = lipsync;
	const globalSeed = seed ?? Math.floor(Math.random() * 1000000);

	const mergedMetadata: Record<string, any> = { ...payload.metadata };
	if (payload.priority) {
		mergedMetadata.priority = payload.priority;
	}

	// 1. Tạo bản ghi Video
	const video = em.create(Video, {
		title,
		projectId: flowProjectId,
		type: videoType,
		seriesName,
		mode: videoMode,
		description,
		keyword,
		hashtags: payload.hashtags,
		metadata: mergedMetadata,
		totalScenes: scenes.length,
		status: ProcessStatus.PENDING,
	} as any);
	await em.persist(video).flush();

	// 2. Xử lý Assets (Tài nguyên tham chiếu)
	const activeAssets: Media[] = [];
	let masterFrame: Media | undefined;

	if (inputAssets.length > 0) {
		const isSeries = videoType === VideoType.SERIES && seriesName;
		let existingChars: Media[] = [];

		if (isSeries) {
			existingChars = await em.find(
				Media,
				{ seriesName, status: { $in: [ProcessStatus.COMPLETED, ProcessStatus.PENDING] } as any },
				{ orderBy: { crt: "DESC" } },
			);
		}

		for (let i = 0; i < inputAssets.length; i++) {
			const charInput = inputAssets[i] as any;
			const charName = charInput.name?.toUpperCase();
			const charPrompt = charInput.prompt;
			const charType = charInput.type || MediaType.CHARACTER;
			const charUrl = charInput.url;

			// Logic: FRAME type characters are ALWAYS newly generated for the current video
			if (charType === MediaType.FRAME) {
				const frameMedia = await createMedia(em, {
					name: charName,
					type: MediaType.FRAME,
					index: i,
					video,
					status: ProcessStatus.PENDING,
					prompt: charPrompt,
					model: imageModel,
					ratio: aspectRatio,
					projectId: flowProjectId,
					seed: globalSeed,
				});
				activeAssets.push(frameMedia);
				if (!masterFrame) masterFrame = frameMedia; // First explicit FRAME becomes the masterFrame
			} else {
				let matchedChar: Media | undefined;
				if (isSeries && charType !== MediaType.FILE) {
					matchedChar = existingChars.find(
						(c) => c.name?.trim().toUpperCase() === charName?.trim().toUpperCase(),
					);
				}

				if (matchedChar) {
					console.log(
						`[Videos] Reusing existing asset ${matchedChar.id} (${matchedChar.name}) for series ${seriesName}`,
					);
					activeAssets.push(matchedChar);
					if (matchedChar.status === ProcessStatus.FAILED) {
						console.log(
							`[Videos] Existing character ${matchedChar.id} was FAILED. Auto-retrying...`,
						);
						await retryMedia(em, requestQueue, matchedChar.id);
					}
				} else {
					const charMedia = await createMedia(em, {
						name: charName,
						type: charType,
						index: i,
						video,
						status: ProcessStatus.PENDING,
						prompt: charPrompt,
						model: imageModel,
						ratio: aspectRatio,
						projectId: flowProjectId,
						seriesName: isSeries ? seriesName : undefined,
						seed: globalSeed,
						url: charUrl,
						voice: charInput.voice,
						dialogue: charInput.dialogue,
						narrator: charInput.narrator,
						description: charInput.description,
					});
					activeAssets.push(charMedia);
				}
			}
		}
	}

	// 3. Tạo các Media Cảnh và Frame
	const scenesToDispatch: Media[] = [];
	const framesToDispatch: Media[] = [];

	const allFrames: (Media | null)[] = [];
	if (!masterFrame) {
		for (let i = 0; i < scenes.length; i++) {
			const sceneData = scenes[i];
			const sceneMode = sceneData.mode || videoMode;

			if (sceneMode === VideoMode.IMAGE_TO_VIDEO || sceneMode === VideoMode.SLIDESHOW) {
				const frame = await createMedia(em, {
					name: `Scene ${i + 1} - Frame`,
					type: MediaType.FRAME,
					index: i,
					video,
					status: ProcessStatus.PENDING,
					prompt: sceneData.prompt,
					model: imageModel,
					ratio: aspectRatio,
					seed: sceneData.seed ?? globalSeed,
					negative: sceneData.negative,
				});

				for (const char of activeAssets) {
					frame.refs.add(char);
				}
				allFrames.push(frame);
				framesToDispatch.push(frame);
			} else {
				allFrames.push(null);
			}
		}
		await em.flush();
	}

	for (let i = 0; i < scenes.length; i++) {
		const sceneData = scenes[i];

		let currentRefs: Media[] = [...activeAssets];
		const sceneInputAssets = sceneData.assets || sceneData.characters;

		if (sceneInputAssets && Array.isArray(sceneInputAssets)) {
			if (sceneInputAssets.length === 0) {
				currentRefs = [];
			} else {
				currentRefs = sceneInputAssets
					.map((input: any) => {
						const name =
							typeof input === "string" ? input.toUpperCase() : input.name?.toUpperCase();
						const type = typeof input === "string" ? MediaType.CHARACTER : input.type;
						let matched = activeAssets.find(
							(a) => a.name?.toUpperCase() === name && a.type === type,
						);
						if (!matched) matched = activeAssets.find((a) => a.name?.toUpperCase() === name);
						return matched;
					})
					.filter((asset): asset is Media => !!asset);
			}
		}
		const sceneMode = sceneData.mode || videoMode;
		const sceneRefType = sceneData.ref || payload.ref || ReferenceType.ONE_BY_ONE;

		if (sceneMode === VideoMode.IMAGE_TO_VIDEO || sceneMode === VideoMode.SLIDESHOW) {
			let frameRefs: Media[] = [];
			if (masterFrame) {
				frameRefs = [masterFrame];
			} else if (allFrames[i]) {
				frameRefs = [allFrames[i] as Media];
				if (sceneRefType === ReferenceType.LINK && i < scenes.length - 1 && allFrames[i + 1]) {
					frameRefs.push(allFrames[i + 1] as Media);
				}
			}
			currentRefs = [...frameRefs, ...currentRefs];
		} else if (sceneMode === VideoMode.REFERENCE_TO_VIDEO && activeAssets.length > 0) {
			currentRefs = [...currentRefs];
		}

		const scene = await createMedia(em, {
			name: `Scene ${i + 1}`,
			type: MediaType.SCENE,
			index: i,
			video,
			status: ProcessStatus.PENDING,
			prompt: sceneData.prompt,
			lipsync: sceneData.lipsync || globalLipsync,
			dialogue: sceneData.dialogue,
			dialogs: sceneData.dialogs,
			audio: sceneData.audio,
			subtitle: sceneData.subtitle ?? false,
			tts: sceneData.tts ?? payload.tts ?? false,
			voice: sceneData.voice,
			narrator: sceneData.narrator,
			description: sceneData.description,
			negative: sceneData.negative,
			model: videoModel,
			ratio: aspectRatio,
			mode: sceneMode,
			seed: sceneData.seed ?? globalSeed,
			assets:
				sceneData.assets ||
				(sceneData.characters
					? sceneData.characters.map((c: any) => ({ name: c, type: MediaType.CHARACTER }))
					: undefined),
			characters: sceneData.characters, // Tương thích ngược
		});

		for (const ref of currentRefs) {
			scene.refs.add(ref);
		}
		await em.flush();
		scenesToDispatch.push(scene);
	}

	// 3.5. Tạo và kích hoạt Media Cover (nếu có)
	const coversToDispatch: Media[] = [];

	if (payload.covers && payload.covers.length > 0) {
		for (let i = 0; i < payload.covers.length; i++) {
			const coverData = payload.covers[i];
			const cover = await createMedia(em, {
				name: `Cover ${i + 1}`,
				type: MediaType.COVER,
				index: i,
				video,
				status: ProcessStatus.PENDING,
				prompt: coverData.prompt,
				model: imageModel, // Dùng chung model ảnh của character/frame
				ratio: aspectRatio,
				projectId: flowProjectId,
				seed: coverData.seed ?? globalSeed,
				description: coverData.description,
				assets:
					coverData.assets ||
					(coverData.characters
						? coverData.characters.map((c: any) => ({ name: c, type: MediaType.CHARACTER }))
						: undefined),
				characters: coverData.characters, // Lưu mảng tên nhân vật vào DB (tương thích ngược)
			});

			// Link assets to cover
			let coverRefs = [...activeAssets];
			const coverInputAssets = coverData.assets || coverData.characters;
			if (coverInputAssets && Array.isArray(coverInputAssets)) {
				if (coverInputAssets.length === 0) {
					coverRefs = [];
				} else {
					coverRefs = coverInputAssets
						.map((input: any) => {
							const name =
								typeof input === "string" ? input.toUpperCase() : input.name?.toUpperCase();
							const type = typeof input === "string" ? MediaType.CHARACTER : input.type;
							let matched = activeAssets.find(
								(a) => a.name?.toUpperCase() === name && a.type === type,
							);
							if (!matched) matched = activeAssets.find((a) => a.name?.toUpperCase() === name);
							return matched;
						})
						.filter((asset): asset is Media => !!asset);
				}
			}
			for (const ref of coverRefs) {
				cover.refs.add(ref);
			}
			await em.flush();
			coversToDispatch.push(cover);
		}
	}

	// 4. Kích hoạt Jobs cho Asset/Scene
	const pendingAssets = activeAssets.filter((c) => c.status === ProcessStatus.PENDING);
	let currentDelay = 0;

	for (const char of pendingAssets) {
		const jobType = char.type === MediaType.FILE ? RequestType.FILE : RequestType.CHARACTER;
		await createAndDispatchJob(em, requestQueue, char, jobType, currentDelay);
		currentDelay += Math.floor(Math.random() * (60000 - 30000 + 1)) + 30000;
	}

	for (const cover of coversToDispatch) {
		if (await isMediaReady(em, cover.id)) {
			// Không delay cho Cover vì Image generation rất nhanh và ít bị chặn rate-limit hơn Video
			await createAndDispatchJob(em, requestQueue, cover, RequestType.COVER, 0);
		}
	}

	for (const frame of framesToDispatch) {
		if (await isMediaReady(em, frame.id)) {
			await createAndDispatchJob(em, requestQueue, frame, RequestType.FRAME, currentDelay);
			currentDelay += Math.floor(Math.random() * (60000 - 30000 + 1)) + 30000;
		}
	}

	for (const scene of scenesToDispatch) {
		if (scene.mode === VideoMode.TEXT_TO_VIDEO || scene.mode === VideoMode.REFERENCE_TO_VIDEO) {
			if (await isMediaReady(em, scene.id)) {
				await createAndDispatchJob(em, requestQueue, scene, RequestType.SCENE, currentDelay);
				currentDelay += Math.floor(Math.random() * (60000 - 30000 + 1)) + 30000;
			}
		}
	}

	return video;
}
