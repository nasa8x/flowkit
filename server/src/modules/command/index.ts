import { Elysia, t } from "elysia";
import { ProcessStatus } from "../../constants/enums";
import { AgentCommand } from "../../entities/command";
import { initORM } from "../../plugins/db";

export const commandModule = new Elysia({ prefix: "/command" })
	// Lấy các lệnh chưa thực thi
	.get("/pending", async () => {
		const db = await initORM();
		const em = db.em.fork();

		const commands = await em.find(
			AgentCommand,
			{ status: ProcessStatus.PENDING },
			{ orderBy: { crt: "ASC" }, limit: 1 },
		);
		return { success: true, data: commands };
	})

	// Cập nhật trạng thái lệnh
	.patch(
		"/:id/status",
		async ({ params, body }) => {
			const db = await initORM();
			const em = db.em.fork();

			const command = await em.findOne(AgentCommand, { id: params.id });
			if (!command) throw new Error("Command not found");

			if (body.status) command.status = body.status as ProcessStatus;
			if (body.result) command.result = body.result;
			if (body.videoId) command.videoId = body.videoId;

			await em.flush();
			return { success: true, data: command };
		},
		{
			body: t.Object({
				status: t.Optional(t.Enum(ProcessStatus)),
				result: t.Optional(t.String()),
				videoId: t.Optional(t.String()),
			}),
		},
	);
