import type { EntityManager } from "@mikro-orm/mongodb";
import { ProcessStatus } from "../../constants/enums";
import { Media } from "../../entities/media";

// ── Media Service (stateless, function-based) ───────────────────

/**
 * Tạo mới Media record.
 * Map projectId → project, videoId → video (giống NestJS service).
 */
export async function createMedia(em: EntityManager, data: any): Promise<Media> {
	const payload: any = { ...data };

	if (payload.projectId) {
		payload.project = payload.projectId;
		delete payload.projectId;
	}
	if (payload.videoId) {
		payload.video = payload.videoId;
		delete payload.videoId;
	}

	const media = em.create(Media, payload);
	await em.persist(media).flush();
	return media;
}

/** Lấy danh sách Media theo filter (projectId, videoId, type) */
export async function findAllMedia(em: EntityManager, query: any = {}): Promise<Media[]> {
	const filter: any = {};
	if (query.projectId) filter.project = query.projectId;
	if (query.videoId) filter.video = query.videoId;
	if (query.type) filter.type = query.type;
	return em.find(Media, filter);
}

/** Tìm Media theo id, populate video relation */
export async function findOneMedia(em: EntityManager, id: string): Promise<Media> {
	const media = await em.findOne(Media, { id }, { populate: ["video"] });
	if (!media) throw new Error(`Media ${id} not found`);
	return media;
}

/**
 * Cập nhật Media theo id.
 * Map projectId → project, videoId → video (giống NestJS service).
 */
export async function updateMedia(em: EntityManager, id: string, data: any): Promise<Media> {
	const media = await findOneMedia(em, id);
	const payload: any = { ...data };

	if (payload.projectId) {
		payload.project = payload.projectId;
		delete payload.projectId;
	}
	if (payload.videoId) {
		payload.video = payload.videoId;
		delete payload.videoId;
	}

	em.assign(media, payload);
	await em.flush();
	return media;
}

/** Xoá Media theo id */
export async function removeMedia(em: EntityManager, id: string): Promise<void> {
	const media = await findOneMedia(em, id);
	await em.remove(media).flush();
}

/** Cập nhật status và dữ liệu bổ sung cho Media */
export async function updateMediaStatus(
	em: EntityManager,
	id: string,
	status: ProcessStatus,
	extraData: Partial<Media> = {},
): Promise<Media> {
	const media = await em.findOne(Media, { id });
	if (!media) throw new Error(`Media ${id} not found`);

	media.status = status;
	em.assign(media, extraData);
	await em.flush();
	return media;
}

/**
 * Kiểm tra xem một Media đã đủ điều kiện để chạy chưa (tất cả refs đã COMPLETED)
 */
export async function isMediaReady(em: EntityManager, mediaId: string): Promise<boolean> {
	const media = await em.findOne(Media, { id: mediaId }, { populate: ["refs"] });
	if (!media) return false;
	if (media.refs.length === 0) return true;

	return media.refs.getItems().every((ref) => ref.status === ProcessStatus.COMPLETED);
}

/**
 * Tìm tất cả các Media đang đợi Media này hoàn tất.
 * Trong MongoDB, Mikro-ORM ManyToMany collection lưu mảng các ObjectId.
 */
export async function findDependentMedia(
	em: EntityManager,
	completedMediaId: string,
): Promise<Media[]> {
	const completedMedia = await em.findOne(Media, { id: completedMediaId });
	if (!completedMedia) return [];

	return em.find(Media, {
		refs: completedMedia._id,
		status: ProcessStatus.PENDING,
	});
}
