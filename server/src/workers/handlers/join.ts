import { MediaType } from "../../constants/enums";
import type { Media } from "../../entities/media";
import * as ffmpegService from "../../services/ffmpeg";
import type { WorkerContext } from "../context";

// ── handleAssembly ──────────────────────────────────────────────

/**
 * Ghép tất cả các scene đã upscale thành video hoàn chỉnh.
 * Sử dụng FFmpeg concat demuxer.
 */
export async function handleAssembly(ctx: WorkerContext, media: Media): Promise<any> {
	await ctx.em.populate(media, ["video", "video.scenes"]);
	const video = media.video;
	if (!video) throw new Error("Video not found for assembly");

	console.log(`Assembling final video for video ${video.id}`);

	const scenes = video.scenes
		.getItems()
		.filter((m: any) => m.type === MediaType.SCENE && m.url)
		.sort((a: any, b: any) => a.index - b.index);

	if (scenes.length === 0) {
		throw new Error("No completed scenes found for assembly");
	}

	return await ffmpegService.assembleVideo(
		video.title || "Unknown Video",
		media.video?.seriesName,
		video.id,
		scenes,
	);
}
