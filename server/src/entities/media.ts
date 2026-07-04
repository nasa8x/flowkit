import { Collection } from "@mikro-orm/core";
import { Entity, Enum, ManyToMany, ManyToOne, Property } from "@mikro-orm/decorators/legacy";
import { MediaType, ProcessStatus, VideoMode, VideoResolution } from "../constants/enums";
import { BaseEntity } from "./base";
import { Video } from "./video";

@Entity({ collection: "medias" })
export class Media extends BaseEntity {
	@Property({ type: "string" })
	name!: string;

	@Property({ default: 0, type: "number" })
	index: number = 0;

	@Enum({ items: () => MediaType, default: MediaType.CHARACTER })
	type: MediaType = MediaType.CHARACTER;

	@Enum({ items: () => ProcessStatus, default: ProcessStatus.PENDING })
	status: ProcessStatus = ProcessStatus.PENDING;

	@Property({ nullable: true, type: "string" })
	step?: string;

	@Property({ default: 0, type: "number" })
	retry: number = 0;

	@Property({ nullable: true, type: "text" })
	error?: string; // Lưu lỗi sinh ra trong quá trình xử lý

	@Property({ type: "json", nullable: true })
	prompt?: any;

	@Property({ nullable: true, type: "text" })
	description?: string;

	@Property({ nullable: true, type: "string" })
	lipsync?: string;

	@Property({ nullable: true, type: "string" })
	dialogue?: string;

	@Property({ type: "json", nullable: true })
	dialogs?: any[];

	@Property({ nullable: true, type: "string" })
	audio?: string; // Prompt tạo nhạc nền

	@Property({ nullable: true, type: "string" })
	narrator?: string;

	@Property({ nullable: true, type: "string" })
	model?: string;

	@Enum({ items: () => VideoMode, nullable: true })
	mode?: VideoMode;

	@Enum({ items: () => VideoResolution, nullable: true })
	resolution?: VideoResolution;

	@Property({ nullable: true, type: "string" })
	voice?: string;

	@Property({ type: "boolean", default: false })
	subtitle: boolean = false;

	@Property({ type: "boolean", default: false })
	tts: boolean = false;

	@Property({ nullable: true, type: "string" })
	negative?: string; // Negative prompt

	@Property({ nullable: true, type: "number" })
	seed?: number;

	@Property({ nullable: true, type: "string" })
	ratio?: string;

	@Property({ nullable: true, type: "string" })
	url?: string;

	@Property({ nullable: true, type: "string" })
	mediaId?: string; // ID từ bên thứ 3 (Luma, Kling...)

	@Property({ nullable: true, type: "string" })
	projectId?: string; // External Project ID (used mainly for global characters that don't belong to a specific video)

	@Property({ nullable: true, type: "string" })
	seriesName?: string; // Tên Series để dùng chung nhân vật

	@Property({ type: "json", nullable: true })
	assets?: { name: string; type: MediaType }[]; // Mảng tài nguyên tham chiếu cụ thể cho Media này (bảo toàn thứ tự)

	/** @deprecated Use assets instead */
	@Property({ type: "json", nullable: true })
	characters?: string[]; // Mảng tên nhân vật cụ thể cho Media này (bảo toàn thứ tự)

	@ManyToMany(() => Media)
	refs = new Collection<Media>(this);

	@ManyToOne(() => Video, { nullable: true })
	video?: Video;
}
