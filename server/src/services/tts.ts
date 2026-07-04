import * as fs from "node:fs/promises";
import { config } from "../config";
import { fetchWithTimeout } from "../workers/helpers";

/**
 * Chuyển đổi văn bản thành giọng nói bằng Vbee (Async Polling).
 */
export class TtsService {
	async generateSpeech(text: string, voiceId: string, outputPath: string): Promise<string> {
		console.log(
			`[TTS] Generating speech for: "${text.substring(0, 30)}..." using voice: ${voiceId}`,
		);

		const { apiUrl, appId, token } = config.tts;

		if (!appId || !token) {
			throw new Error("TTS_APP_ID or TTS_TOKEN is missing in .env");
		}

		try {
			// 1. Submit Request
			const response = await fetchWithTimeout(apiUrl, {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					Authorization: `Bearer ${token}`,
					"App-id": appId,
				},
				body: JSON.stringify({
					text: text,
					voiceCode: voiceId,
					webhookUrl: "https://dummy-webhook.com", // Cần có để bypass validation của Vbee
				}),
			});

			if (!response.ok) {
				const errorBody = await response.text();
				throw new Error(`Vbee API returned ${response.status}: ${errorBody}`);
			}

			const responseData = (await response.json()) as { requestId?: string };
			const requestId = responseData?.requestId;
			if (!requestId) {
				throw new Error("No requestId returned from Vbee");
			}

			console.log(`[TTS] Vbee Request ID: ${requestId}. Starting to poll for status...`);

			// 2. Poll Status
			const statusUrl = `https://api.vbee.vn/v1/tts/requests/${requestId}`;
			let audioLink: string | null = null;
			let attempts = 0;
			const maxAttempts = 30; // Chờ tối đa 60 giây

			while (attempts < maxAttempts) {
				attempts++;
				await new Promise((resolve) => setTimeout(resolve, 2000));

				try {
					const statusResp = await fetchWithTimeout(statusUrl, {
						headers: {
							Authorization: `Bearer ${token}`,
							"App-id": appId,
						},
					});

					if (!statusResp.ok) continue;

					const statusData = (await statusResp.json()) as { status?: string; audioLink?: string };
					const status = statusData?.status;
					if (status === "SUCCESS" || status === "COMPLETED") {
						audioLink = statusData?.audioLink ?? null;
						break;
					}
					if (status === "FAILED") {
						throw new Error("Vbee TTS generation failed");
					}
				} catch (pollErr: any) {
					if (pollErr.message === "Vbee TTS generation failed") throw pollErr;
					console.warn(`[TTS] Polling attempt ${attempts} failed: ${pollErr.message}`);
				}
			}

			if (!audioLink) {
				throw new Error("Timeout waiting for Vbee TTS audio link");
			}

			// 3. Download Audio
			console.log(`[TTS] Downloading audio from: ${audioLink}`);
			const audioResp = await fetchWithTimeout(audioLink);
			if (!audioResp.ok) {
				throw new Error(`Failed to download audio: ${audioResp.status}`);
			}

			const audioBuffer = await audioResp.arrayBuffer();
			await fs.writeFile(outputPath, Buffer.from(audioBuffer));
			console.log(`[TTS] Successfully generated and downloaded TTS to ${outputPath}`);
			return outputPath;
		} catch (error: any) {
			console.error(`[TTS] Vbee TTS Error: ${error.message}`);
			throw new Error(`Failed to generate TTS: ${error.message}`);
		}
	}
}
