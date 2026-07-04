import { RequestType } from "../constants/enums";

/**
 * Tính toán độ ưu tiên (Priority) cho BullMQ.
 * BullMQ quy định: Số càng NHỎ thì độ ưu tiên càng CAO (Tối đa 2,097,152).
 */
export function calculateJobPriority(
	videoCrt: Date,
	requestType: RequestType,
	isPriority = false,
): number {
	if (!videoCrt) return 2000000; // Fallback an toàn nếu lỗi mất dữ liệu

	// 1. Tính toán điểm thời gian gốc (Lấy gốc từ 01/01/2024)
	const baseTime = new Date("2024-01-01T00:00:00Z").getTime();
	let basePriority = Math.floor((videoCrt.getTime() - baseTime) / 60000); // Đơn vị: Phút

	// Giới hạn max là 200,000 để khi nhân 10 sẽ không bị lố giới hạn 2 triệu của BullMQ
	if (basePriority < 1) basePriority = 1;
	if (basePriority > 200000) basePriority = 200000;

	// Nếu là job ưu tiên (VIP), đẩy basePriority về 0 để nằm ở dải ưu tiên cao nhất
	if (isPriority) {
		basePriority = 0;
	}

	// 2. Chừa khoảng trống ở hàng đơn vị (Nhân 10)
	let finalPriority = basePriority * 10;

	// 3. Cộng hệ số công đoạn (Công đoạn càng về đích -> Số càng nhỏ -> Ưu tiên càng cao)
	if (requestType === RequestType.JOIN) {
		finalPriority += 1; // Ưu tiên số 1: Lắp ráp là xong luôn video
	} else if (requestType === RequestType.UPSCALE) {
		finalPriority += 2; // Ưu tiên số 2: Nâng cấp cảnh đang làm dở
	} else {
		// Ưu tiên số 3: Dành cho SCENE, FRAME, CHARACTER... (Các công đoạn khởi tạo đầu tiên)
		finalPriority += 3;
	}

	return finalPriority;
}
