import { Entity, Enum, ManyToOne, Property } from "@mikro-orm/decorators/legacy";
import { ProcessStatus, RequestType } from "../constants/enums";
import { BaseEntity } from "./base";
import { Media } from "./media";

@Entity({ collection: "jobs" })
export class Job extends BaseEntity {
	@ManyToOne(() => Media)
	media!: Media;

	@Enum({ items: () => Object.values(RequestType) })
	type!: RequestType;

	@Enum({ items: () => ProcessStatus, default: ProcessStatus.PENDING })
	status: ProcessStatus = ProcessStatus.PENDING;

	@Property({ type: "json", nullable: true })
	data?: Record<string, any>;

	@Property({ nullable: true, type: "text" })
	error?: string;

	@Property({ default: 0, type: "number" })
	retry: number = 0;
}
