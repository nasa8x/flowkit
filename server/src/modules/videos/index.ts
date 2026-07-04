import Elysia, { t } from "elysia";
import { dbPlugin } from "../../plugins/db";
import { queuePlugin } from "../../plugins/queue";
import type { BridgeService } from "../bridge/service";
import { VideosModel } from "./model";
import * as VideosService from "./service";
import * as Workflow from "./workflow";

/**
 * Factory function nhận BridgeService từ bên ngoài (manual wiring).
 * Trả về Elysia plugin với prefix /videos và tất cả routes.
 */
export function createVideosModule(bridgeService: BridgeService) {
	return (
		new Elysia({ prefix: "/videos", name: "videos" })
			.use(dbPlugin)
			.use(queuePlugin)
			// ── Generate ────────────────────────────────────────────
			.post(
				"/generate",
				({ em, requestQueue, body }) => Workflow.generate(em, bridgeService, requestQueue, body),
				{ body: VideosModel.generate },
			)
			// ── CRUD ────────────────────────────────────────────────
			.post("/", ({ em, body }) => VideosService.createVideo(em, body), {
				body: VideosModel.create,
			})
			.get("/", ({ em }) => VideosService.findLatestVideos(em))
			.get("/pending", ({ em }) => VideosService.findUnfinishedVideos(em))
			.get("/failed", ({ em }) => VideosService.findLatestFailedVideos(em))
			.get("/assets", ({ em, query }) => VideosService.getAssets(em, query.seriesName), {
				query: t.Object({
					seriesName: t.Optional(t.String()),
				}),
			})
			.get("/:id", ({ em, params: { id } }) => VideosService.findOneVideo(em, id))
			.get("/:id/scenes", ({ em, params: { id } }) => VideosService.getScenes(em, id))
			.get("/:id/covers", ({ em, params: { id } }) => VideosService.getCovers(em, id))
			.patch("/:id", ({ em, params: { id }, body }) => VideosService.updateVideo(em, id, body), {
				body: VideosModel.update,
			})
			.delete("/:id", ({ em, requestQueue, params: { id } }) =>
				VideosService.removeVideo(em, requestQueue, id),
			)
			// ── Retry ───────────────────────────────────────────────
			.post("/:id/retry", ({ em, requestQueue, params: { id } }) =>
				VideosService.retryVideo(em, requestQueue, id),
			)
			.post("/retry-all", ({ em, requestQueue }) => VideosService.retryAllFailed(em, requestQueue))
			.post("/media/:mediaId/retry", ({ em, requestQueue, params: { mediaId } }) =>
				VideosService.retryMedia(em, requestQueue, mediaId),
			)
			.post("/media/:mediaId/regenerate", ({ em, requestQueue, params: { mediaId } }) =>
				VideosService.regenerateMedia(em, requestQueue, mediaId),
			)
	);
}
