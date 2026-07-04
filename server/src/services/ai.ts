import * as fs from "node:fs";
import * as path from "node:path";
import { config } from "../config";

export class AiService {
	async generateVideoPayload(
		topic: string,
		skillName = "thaoduoc",
		sourceContext?: { chat_id?: string; message_thread_id?: number },
	): Promise<any> {
		const skillPath = path.join(process.cwd(), "..", ".agents", "skills", skillName, "SKILL.md");
		let systemPrompt = "";
		try {
			systemPrompt = fs.readFileSync(skillPath, "utf8");
		} catch (e: any) {
			console.error(`[AI] Could not read SKILL.md from ${skillPath}: ${e.message}`);
			systemPrompt = "Bạn là Đạo diễn AI chuyên sinh kịch bản Tinh linh Thảo dược...";
		}

		systemPrompt += "\n\n# CHÚ Ý QUAN TRỌNG DÀNH CHO API (TELEGRAM BOT)\n";
		systemPrompt +=
			"Bạn BẮT BUỘC phải trả về MỘT CHUỖI JSON DUY NHẤT chứa toàn bộ payload của kịch bản. KHÔNG sử dụng tính năng Function/Tool Calling. KHÔNG in ra văn bản thừa.\n";

		if (sourceContext) {
			if (sourceContext.chat_id || sourceContext.message_thread_id) {
				systemPrompt += 'BẮT BUỘC tạo một object "metadata" ở cấp cao nhất của JSON.\n';
				if (sourceContext.chat_id) {
					systemPrompt += `BẮT BUỘC điền giá trị "${sourceContext.chat_id}" vào trường "chat_id" bên trong object "metadata".\n`;
				}
				if (sourceContext.message_thread_id) {
					systemPrompt += `BẮT BUỘC điền giá trị ${sourceContext.message_thread_id} vào trường "message_thread_id" bên trong object "metadata".\n`;
				}
			}
		}

		systemPrompt +=
			"Cấu trúc JSON bắt buộc phải có đủ các trường: title, description, keyword, assets, scenes, seed, mode, model, imageModel, resolution, type, ratio.";

		const userPrompt = `Tạo kịch bản cho: ${topic}`;

		try {
			const responseText = await this.call9Router(systemPrompt, userPrompt, true, 120000);
			return this.extractAndParseJson(responseText);
		} catch (_error) {
			throw new Error("Lỗi khi gọi API sinh kịch bản (Check Token/API Url).");
		}
	}

	async chatWithAI(message: string): Promise<string> {
		const skillPath = path.join(process.cwd(), "..", ".agents", "skills", "thaoduoc", "SKILL.md");
		let systemPrompt = "";
		try {
			systemPrompt = fs.readFileSync(skillPath, "utf8");
		} catch (_e) {
			systemPrompt = "Bạn là Đạo diễn AI chuyên sinh kịch bản Tinh linh Thảo dược...";
		}

		systemPrompt += "\n\n# CHÚ Ý QUAN TRỌNG (TELEGRAM CHAT)\n";
		systemPrompt +=
			"Người dùng đang chat phiếm với bạn. Hãy phản hồi ngắn gọn, giữ đúng thái độ mỏ hỗn, lầy lội của Tinh Linh Thảo Dược. TUYỆT ĐỐI KHÔNG xuất ra JSON hay Tool Call. Chỉ trả lời bằng văn bản bình thường.";

		try {
			return await this.call9Router(systemPrompt, message, false, 60000);
		} catch (_error) {
			throw new Error("Đạo diễn AI đang bận chửi lộn, vui lòng thử lại sau!");
		}
	}

	async sanitizeAudio(dialogue: string): Promise<string> {
		const systemPrompt = `Bạn là Trạm Kiểm Duyệt An Toàn Âm Thanh. Hệ thống TTS đã từ chối lời thoại này vì chứa từ khóa nhạy cảm.
QUY TẮC:
1. Đọc lời thoại và tìm các từ ngữ mô tả bệnh lý quá thực tế (máu, huyết, mủ, ung thư, tế bào), hoặc từ ngữ bạo lực/tiêu cực (chết, giết, đâm, chém, lửa đốt, ác mộng).
2. Viết lại các từ này thành ẩn dụ thơ mộng, dưỡng sinh (vd: "máu" -> "dòng sinh khí", "lửa đốt trong tim" -> "bức bối", "lưỡi đỏ lòm" -> "lưỡi khô khan").
3. GIỮ NGUYÊN cấu trúc ngữ pháp, NGẮN GỌN DƯỚI 35 TỪ.
4. TRẢ VỀ CHUỖI JSON DUY NHẤT: { "safeDialogue": "lời thoại đã sửa" }`;

		const userPrompt = `Lời thoại gốc: "${dialogue}"\nHãy sửa lỗi và trả về JSON.`;
		const responseText = await this.call9Router(systemPrompt, userPrompt, true);
		const parsed = this.extractAndParseJson(responseText);
		return parsed.safeDialogue;
	}

	async sanitizeVisual(prompt: string): Promise<string> {
		const systemPrompt = `Bạn là Trạm Kiểm Duyệt An Toàn Hình Ảnh. AI tạo Video đã từ chối prompt này vì chứa từ khóa nhạy cảm.
QUY TẮC:
1. Đọc prompt Tiếng Anh và tìm các từ khóa nhạy cảm (naked, nude, breast, genitalia, blood, bleeding, kill, murder).
2. Viết lại các từ này thành mô tả an toàn (vd: "naked" -> "wearing elegant silk", "blood" -> "glowing red aura").
3. GIỮ NGUYÊN phong cách hình ảnh (Studio Ghibli...).
4. TRẢ VỀ CHUỖI JSON DUY NHẤT: { "safePrompt": "prompt đã sửa" }`;

		const userPrompt = `Prompt gốc: "${prompt}"\nHãy sửa lỗi và trả về JSON.`;
		const responseText = await this.call9Router(systemPrompt, userPrompt, true);
		const parsed = this.extractAndParseJson(responseText);
		return parsed.safePrompt;
	}

	private async call9Router(
		systemPrompt: string,
		userPrompt: string,
		expectJson = false,
		timeout = 60000,
	): Promise<string> {
		const { apiUrl, apiKey, model } = config.ninerouter;

		if (!apiKey) throw new Error("API Key missing");

		const payload: any = {
			model,
			messages: [
				{ role: "system", content: systemPrompt },
				{ role: "user", content: userPrompt },
			],
			stream: false,
		};

		if (expectJson) {
			payload.response_format = { type: "json_object" };
		}

		try {
			const response = await fetch(apiUrl, {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					Authorization: `Bearer ${apiKey}`,
				},
				body: JSON.stringify(payload),
				signal: AbortSignal.timeout(timeout),
			});

			if (!response.ok) {
				const errorBody = await response.text();
				throw new Error(`9router API returned ${response.status}: ${errorBody}`);
			}

			const data = (await response.json()) as { choices: { message: { content: string } }[] };
			return data.choices[0].message.content;
		} catch (error: any) {
			console.error(`[AI] Error calling 9router API: ${error.message}`);
			throw new Error("API call failed");
		}
	}

	private extractAndParseJson(text: string): any {
		try {
			const match = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
			const jsonStr = match ? match[1] : text;
			return JSON.parse(jsonStr.trim());
		} catch (_e) {
			console.error("[AI] Failed to parse JSON from AI response", text);
			throw new Error("AI trả về cấu trúc không phải là JSON hợp lệ.");
		}
	}
}
