import { execSync } from "node:child_process";
import * as fsSync from "node:fs";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import type { Media } from "../entities/media";
import * as pathUtils from "./path";

const ffmpegLib = require("fluent-ffmpeg");
ffmpegLib.setFfmpegPath(require("@ffmpeg-installer/ffmpeg").path);

export function getDuration(file: string): number {
	try {
		const stdout = execSync(
			`ffprobe -v error -show_entries format=duration -of default=noprint_wrappers=1:nokey=1 "${file}"`,
		);
		return Number.parseFloat(stdout.toString().trim());
	} catch {
		return 0;
	}
}

export async function mergeAudioVideo(
	videoPath: string,
	audioPath: string,
	outputPath: string,
): Promise<void> {
	const videoDuration = getDuration(videoPath);
	const audioDuration = getDuration(audioPath);

	return new Promise((resolve, reject) => {
		let command = ffmpegLib().input(videoPath).input(audioPath);

		if (videoDuration > 0 && audioDuration > videoDuration) {
			// AUDIO quá dài -> Tăng tốc độ đọc (atempo) để ép nó vừa khít vào Video
			let speedRatio = audioDuration / videoDuration;
			if (speedRatio < 0.5) speedRatio = 0.5;
			if (speedRatio > 100) speedRatio = 100;

			command = command
				.complexFilter([`[1:a]atempo=${speedRatio.toFixed(2)}[a_out]`])
				.outputOptions(["-c:v copy", "-map 0:v:0", "-map [a_out]", "-shortest"]);
			console.log(
				`[FFmpeg] Audio is longer (${audioDuration.toFixed(2)}s) than Video (${videoDuration.toFixed(2)}s). Speeding up audio by ${speedRatio.toFixed(2)}x`,
			);
		} else {
			// AUDIO bằng hoặc ngắn hơn -> Để tự nhiên, KHÔNG cắt video
			command = command.outputOptions(["-c:v copy", "-c:a aac", "-map 0:v:0", "-map 1:a:0"]);
			console.log(
				`[FFmpeg] Audio (${audioDuration.toFixed(2)}s) is shorter or equal to Video (${videoDuration.toFixed(2)}s). Applying normal merge without cutting video.`,
			);
		}

		command
			.save(outputPath)
			.on("error", (err: any) => {
				console.error(`[FFmpeg] Merge Audio/Video Error: ${err.message}`);
				reject(err);
			})
			.on("end", () => {
				resolve();
			});
	});
}

export async function createVideoFromImage(
	imagePath: string,
	audioPath: string,
	outputPath: string,
): Promise<void> {
	const audioDuration = getDuration(audioPath);

	return new Promise((resolve, reject) => {
		console.log(
			`[FFmpeg] Creating SLIDESHOW video from image ${imagePath} and audio ${audioPath} with duration ${audioDuration}s...`,
		);
		ffmpegLib()
			.input(imagePath)
			.inputOptions(["-loop 1", "-framerate 25"])
			.input(audioPath)
			.outputOptions([
				"-c:v libx264",
				"-tune stillimage",
				"-c:a aac",
				"-b:a 192k",
				"-pix_fmt yuv420p",
				`-t ${audioDuration}`,
			])
			.save(outputPath)
			.on("error", (err: any) => {
				console.error(`[FFmpeg] Create Video from Image Error: ${err.message}`);
				reject(err);
			})
			.on("end", () => {
				console.log(`[FFmpeg] Successfully created SLIDESHOW video at ${outputPath}`);
				resolve();
			});
	});
}

function formatAssTime(seconds: number): string {
	const h = Math.floor(seconds / 3600);
	const m = Math.floor((seconds % 3600) / 60);
	const s = Math.floor(seconds % 60);
	const cs = Math.floor((seconds % 1) * 100);
	return `${h}:${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}.${cs.toString().padStart(2, "0")}`;
}

function generateKaraokeEvents(
	text: string,
	startAbsoluteSec: number,
	durationSec: number,
): string {
	if (!text) return "";
	const cleanText = text.replace(/\\N/g, " ");
	const words = cleanText.split(/\s+/).filter((w: string) => w.length > 0);
	if (words.length === 0) return "";

	const chunks: string[][] = [];
	let currentChunk: string[] = [];
	for (const w of words) {
		currentChunk.push(w);
		const hasPunct = /[.,!?]/.test(w);
		if (currentChunk.length >= 12 || (currentChunk.length >= 6 && hasPunct)) {
			chunks.push(currentChunk);
			currentChunk = [];
		}
	}
	if (currentChunk.length > 0) chunks.push(currentChunk);

	const totalCs = Math.floor(durationSec * 100);
	const csPerWord = Math.floor((totalCs / words.length) * 1.05);

	let events = "";
	let currentTimeSec = startAbsoluteSec;

	for (const chunk of chunks) {
		const chunkDurationSec = (chunk.length / words.length) * durationSec;
		const chunkStartStr = formatAssTime(currentTimeSec);

		currentTimeSec += chunkDurationSec;
		if (currentTimeSec > startAbsoluteSec + durationSec) {
			currentTimeSec = startAbsoluteSec + durationSec;
		}
		const chunkEndStr = formatAssTime(currentTimeSec);

		let karaokeText = "";
		for (const w of chunk) {
			karaokeText += `{\\\\kf${csPerWord}}${w} `;
		}

		events += `Dialogue: 0,${chunkStartStr},${chunkEndStr},Default,,0,0,0,,${karaokeText.trim()}\n`;
	}
	return events;
}

