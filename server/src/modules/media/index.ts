import Elysia from "elysia";
import { dbPlugin } from "../../plugins/db";
import { MediaModel } from "./model";
import { createMedia, findAllMedia, findOneMedia, removeMedia, updateMedia } from "./service";

/**
 * Media module — CRUD endpoints cho Media entity.
 * Sử dụng dbPlugin để inject request-scoped EntityManager.
 */
export const mediaModule = new Elysia({ prefix: "/media", name: "media" })
	.use(dbPlugin)
	.post("/", ({ em, body }) => createMedia(em, body), { body: MediaModel.create })
	.get("/", ({ em, query }) => findAllMedia(em, query), { query: MediaModel.query })
	.get("/:id", ({ em, params: { id } }) => findOneMedia(em, id))
	.patch("/:id", ({ em, params: { id }, body }) => updateMedia(em, id, body), {
		body: MediaModel.update,
	})
	.delete("/:id", ({ em, params: { id } }) => removeMedia(em, id));
