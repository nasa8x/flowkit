import * as fs from "node:fs/promises";
import * as path from "node:path";
import slugify from "slugify";

export function getProjectRoot(): string {
	return process.cwd();
}

export function getStorageDir(): string {
	return path.join(getProjectRoot(), "storage");
}

export function getTtsDir(): string {
	return path.join(getStorageDir(), "tts");
}

export function getMusicDir(): string {
	return path.join(getStorageDir(), "music");
}

export function getOutputDir(): string {
	return path.join(getProjectRoot(), "output");
}

export function getVideoOutputDir(title: string, seriesName?: string): string {
	const slugifyConfig = {
		replacement: " ",
		lower: false,
		strict: true,
		locale: "vi",
		trim: true,
	};

	const cleanTitle = slugify(title, slugifyConfig) || "untitled-video";

	if (seriesName) {
		const cleanSeries = slugify(seriesName, slugifyConfig) || "untitled-series";
		return path.join(getOutputDir(), cleanSeries, cleanTitle);
	}

	return path.join(getOutputDir(), cleanTitle);
}

export async function ensureDir(dirPath: string): Promise<string> {
	await fs.mkdir(dirPath, { recursive: true });
	return dirPath;
}
