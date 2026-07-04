import { t } from "elysia";
import {
	AspectRatio,
	ImageModel,
	MediaType,
	Orientation,
	ProcessStatus,
	ReferenceType,
	VideoMode,
	VideoModel,
	VideoResolution,
	VideoType,
} from "../../constants/enums";

// ── Sub-schemas ─────────────────────────────────────────────────

const AssetReferenceSchema = t.Object({
	name: t.String(),
	type: t.Enum(MediaType),
});

const AssetSchema = t.Object({
	name: t.String(),
	prompt: t.Optional(t.Any()),
	url: t.Optional(t.String()),
	type: t.Optional(t.Enum(MediaType)),
	voice: t.Optional(t.String()),
	dialogue: t.Optional(t.String()),
	narrator: t.Optional(t.String()),
	description: t.Optional(t.String()),
});

const SceneSchema = t.Object({
	prompt: t.Optional(t.Any()),
	lipsync: t.Optional(t.String()),
	voice: t.Optional(t.String()),
	mode: t.Optional(t.Enum(VideoMode)),
	dialogue: t.Optional(t.String()),
	dialogs: t.Optional(t.Array(t.Any())),
	audio: t.Optional(t.String()),
	narrator: t.Optional(t.String()),
	negative: t.Optional(t.String()),
	subtitle: t.Optional(t.Boolean()),
	tts: t.Optional(t.Boolean()),
	seed: t.Optional(t.Number()),
	ref: t.Optional(t.Enum(ReferenceType)),
	assets: t.Optional(t.Array(AssetReferenceSchema)),
	characters: t.Optional(t.Array(t.String())),
	description: t.Optional(t.String()),
});

const CoverSchema = t.Object({
	prompt: t.Optional(t.Any()),
	negative: t.Optional(t.String()),
	seed: t.Optional(t.Number()),
	assets: t.Optional(t.Array(AssetReferenceSchema)),
	characters: t.Optional(t.Array(t.String())),
	description: t.Optional(t.String()),
});

const GenerateVideoSchema = t.Object({
	title: t.String(),
	description: t.Optional(t.String()),
	keyword: t.Optional(t.String()),
	hashtags: t.Optional(t.Array(t.String())),
	priority: t.Optional(t.Boolean()),
	assets: t.Optional(t.Array(AssetSchema)),
	/** @deprecated Use assets instead */
	characters: t.Optional(t.Array(AssetSchema)),
	covers: t.Optional(t.Array(CoverSchema)),
	scenes: t.Array(SceneSchema),
	ratio: t.Optional(t.Enum(AspectRatio)),
	type: t.Optional(t.Enum(VideoType)),
	seriesName: t.Optional(t.String()),
	mode: t.Optional(t.Enum(VideoMode)),
	model: t.Optional(t.Enum(VideoModel)),
	imageModel: t.Optional(t.Enum(ImageModel)),
	resolution: t.Optional(t.Enum(VideoResolution)),
	lipsync: t.Optional(t.String()),
	seed: t.Optional(t.Number()),
	ref: t.Optional(t.Enum(ReferenceType)),
	metadata: t.Optional(t.Any()),
	tts: t.Optional(t.Boolean()),
});

const CreateVideoSchema = t.Object({
	projectId: t.String(),
	title: t.String(),
	description: t.String(),
	keyword: t.String(),
	hashtags: t.Optional(t.Array(t.String())),
	displayOrder: t.Optional(t.Number()),
	status: t.Optional(t.Enum(ProcessStatus)),
	orientation: t.Optional(t.Enum(Orientation)),
	tags: t.Optional(t.String()),
});

const UpdateVideoSchema = t.Partial(CreateVideoSchema);

// ── Exported model namespace ────────────────────────────────────

export const VideosModel = {
	generate: GenerateVideoSchema,
	create: CreateVideoSchema,
	update: UpdateVideoSchema,
	scene: SceneSchema,
	cover: CoverSchema,
	asset: AssetSchema,
	assetReference: AssetReferenceSchema,
};
