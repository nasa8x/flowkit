import { Entity, Enum, Property } from "@mikro-orm/decorators/legacy";
import { ProcessStatus } from "../constants/enums";
import { BaseEntity } from "./base";

@Entity({ tableName: "commands" })
export class AgentCommand extends BaseEntity {
	@Property({ type: "string" })
	command!: string; // e.g. 'trietly', 'giadinh'

	@Property({ nullable: true, type: "text" })
	text?: string; // The user's prompt text

	@Property({ type: "json", nullable: true })
	metadata?: Record<string, any>; // Stores chat_id, message_thread_id, uploadedFiles, etc.

	@Enum({ items: () => ProcessStatus, default: ProcessStatus.PENDING })
	status: ProcessStatus = ProcessStatus.PENDING;

	@Property({ nullable: true, type: "text" })
	result?: string; // Stores the result or error message from the agent

	@Property({ nullable: true, type: "string" })
	videoId?: string; // Links the generated video ID back to the command
}
