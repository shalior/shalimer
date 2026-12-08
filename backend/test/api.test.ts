import { beforeEach, describe, expect, it } from "bun:test";
import type { Hono } from "hono";
import { type AppContext, createContext } from "../src/context.js";
import { createApp } from "../src/http/app.js";

describe("Todo API", () => {
	let ctx: AppContext;
	let app: Hono;

	beforeEach(() => {
		ctx = createContext({ databasePath: ":memory:" });
		app = createApp(ctx);
	});

	it("test_crud", async () => {
		// POST /api/todos
		const createRes = await app.request("/api/todos", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ title: "Buy milk" }),
		});
		expect(createRes.status).toBe(201);
		const created = (await createRes.json()) as { id: number; title: string };
		const id = created.id;
		expect(id).toBeDefined();

		// PATCH /api/todos/:id
		const patchRes = await app.request(`/api/todos/${id}`, {
			method: "PATCH",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ done: true }),
		});
		expect(patchRes.status).toBe(200);
		const patched = (await patchRes.json()) as { done: boolean };
		expect(patched.done).toBe(true);

		const dbRow = ctx.service.findOrFail(id);
		expect(dbRow.completed_at).not.toBeNull();

		// GET /api/todos
		const getRes = await app.request("/api/todos");
		expect(getRes.status).toBe(200);
		const list = (await getRes.json()) as unknown[];
		expect(list).toHaveLength(1);

		// DELETE /api/todos/:id
		const delRes = await app.request(`/api/todos/${id}`, {
			method: "DELETE",
		});
		expect(delRes.status).toBe(204);

		expect(ctx.service.all()).toHaveLength(0);
	});

	it("test_manual_reorder", async () => {
		const a = ctx.service.create("a");
		ctx.service.create("b");
		const c = ctx.service.create("c");

		const res = await app.request("/api/todos/reorder", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ ids: [c.id, a.id] }),
		});

		expect(res.status).toBe(200);
		const list = (await res.json()) as Array<{ title: string }>;
		expect(list[0]?.title).toBe("c");
		expect(list[1]?.title).toBe("a");
		expect(list[2]?.title).toBe("b");
	});

	it("requires one of the configured access tokens", async () => {
		const authedApp = createApp(ctx, { tokens: ["secret", "other-client"] });

		// GET without token
		const unauthRes = await authedApp.request("/api/todos");
		expect(unauthRes.status).toBe(401);
		const unauthJson = (await unauthRes.json()) as { message: string };
		expect(unauthJson.message).toBe("Missing or invalid access token.");

		// GET with wrong token
		const wrongRes = await authedApp.request("/api/todos", {
			headers: { Authorization: "Bearer wrong" },
		});
		expect(wrongRes.status).toBe(401);

		// A token that is a prefix of a valid one
		const prefixRes = await authedApp.request("/api/todos", {
			headers: { Authorization: "Bearer secre" },
		});
		expect(prefixRes.status).toBe(401);

		// Every configured token is accepted
		for (const token of ["secret", "other-client"]) {
			const okRes = await authedApp.request("/api/todos", {
				headers: { Authorization: `Bearer ${token}` },
			});
			expect(okRes.status).toBe(200);
		}

		// /up is always open even when token is configured
		const upRes = await authedApp.request("/up");
		expect(upRes.status).toBe(200);
	});

	it("handles validation errors with 422 and errors shape", async () => {
		// Empty title
		const res1 = await app.request("/api/todos", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ title: "" }),
		});
		expect(res1.status).toBe(422);
		const json1 = (await res1.json()) as {
			message: string;
			errors: Record<string, string[]>;
		};
		expect(json1.message).toBeDefined();
		expect(json1.errors.title).toBeDefined();

		// Non-distinct ids in reorder
		const res2 = await app.request("/api/todos/reorder", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ ids: [1, 1] }),
		});
		expect(res2.status).toBe(422);
		const json2 = (await res2.json()) as { errors: Record<string, string[]> };
		expect(json2.errors.ids).toBeDefined();
	});

	it("handles 404s for missing todos, non-numeric ids, and unknown routes", async () => {
		// Missing numeric id on PATCH
		const res1 = await app.request("/api/todos/999", {
			method: "PATCH",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ title: "New" }),
		});
		expect(res1.status).toBe(404);
		const json1 = (await res1.json()) as { message: string };
		expect(json1.message).toBe("No todo with id 999.");

		// Non-numeric id
		const res2 = await app.request("/api/todos/abc", {
			method: "DELETE",
		});
		expect(res2.status).toBe(404);
		const json2 = (await res2.json()) as { message: string };
		expect(json2.message).toBe("Not Found");

		// Unknown route
		const res3 = await app.request("/api/unknown");
		expect(res3.status).toBe(404);
		const json3 = (await res3.json()) as { message: string };
		expect(json3.message).toBe("Not Found");
	});

	it("hides internal error details in 500 responses", async () => {
		ctx.service.all = () => {
			throw new Error("SQLITE_CORRUPT: database disk image is malformed");
		};
		const errorSpy = console.error;
		console.error = () => {};
		try {
			const res = await app.request("/api/todos");
			expect(res.status).toBe(500);
			expect(await res.json()).toEqual({ message: "Internal Server Error" });
		} finally {
			console.error = errorSpy;
		}
	});

	it("supports subtask REST API endpoints", async () => {
		const todo = ctx.service.create("Project A");

		// POST /api/todos/:id/subtasks
		const createRes = await app.request(`/api/todos/${todo.id}/subtasks`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				title: "Sub A",
				notes: "Markdown notes for Sub A",
			}),
		});
		expect(createRes.status).toBe(201);
		const created = (await createRes.json()) as {
			id: number;
			title: string;
			notes: string | null;
			done: boolean;
		};
		expect(created.title).toBe("Sub A");
		expect(created.notes).toBe("Markdown notes for Sub A");
		expect(created.done).toBe(false);

		// Second subtask
		const createRes2 = await app.request(`/api/todos/${todo.id}/subtasks`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ title: "Sub B" }),
		});
		const created2 = (await createRes2.json()) as { id: number; title: string };

		// GET /api/todos/:id/subtasks
		const getSubRes = await app.request(`/api/todos/${todo.id}/subtasks`);
		expect(getSubRes.status).toBe(200);
		const subList = (await getSubRes.json()) as Array<{
			title: string;
			notes: string | null;
		}>;
		expect(subList).toHaveLength(2);
		expect(subList[0]?.notes).toBe("Markdown notes for Sub A");

		// PATCH /api/subtasks/:id
		const patchRes = await app.request(`/api/subtasks/${created.id}`, {
			method: "PATCH",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				done: true,
				title: "Sub A Done",
				notes: "Updated markdown notes",
			}),
		});
		expect(patchRes.status).toBe(200);
		const patched = (await patchRes.json()) as {
			title: string;
			notes: string | null;
			done: boolean;
		};
		expect(patched.title).toBe("Sub A Done");
		expect(patched.notes).toBe("Updated markdown notes");
		expect(patched.done).toBe(true);

		// GET /api/todos includes subtasks
		const getTodosRes = await app.request("/api/todos");
		const todosList = (await getTodosRes.json()) as Array<{
			subtasks: Array<{ title: string; notes: string | null }>;
		}>;
		expect(todosList[0]?.subtasks).toHaveLength(2);
		expect(todosList[0]?.subtasks[0]?.title).toBe("Sub A Done");
		expect(todosList[0]?.subtasks[0]?.notes).toBe("Updated markdown notes");

		// Reorder subtasks
		const reorderRes = await app.request(
			`/api/todos/${todo.id}/subtasks/reorder`,
			{
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ ids: [created2.id, created.id] }),
			},
		);
		expect(reorderRes.status).toBe(200);
		const reordered = (await reorderRes.json()) as Array<{ id: number }>;
		expect(reordered[0]?.id).toBe(created2.id);

		// DELETE /api/subtasks/:id
		const delRes = await app.request(`/api/subtasks/${created.id}`, {
			method: "DELETE",
		});
		expect(delRes.status).toBe(204);
		expect(ctx.service.subtasksForTodo(todo.id)).toHaveLength(1);
	});

	it("supports tag REST API endpoints and filtering", async () => {
		// POST /api/tags
		const createTagRes = await app.request("/api/tags", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ name: "dev", color: "#7aa2f7" }),
		});
		expect(createTagRes.status).toBe(201);
		const tag = (await createTagRes.json()) as {
			id: number;
			name: string;
		};
		expect(tag.name).toBe("dev");

		// PATCH /api/tags/:id
		const patchTagRes = await app.request(`/api/tags/${tag.id}`, {
			method: "PATCH",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				name: "dev-updated",
			}),
		});
		expect(patchTagRes.status).toBe(200);
		const patchedTag = (await patchTagRes.json()) as {
			name: string;
		};
		expect(patchedTag.name).toBe("dev-updated");

		// GET /api/tags
		const getTagsRes = await app.request("/api/tags");
		expect(getTagsRes.status).toBe(200);
		const tagsList = (await getTagsRes.json()) as Array<{ name: string }>;
		expect(tagsList).toHaveLength(1);

		// POST /api/todos with tag
		const createTodoRes = await app.request("/api/todos", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ title: "Dev Todo", tags: ["dev"] }),
		});
		expect(createTodoRes.status).toBe(201);
		const todo = (await createTodoRes.json()) as {
			id: number;
			title: string;
			tags: Array<{ name: string }>;
		};
		expect(todo.tags).toHaveLength(1);
		expect(todo.tags[0]?.name).toBe("dev");

		// GET /api/todos?tag=dev
		const filteredRes = await app.request("/api/todos?tag=dev");
		expect(filteredRes.status).toBe(200);
		const filteredList = (await filteredRes.json()) as Array<{ title: string }>;
		expect(filteredList).toHaveLength(1);
		expect(filteredList[0]?.title).toBe("Dev Todo");

		// POST /api/todos/:id/tags
		const addTagRes = await app.request(`/api/todos/${todo.id}/tags`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ tag: "ops" }),
		});
		expect(addTagRes.status).toBe(201);
		const opsTag = (await addTagRes.json()) as { id: number; name: string };

		// Archive tag via PATCH /api/tags/:id
		const archiveRes = await app.request(`/api/tags/${opsTag.id}`, {
			method: "PATCH",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ archived: true }),
		});
		expect(archiveRes.status).toBe(200);
		const archivedOps = (await archiveRes.json()) as { archived: boolean };
		expect(archivedOps.archived).toBe(true);

		// GET /api/tags (default) should not include archived tag
		const getTagsDefault = await app.request("/api/tags");
		const defaultList = (await getTagsDefault.json()) as Array<{ id: number }>;
		expect(defaultList.some((t) => t.id === opsTag.id)).toBe(false);

		// GET /api/tags?include_archived=true includes archived tag
		const getTagsAll = await app.request("/api/tags?include_archived=true");
		const allList = (await getTagsAll.json()) as Array<{
			id: number;
			archived: boolean;
		}>;
		expect(allList.some((t) => t.id === opsTag.id && t.archived)).toBe(true);

		// Unarchive tag via PATCH /api/tags/:id
		const unarchiveRes = await app.request(`/api/tags/${opsTag.id}`, {
			method: "PATCH",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ archived: false }),
		});
		expect(unarchiveRes.status).toBe(200);
		const unarchivedOps = (await unarchiveRes.json()) as { archived: boolean };
		expect(unarchivedOps.archived).toBe(false);

		// GET /api/tags now includes it again
		const getTagsAfter = await app.request("/api/tags");
		const afterList = (await getTagsAfter.json()) as Array<{ id: number }>;
		expect(afterList.some((t) => t.id === opsTag.id)).toBe(true);

		// DELETE /api/tags/:id
		const delTagRes = await app.request(`/api/tags/${tag.id}`, {
			method: "DELETE",
		});
		expect(delTagRes.status).toBe(204);
	});

	it("streams SSE events when data changes", async () => {
		const controller = new AbortController();
		const eventsRes = await app.request("/api/events", {
			signal: controller.signal,
		});

		expect(eventsRes.status).toBe(200);
		expect(eventsRes.headers.get("content-type")).toContain(
			"text/event-stream",
		);

		const reader = eventsRes.body?.getReader();
		if (!reader) throw new Error("Expected a response body");

		const decoder = new TextDecoder();
		// Initial ping
		const chunk1 = await reader.read();
		expect(decoder.decode(chunk1.value)).toContain("event: ping");

		// Mutate via service
		ctx.service.create("Realtime todo");

		const chunk2 = await reader.read();
		const text = decoder.decode(chunk2.value);
		expect(text).toContain("event: change");

		controller.abort();
	});

	it("supports CORS preflight and responses for web/mobile clients", async () => {
		const authedApp = createApp(ctx, { tokens: ["secret-token"] });

		// Preflight OPTIONS without Authorization header must succeed with 204
		const optRes = await authedApp.request("/api/todos", {
			method: "OPTIONS",
			headers: {
				Origin: "https://localhost",
				"Access-Control-Request-Method": "GET",
				"Access-Control-Request-Headers": "authorization, content-type",
			},
		});
		expect(optRes.status).toBe(204);
		expect(optRes.headers.get("access-control-allow-origin")).toBe(
			"https://localhost",
		);
		expect(optRes.headers.get("access-control-allow-methods")).toContain("GET");
		expect(optRes.headers.get("access-control-allow-headers")).toContain(
			"Authorization",
		);

		// Authenticated GET with Origin sets CORS headers
		const getRes = await authedApp.request("/api/todos", {
			method: "GET",
			headers: {
				Origin: "http://localhost",
				Authorization: "Bearer secret-token",
			},
		});
		expect(getRes.status).toBe(200);
		expect(getRes.headers.get("access-control-allow-origin")).toBe(
			"http://localhost",
		);
	});

	it("restricts CORS to loopback origins when running without tokens", async () => {
		const localRes = await app.request("/api/todos", {
			method: "GET",
			headers: { Origin: "http://localhost:5173" },
		});
		expect(localRes.status).toBe(200);
		expect(localRes.headers.get("access-control-allow-origin")).toBe(
			"http://localhost:5173",
		);

		const externalRes = await app.request("/api/todos", {
			method: "GET",
			headers: { Origin: "https://evil.example" },
		});
		expect(externalRes.status).toBe(200);
		expect(externalRes.headers.get("access-control-allow-origin")).toBeNull();
	});
});
