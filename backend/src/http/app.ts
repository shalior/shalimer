import crypto from "node:crypto";
import { zValidator } from "@hono/zod-validator";
import { localhostHostValidation } from "@modelcontextprotocol/hono";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/server";
import { type Context, Hono, type MiddlewareHandler } from "hono";
import { cors } from "hono/cors";
import { logger } from "hono/logger";
import { streamSSE } from "hono/streaming";
import { z } from "zod";
import type { AppContext } from "../context.js";
import { createMcpServer } from "../mcp/server.js";
import { NotFoundError } from "../todos/errors.js";
import {
	notesSchema,
	orderIdsSchema,
	tagColorSchema,
	tagIdentifiersSchema,
	tagNameSchema,
	titleSchema,
} from "../todos/schemas.js";
import {
	serializeSubtask,
	serializeTag,
	serializeTodo,
} from "../todos/serialize.js";

export interface AppOptions {
	/** Accepted bearer tokens. Empty or missing disables authentication. */
	tokens?: string[];
	logging?: boolean;
}

const booleanSchema = z.union([
	z.boolean(),
	z.literal(1).transform(() => true),
	z.literal(0).transform(() => false),
	z.literal("1").transform(() => true),
	z.literal("0").transform(() => false),
	z.literal("true").transform(() => true),
	z.literal("false").transform(() => false),
]);

const createTodoSchema = z.object({
	title: titleSchema,
	notes: notesSchema.optional(),
	tags: tagIdentifiersSchema.optional(),
});

const updateTodoSchema = z.object({
	title: titleSchema.optional(),
	notes: notesSchema.optional(),
	done: booleanSchema.optional(),
	tags: tagIdentifiersSchema.optional(),
});

const createTagSchema = z.object({
	name: tagNameSchema,
	color: tagColorSchema.optional(),
});

const updateTagSchema = z.object({
	name: tagNameSchema.optional(),
	color: tagColorSchema.optional(),
	archived: booleanSchema.optional(),
});

const addTagToTodoSchema = z.object({
	tag: z.union([z.number().int(), tagNameSchema]),
});

const setTodoTagsSchema = z.object({
	tags: tagIdentifiersSchema,
});

const createSubtaskSchema = z.object({
	title: titleSchema,
	notes: notesSchema.optional(),
});

const updateSubtaskSchema = z.object({
	title: titleSchema.optional(),
	notes: notesSchema.optional(),
	done: booleanSchema.optional(),
});

const reorderSchema = z.object({
	ids: orderIdsSchema.min(1),
});

const sha256 = (value: string) =>
	crypto.createHash("sha256").update(value).digest();

function isLocalOrigin(origin: string): boolean {
	try {
		const url = new URL(origin);
		if (
			url.protocol !== "http:" &&
			url.protocol !== "https:" &&
			url.protocol !== "capacitor:"
		) {
			return false;
		}
		return (
			url.hostname === "localhost" ||
			url.hostname === "127.0.0.1" ||
			url.hostname === "[::1]"
		);
	} catch {
		return false;
	}
}

/**
 * Checks the bearer token against every accepted token. Comparing fixed-length
 * hashes with timingSafeEqual leaks neither the token nor its length.
 */
function isTokenValid(
	authHeader: string | undefined,
	tokenHashes: Buffer[],
): boolean {
	const match = authHeader?.match(/^Bearer\s+(.+)$/i);
	if (!match?.[1]) return false;
	const provided = sha256(match[1]);
	let valid = false;
	for (const hash of tokenHashes) {
		valid = crypto.timingSafeEqual(provided, hash) || valid;
	}
	return valid;
}

function parseId(c: Context, param = "id"): number {
	const idStr = c.req.param(param);
	if (!idStr || !/^\d+$/.test(idStr)) {
		throw new NotFoundError();
	}
	const id = Number(idStr);
	if (!Number.isSafeInteger(id) || id <= 0) {
		throw new NotFoundError();
	}
	return id;
}

