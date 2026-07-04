import { MikroORM } from "@mikro-orm/mongodb";
import Elysia from "elysia";
import { config } from "../config";
import { BaseEntity } from "../entities/base";
import { AgentCommand } from "../entities/command";
import { Job } from "../entities/job";
import { Media } from "../entities/media";
import { Video } from "../entities/video";

let orm: MikroORM;

export async function initORM(): Promise<MikroORM> {
	orm = await MikroORM.init({
		clientUrl: config.mongodbUri,
		entities: [BaseEntity, Media, Video, Job, AgentCommand],
		debug: Bun.env.NODE_ENV !== "production",
		allowGlobalContext: true,
	});
	return orm;
}

export function getORM(): MikroORM {
	if (!orm) throw new Error("ORM not initialized");
	return orm;
}

export const dbPlugin = new Elysia({ name: "db" }).derive({ as: "scoped" }, () => ({
	em: orm.em.fork(),
}));