export async function assembleVideo(
	videoTitle: string,
	seriesName: string | undefined,
	videoId: string,
	scenes: Media[],
): Promise<{ final_url: string }> {
	const outDir = pathUtils.getVideoOutputDir(videoTitle, seriesName);
	await pathUtils.ensureDir(outDir);
	const safeTitleName = path.basename(outDir);
	const finalOutPath = path.join(outDir, `${safeTitleName}.mp4`);

	const tmpDir = path.join(pathUtils.getVideoOutputDir(videoTitle, seriesName), "tmp");
	await pathUtils.ensureDir(tmpDir);

	const listFilePath = path.join(tmpDir, `concat_list_${videoId}.txt`);
	const masterAssPath = path.join(tmpDir, `master_${videoId}.ass`);

	const inputPaths: string[] = [];
	let fileContent = "";

	for (const scene of scenes) {
		if (scene.url?.startsWith("file://")) {
			const filePath = scene.url.replace("file://", "");
			inputPaths.push(filePath);
			fileContent += `file '${filePath}'\n`;
		}
	}

	if (inputPaths.length === 0) {
		throw new Error("No valid local files found for assembly");
	}

	await fs.writeFile(listFilePath, fileContent);
	console.log(`[FFmpeg] Merging ${inputPaths.length} scenes using stable concat demuxer...`);

	const durations = inputPaths.map((f) => getDuration(f));

	let assContent = `[Script Info]\nScriptType: v4.00+\nPlayResX: 1080\nPlayResY: 1920\nWrapStyle: 1\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Default,Arial,65,&H0000D7FF,&H00FFFFFF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,5,3,2,50,50,250,1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n`;

	let currentAbsoluteTime = 0.0;
	let hasSubtitles = false;

	for (let i = 0; i < scenes.length; i++) {
		const scene = scenes[i];
		const duration = durations[i];

		const dialogueText =
			scene.dialogue ||
			(scene.dialogs && Array.isArray(scene.dialogs)
				? scene.dialogs.map((d: any) => d.text).join(" ")
				: "");

		if (scene.subtitle === true && dialogueText && dialogueText.trim().length > 0) {
			hasSubtitles = true;
			const karaokeEvents = generateKaraokeEvents(dialogueText, currentAbsoluteTime, duration);
			assContent += karaokeEvents;
		}

		currentAbsoluteTime += duration;
	}

	const isSlideshow = scenes.length > 0 && scenes[0].mode === "SLIDESHOW";
	let videoFilter = isSlideshow
		? "scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920"
		: "crop=1036:1840:22:0,scale=1080:1920";
	if (hasSubtitles) {
		fsSync.writeFileSync(masterAssPath, assContent);
		videoFilter += `,ass='${masterAssPath.replace(/\\/g, "/")}'`;
	}

	return new Promise((resolve, reject) => {
		ffmpegLib()
			.input(listFilePath)
			.inputOptions(["-f concat", "-safe 0"])
			.videoFilter(videoFilter)
			.audioFilter("volume=1.5")
			.outputOptions([
				"-c:v libx264",
				"-crf 21",
				"-maxrate 6M",
				"-bufsize 12M",
				"-preset fast",
				"-c:a aac",
				"-b:a 128k",
				"-pix_fmt yuv420p",
				"-map_metadata -1",
			])
			.save(finalOutPath)
			.on("error", (err: any) => {
				console.error(`[FFmpeg] FFmpeg Error during stable concat assembly: ${err.message}`);
				reject(err);
			})
			.on("end", () => {
				console.log(`[FFmpeg] Successfully assembled stable video to ${finalOutPath}`);
				resolve({ final_url: `file://${finalOutPath}` });
			});
	});
}

export async function mergeMultiTtsAudio(
	chunkPaths: { path: string; startMs: number }[],
	outputPath: string,
): Promise<void> {
	if (chunkPaths.length === 0) return;

	let ffmpegCmd = "ffmpeg -y";
	for (const chunk of chunkPaths) {
		ffmpegCmd += ` -i "${chunk.path}"`;
	}

	let filterComplex = "";
	chunkPaths.forEach((chunk, i) => {
		if (chunk.startMs > 0) {
			filterComplex += `[${i}]adelay=${chunk.startMs}|${chunk.startMs}[a${i}]; `;
		} else {
			filterComplex += `[${i}]anull[a${i}]; `;
		}
	});

	const inputs = chunkPaths.map((_, i) => `[a${i}]`).join("");

	if (chunkPaths.length > 1) {
		filterComplex += `${inputs}amix=inputs=${chunkPaths.length}:duration=longest:dropout_transition=0:normalize=0[out]`;
	} else {
		filterComplex += "[a0]anull[out]";
	}

	ffmpegCmd += ` -filter_complex "${filterComplex}" -map "[out]" -c:a libmp3lame -b:a 128k "${outputPath}"`;
	try {
		execSync(ffmpegCmd);
	} catch (ffmpegErr: any) {
		console.error(
			`[FFmpeg] Multi-voice FFmpeg failed. Retrying without normalize=0: ${ffmpegErr.message}`,
		);
		const fallbackFilter = filterComplex.replace(":normalize=0", "");
		const fallbackCmd = ffmpegCmd.replace(filterComplex, fallbackFilter);
		execSync(fallbackCmd);
	}
}

export function generateSilenceAudio(duration: number, outputPath: string): void {
	execSync(
		`ffmpeg -y -f lavfi -i anullsrc=r=44100:cl=stereo -t ${duration} -c:a libmp3lame -b:a 128k "${outputPath}"`,
	);
}