function validatorHook<T extends z.ZodType>(schema: T) {
	return zValidator("json", schema, (result, c) => {
		if (!result.success) {
			const errors: Record<string, string[]> = {};
			for (const issue of result.error.issues) {
				const field = issue.path.join(".") || "body";
				errors[field] = errors[field] || [];
				errors[field].push(issue.message);
			}
			return c.json(
				{
					message:
						result.error.issues[0]?.message || "The given data was invalid.",
					errors,
				},
				422,
			);
		}
	});
}

export function createApp(ctx: AppContext, options: AppOptions = {}): Hono {
	const app = new Hono();
	const tokenHashes = (options.tokens ?? []).map(sha256);

	app.use(
		"*",
		cors({
			origin: (origin) => {
				if (!origin) return tokenHashes.length > 0 ? "*" : "";
				if (tokenHashes.length > 0 || isLocalOrigin(origin)) {
					return origin;
				}
				return "";
			},
			allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
			allowHeaders: [
				"Content-Type",
				"Authorization",
				"Accept",
				"X-Requested-With",
			],
			exposeHeaders: ["Content-Length"],
			maxAge: 86400,
		}),
	);

	if (options.logging) {
		app.use(logger());
	}

	if (tokenHashes.length > 0) {
		const auth: MiddlewareHandler = async (c, next) => {
			if (!isTokenValid(c.req.header("authorization"), tokenHashes)) {
				return c.json({ message: "Missing or invalid access token." }, 401);
			}
			await next();
		};
		app.use("/api/*", auth);
		app.use("/mcp/*", auth);
	}

	// Always open
	app.get("/", (c) => c.json({ service: "shalimer-backend", status: "ok" }));
	app.get("/up", (c) => c.text("OK", 200));

	// Live updates: a "change" event after every write, and a "ping" every 25s
	// so clients can tell a dead connection from a quiet one.
	app.get("/api/events", (c) =>
		streamSSE(c, async (stream) => {
			const send = (event: "change" | "ping") =>
				stream.writeSSE({ event, data: event }).catch(() => {});
			stream.onAbort(ctx.service.subscribe(() => void send("change")));
			while (!stream.aborted) {
				await send("ping");
				await stream.sleep(25_000);
			}
		}),
	);

	// REST API
	app.get("/api/todos", (c) => {
		const tag = c.req.query("tag");
		const list = ctx.service.all(true, tag);
		return c.json(list.map(serializeTodo));
	});

	app.post("/api/todos", validatorHook(createTodoSchema), (c) => {
		const body = c.req.valid("json");
		const todo = ctx.service.create(body.title, body.notes, body.tags);
		return c.json(serializeTodo(todo), 201);
	});

	app.patch("/api/todos/:id", validatorHook(updateTodoSchema), (c) => {
		const id = parseId(c);
		const body = c.req.valid("json");
		const todo = ctx.service.update(id, body);
		return c.json(serializeTodo(todo));
	});

	app.delete("/api/todos/:id", (c) => {
		const id = parseId(c);
		ctx.service.delete(id);
		return c.body(null, 204);
	});

	app.post("/api/todos/reorder", validatorHook(reorderSchema), (c) => {
		const body = c.req.valid("json");
		ctx.service.applyOrder(body.ids);
		const list = ctx.service.all();
		return c.json(list.map(serializeTodo));
	});

	// Tags REST API
	app.get("/api/tags", (c) => {
		const includeArchived = c.req.query("include_archived") === "true";
		const tagsList = ctx.service.allTags(includeArchived);
		return c.json(tagsList.map(serializeTag));
	});

	app.post("/api/tags", validatorHook(createTagSchema), (c) => {
		const body = c.req.valid("json");
		try {
			const tag = ctx.service.createTag(body.name, body.color);
			return c.json(serializeTag(tag), 201);
		} catch (err) {
			const msg = err instanceof Error ? err.message : String(err);
			return c.json({ message: msg, errors: { name: [msg] } }, 422);
		}
	});

	app.patch("/api/tags/:id", validatorHook(updateTagSchema), (c) => {
		const id = parseId(c);
		const body = c.req.valid("json");
		try {
			const tag = ctx.service.updateTag(id, body);
			return c.json(serializeTag(tag));
		} catch (err) {
			if (err instanceof NotFoundError) throw err;
			const msg = err instanceof Error ? err.message : String(err);
			return c.json({ message: msg, errors: { name: [msg] } }, 422);
		}
	});

	app.delete("/api/tags/:id", (c) => {
		const id = parseId(c);
		ctx.service.deleteTag(id);
		return c.body(null, 204);
	});

	app.post("/api/tags/reorder", validatorHook(reorderSchema), (c) => {
		const body = c.req.valid("json");
		ctx.service.applyTagOrder(body.ids);
		const tagsList = ctx.service.allTags();
		return c.json(tagsList.map(serializeTag));
	});

	// Todo-tag association endpoints
	app.post("/api/todos/:id/tags", validatorHook(addTagToTodoSchema), (c) => {
		const todoId = parseId(c);
		const body = c.req.valid("json");
		const tag = ctx.service.addTagToTodo(todoId, body.tag);
		return c.json(serializeTag(tag), 201);
	});

	app.put("/api/todos/:id/tags", validatorHook(setTodoTagsSchema), (c) => {
		const todoId = parseId(c);
		const body = c.req.valid("json");
		const tags = ctx.service.setTodoTags(todoId, body.tags);
		return c.json(tags.map(serializeTag));
	});

	app.delete("/api/todos/:id/tags/:tagId", (c) => {
		const todoId = parseId(c);
		const tagId = parseId(c, "tagId");
		ctx.service.removeTagFromTodo(todoId, tagId);
		return c.body(null, 204);
	});

	// Subtasks REST API
	app.get("/api/todos/:id/subtasks", (c) => {
		const todoId = parseId(c);
		const subtasks = ctx.service.subtasksForTodo(todoId);
		return c.json(subtasks.map(serializeSubtask));
	});

	app.post(
		"/api/todos/:id/subtasks",
		validatorHook(createSubtaskSchema),
		(c) => {
			const todoId = parseId(c);
			const body = c.req.valid("json");
			const subtask = ctx.service.createSubtask(todoId, body.title, body.notes);
			return c.json(serializeSubtask(subtask), 201);
		},
	);

	app.patch("/api/subtasks/:id", validatorHook(updateSubtaskSchema), (c) => {
		const id = parseId(c);
		const body = c.req.valid("json");
		const subtask = ctx.service.updateSubtask(id, body);
		return c.json(serializeSubtask(subtask));
	});

	app.delete("/api/subtasks/:id", (c) => {
		const id = parseId(c);
		ctx.service.deleteSubtask(id);
		return c.body(null, 204);
	});

	app.post(
		"/api/todos/:id/subtasks/reorder",
		validatorHook(reorderSchema),
		(c) => {
			const todoId = parseId(c);
			const body = c.req.valid("json");
			ctx.service.applySubtaskOrder(todoId, body.ids);
			const subtasks = ctx.service.subtasksForTodo(todoId);
			return c.json(subtasks.map(serializeSubtask));
		},
	);

	// MCP HTTP endpoint. Without tokens it is only safe on localhost, so guard
	// against DNS rebinding; with tokens it may be reached under any host name.
	if (tokenHashes.length === 0) {
		app.use("/mcp/*", localhostHostValidation());
	}

	app.all("/mcp/todos", async (c) => {
		const mcpServer = createMcpServer(ctx.service);
		const transport = new WebStandardStreamableHTTPServerTransport({
			sessionIdGenerator: undefined,
		});
		await mcpServer.connect(transport);
		return transport.handleRequest(c.req.raw);
	});

	// Errors and Not Found
	app.notFound((c) => c.json({ message: "Not Found" }, 404));

	app.onError((err, c) => {
		if (err instanceof NotFoundError) {
			return c.json({ message: err.message }, 404);
		}
		// Log the details, but do not show internals to the client.
		console.error("Server error:", err);
		return c.json({ message: "Internal Server Error" }, 500);
	});

	return app;
}
