import { Queue } from "bullmq";
import Elysia from "elysia";
import { config } from "../config";

export const requestQueue = new Queue("request-queue", {
	connection: { host: config.redis.host, port: config.redis.port },
});

export const queuePlugin = new Elysia({ name: "queue" }).decorate("requestQueue", requestQueue);
