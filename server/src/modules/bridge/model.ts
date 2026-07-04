import { t } from "elysia";

export const BridgeModel = {
	callback: t.Object(
		{
			id: t.Optional(t.String()),
		},
		{ additionalProperties: true },
	),
};
