import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { VideosModel } from "./modules/videos/model";

const server = new Server(
	{
		name: "flowkit",
		version: "1.0.0",
	},
	{
		capabilities: {
			tools: {},
		},
	},
);

const API_BASE = "http://127.0.0.1:8688";

server.setRequestHandler(ListToolsRequestSchema, async () => {
	return {
		tools: [
			{
				name: "get_pending_commands",
				description: "Fetch pending Telegram commands from Flowkit server.",
				inputSchema: { type: "object", properties: {} },
			},
			{
				name: "update_command_status",
				description: "Update the status of a Telegram command.",
				inputSchema: {
					type: "object",
					properties: {
						id: { type: "string" },
						status: { type: "string", enum: ["PROCESSING", "COMPLETED", "FAILED"] },
						result: { type: "string" },
						videoId: { type: "string" },
					},
					required: ["id", "status"],
				},
			},
			{
				name: "generate_video",
				description: "Trigger video generation workflow in Flowkit.",
				inputSchema: VideosModel.generate as any,
			},
		],
	};
});

server.setRequestHandler(CallToolRequestSchema, async (request) => {
	try {
		if (request.params.name === "get_pending_commands") {
			const res = await fetch(`${API_BASE}/command/pending`);
			const data = await res.json();
			return {
				content: [{ type: "text", text: JSON.stringify(data) }],
			};
		}
		if (request.params.name === "update_command_status") {
			const { id, status, result, videoId } = request.params.arguments as any;
			const res = await fetch(`${API_BASE}/command/${id}/status`, {
				method: "PATCH",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ status, result, videoId }),
			});
			const data = await res.json();
			return {
				content: [{ type: "text", text: JSON.stringify(data) }],
			};
		}
		if (request.params.name === "generate_video") {
			const payload = request.params.arguments;
			const res = await fetch(`${API_BASE}/videos/generate`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify(payload),
			});
			const text = await res.text();
			let data: any;
			try {
				data = JSON.parse(text);
			} catch (_e) {
				data = { error: "Non-JSON response", status: res.status, text };
			}
			return {
				content: [{ type: "text", text: JSON.stringify(data) }],
			};
		}
		throw new Error("Unknown tool");
	} catch (error: any) {
		return {
			content: [{ type: "text", text: `Error: ${error.message}` }],
			isError: true,
		};
	}
});

async function main() {
	const transport = new StdioServerTransport();
	await server.connect(transport);
	console.error("Flowkit MCP Server running on stdio");
}

main().catch((error) => console.error("Error starting server:", error));
