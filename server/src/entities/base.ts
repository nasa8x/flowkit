import { PrimaryKey, Property, SerializedPrimaryKey } from "@mikro-orm/decorators/legacy";
import type { ObjectId } from "@mikro-orm/mongodb";

export abstract class BaseEntity {
	@PrimaryKey({ type: "ObjectId" })
	_id!: ObjectId;

	@SerializedPrimaryKey({ type: "string" })
	id!: string;

	@Property({ type: "Date" })
	crt: Date = new Date();

	@Property({ onUpdate: () => new Date(), type: "Date" })
	at: Date = new Date();
}
