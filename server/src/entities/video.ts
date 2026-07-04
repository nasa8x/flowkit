import { Collection } from "@mikro-orm/core";
import { Entity, Enum, OneToMany, Property } from "@mikro-orm/decorators/legacy";
import { ProcessStatus, VideoMode, VideoType } from "../constants/enums";
import { BaseEntity } from "./base";
import { Media } from "./media";

@Entity({ collection: "videos" })
export class Video extends BaseEntity {
	@Property({ nullable: true, type: "string" })
	projectId?: string; // External Project ID from Google Flow

	@Enum({ items: () => VideoType, default: VideoType.STANDALONE })
	type: VideoType = VideoType.STANDALONE;

	@Enum({ items: () => VideoMode, default: VideoMode.TEXT_TO_VIDEO })
	mode: VideoMode = VideoMode.TEXT_TO_VIDEO;

	@Property({ type: "string" })
	title!: string;

	@Property({ default: 0, type: "number" })
	totalScenes: number = 0;

	@Property({ default: 0, type: "number" })
	retry: number = 0;

	@Enum({ items: () => ProcessStatus, default: ProcessStatus.PENDING })
	status: ProcessStatus = ProcessStatus.PENDING;

	@Property({ nullable: true, type: "string" })
	finalVideoUrl?: string;

	@Property({ nullable: true, type: "string" })
	seriesName?: string;

	@Property({ type: "string" })
	description!: string;

	@Property({ type: "string" })
	keyword!: string;

	@Property({ type: "json", nullable: true })
	hashtags?: string[];

	@Property({ type: "json", nullable: true })
	metadata?: any;

	@OneToMany(
		() => Media,
		(media: Media) => media.video,
	)
	scenes = new Collection<Media>(this);
}
