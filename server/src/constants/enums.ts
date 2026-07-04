export enum ImageModel {
	NANO_BANANA_2 = "NANO_BANANA_2",
	NANO_BANANA_PRO = "NANO_BANANA_PRO",
}

export enum VideoModel {
	LITE_LOW_PRIORITY = "LITE_LOW_PRIORITY",
	FAST = "FAST",
}

export enum VideoResolution {
	UHD_4K = "VIDEO_RESOLUTION_4K",
	FHD_1080P = "VIDEO_RESOLUTION_1080P",
}

export enum AspectRatio {
	PORTRAIT = "PORTRAIT",
	LANDSCAPE = "LANDSCAPE",
}

export enum ProcessStatus {
	PENDING = "PENDING",
	PROCESSING = "PROCESSING",
	COMPLETED = "COMPLETED",
	FAILED = "FAILED",
}

export enum MediaType {
	CHARACTER = "CHARACTER",
	FRAME = "FRAME",
	SCENE = "SCENE",
	COVER = "COVER",
	FILE = "FILE",
}

export enum ActionType {
	UPSCALE = "UPSCALE",
	JOIN = "JOIN",
}

export const RequestType = {
	...MediaType,
	...ActionType,
} as const;

export type RequestType = (typeof RequestType)[keyof typeof RequestType];

export enum VideoType {
	SERIES = "SERIES",
	STANDALONE = "STANDALONE",
}

export enum ReferenceType {
	ONE_BY_ONE = "ONE_BY_ONE",
	LINK = "LINK",
}

export enum VideoMode {
	TEXT_TO_VIDEO = "TEXT_TO_VIDEO",
	IMAGE_TO_VIDEO = "IMAGE_TO_VIDEO",
	SLIDESHOW = "SLIDESHOW",
	REFERENCE_TO_VIDEO = "REFERENCE_TO_VIDEO",
}

export enum PaygateTier {
	PAYGATE_TIER_ONE = "PAYGATE_TIER_ONE",
	PAYGATE_TIER_TWO = "PAYGATE_TIER_TWO",
}

export enum ProjectStatus {
	ACTIVE = "ACTIVE",
	ARCHIVED = "ARCHIVED",
	DELETED = "DELETED",
}

export enum Orientation {
	VERTICAL = "VERTICAL",
	HORIZONTAL = "HORIZONTAL",
}

export { ProcessStatus as VideoStatus, ProcessStatus as SceneStatus };
