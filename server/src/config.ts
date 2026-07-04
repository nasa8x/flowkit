function parseIntArray(str?: string): number[] {
	if (!str) return [];
	return str
		.split(",")
		.map((s) => Number.parseInt(s.trim(), 10))
		.filter((n) => !Number.isNaN(n));
}

function parseOptionalInt(str?: string): number | null {
	if (!str) return null;
	const n = Number.parseInt(str.trim(), 10);
	return Number.isNaN(n) ? null : n;
}

export const config = {
	port: Number(Bun.env.PORT) || 8080,
	mongodbUri: Bun.env.MONGODB_URI || "",
	redis: {
		host: Bun.env.REDIS_HOST || "localhost",
		port: Number(Bun.env.REDIS_PORT) || 6379,
	},
	telegram: {
		token: Bun.env.TELEGRAM_BOT_TOKEN || "",
		adminIds: parseIntArray(Bun.env.TELEGRAM_ADMIN_IDS),
		groupChatId: parseOptionalInt(Bun.env.TELEGRAM_GROUP_CHAT),
	},
	ninerouter: {
		apiKey: Bun.env.NINEROUTER_API_KEY || "",
		model: Bun.env.NINEROUTER_MODEL || "google/gemini-2.5-pro-exp",
		apiUrl: Bun.env.NINEROUTER_API_URL || "https://api.9router.com/v1/chat/completions",
	},
	tts: {
		apiUrl: Bun.env.TTS_API_URL || "https://api.vbee.vn/v1/tts",
		appId: Bun.env.TTS_APP_ID || "",
		token: Bun.env.TTS_TOKEN || "",
	},
	google: {
		flowApi: Bun.env.GOOGLE_FLOW_API || "https://aisandbox-pa.googleapis.com",
		apiKey: Bun.env.GOOGLE_API_KEY || "",
	},
	wsHost: Bun.env.WS_HOST || "127.0.0.1",
} as const;
