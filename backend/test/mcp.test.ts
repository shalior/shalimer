import { beforeEach, describe, expect, it } from "bun:test";
import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { type AppContext, createContext } from "../src/context.js";
import { createApp } from "../src/http/app.js";
import { createMcpServer } from "../src/mcp/server.js";

describe("MCP Server", () => {
	let ctx: AppContext;
	let client: Client;

	beforeEach(async () => {
		ctx = createContext({ databasePath: ":memory:" });
		const server = createMcpServer(ctx.service);

		client = new Client({ name: "test-client", version: "1.0.0" });
		const [clientTransport, serverTransport] =
			InMemoryTransport.createLinkedPair();
		await Promise.all([
			server.connect(serverTransport),
			client.connect(clientTransport),
		]);
	});

	it("lists all 20 tools with correct names and descriptions", async () => {
		const result = await client.listTools();
		const toolNames = result.tools.map((t) => t.name);

		expect(toolNames).toContain("list-todos");
		expect(toolNames).toContain("get-todo");
		expect(toolNames).toContain("add-todo");
		expect(toolNames).toContain("update-todo");
		expect(toolNames).toContain("complete-todo");
		expect(toolNames).toContain("delete-todo");
		expect(toolNames).toContain("reorder-todos");
		expect(toolNames).toContain("add-subtask");
		expect(toolNames).toContain("update-subtask");
		expect(toolNames).toContain("complete-subtask");
		expect(toolNames).toContain("delete-subtask");
		expect(toolNames).toContain("list-subtasks");
		expect(toolNames).toContain("reorder-subtasks");
		expect(toolNames).toContain("list-tags");
		expect(toolNames).toContain("reorder-tags");
		expect(toolNames).toContain("create-tag");
		expect(toolNames).toContain("update-tag");
		expect(toolNames).toContain("delete-tag");
		expect(toolNames).toContain("add-tag-to-todo");
		expect(toolNames).toContain("remove-tag-from-todo");
		expect(toolNames).toHaveLength(20);

		const listTool = result.tools.find((t) => t.name === "list-todos");
		expect(listTool?.annotations?.readOnlyHint).toBe(true);

		const getTool = result.tools.find((t) => t.name === "get-todo");
		expect(getTool?.annotations?.readOnlyHint).toBe(true);

		const completeTool = result.tools.find((t) => t.name === "complete-todo");
		expect(completeTool?.annotations?.idempotentHint).toBe(true);

		const deleteTool = result.tools.find((t) => t.name === "delete-todo");
		expect(deleteTool?.annotations?.destructiveHint).toBe(true);

		const completeSubtaskTool = result.tools.find(
			(t) => t.name === "complete-subtask",
		);
		expect(completeSubtaskTool?.annotations?.idempotentHint).toBe(true);

		const deleteSubtaskTool = result.tools.find(
			(t) => t.name === "delete-subtask",
		);
		expect(deleteSubtaskTool?.annotations?.destructiveHint).toBe(true);

		const listTagsTool = result.tools.find((t) => t.name === "list-tags");
		expect(listTagsTool?.annotations?.readOnlyHint).toBe(true);

		const deleteTagTool = result.tools.find((t) => t.name === "delete-tag");
		expect(deleteTagTool?.annotations?.destructiveHint).toBe(true);
	});

	it("advertises indexing, collision, immutability, and subtask guidance", async () => {
		const instructions = client.getInstructions() ?? "";
		expect(instructions).toContain("Index every todo and subtask");
		expect(instructions).toContain("A1.");
		expect(instructions).toContain("Avoid collisions");
		expect(instructions).toContain("Never change existing indexes");
		expect(instructions).toContain("Prefer subtasks for small items");

		const { tools } = await client.listTools();
		const byName = new Map(tools.map((t) => [t.name, t]));
		expect(byName.get("add-todo")?.description).toContain("add-subtask");
		expect(byName.get("update-todo")?.description).toContain(
			"existing index prefix unchanged",
		);
		expect(byName.get("add-subtask")?.description).toContain("small steps");
		expect(byName.get("update-subtask")?.description).toContain(
			"existing index prefix unchanged",
		);
	});

	it("adds, lists and completes todos", async () => {
		// add-todo
		const addRes = await client.callTool({
			name: "add-todo",
			arguments: { title: "Write plan" },
		});
		expect(addRes.isError).toBeFalsy();
		const added = addRes.structuredContent as {
			id: number;
			title: string;
			done: boolean;
		};
		expect(added.title).toBe("Write plan");
		expect(added.done).toBe(false);

		const id = added.id;

		// complete-todo
		const compRes = await client.callTool({
			name: "complete-todo",
			arguments: { id },
		});
		expect(compRes.isError).toBeFalsy();
		const completed = compRes.structuredContent as { done: boolean };
		expect(completed.done).toBe(true);

		// list-todos include_done: false
		const listRes = await client.callTool({
			name: "list-todos",
			arguments: { include_done: false },
		});
		expect(listRes.isError).toBeFalsy();
		const listData = listRes.structuredContent as {
			todos: Array<{ id: number; title: string }>;
		};
		expect(listData.todos.some((t) => t.title === "Write plan")).toBe(false);
	});

	it("reports a missing todo as a tool error", async () => {
		const res = await client.callTool({
			name: "complete-todo",
			arguments: { id: 42 },
		});
		expect(res.isError).toBe(true);
		const textBlock = (res.content as Array<{ type: string; text: string }>)[0];
		expect(textBlock?.text).toBe("No todo with id 42.");
	});

	it("update-todo modifies title and notes or returns error for missing id", async () => {
		const todo = ctx.service.create("Old title", "Old notes");

		const res = await client.callTool({
			name: "update-todo",
			arguments: {
				id: todo.id,
				title: "New title",
				notes: "New notes",
			},
		});
		expect(res.isError).toBeFalsy();
		const updated = res.structuredContent as {
			title: string;
			notes: string;
		};
		expect(updated.title).toBe("New title");
		expect(updated.notes).toBe("New notes");

		// Missing id
		const missingRes = await client.callTool({
			name: "update-todo",
			arguments: { id: 999, title: "x" },
		});
		expect(missingRes.isError).toBe(true);
		const errText = (
			missingRes.content as Array<{ type: string; text: string }>
		)[0]?.text;
		expect(errText).toBe("No todo with id 999.");
	});

	it("delete-todo deletes permanently and returns text, or error for missing", async () => {
		const todo = ctx.service.create("To be deleted");

		const res = await client.callTool({
			name: "delete-todo",
			arguments: { id: todo.id },
		});
		expect(res.isError).toBeFalsy();
		const text = (res.content as Array<{ type: string; text: string }>)[0]
			?.text;
		expect(text).toBe('Deleted "To be deleted".');
		expect(ctx.service.find(todo.id)).toBeUndefined();

		// Missing
		const missingRes = await client.callTool({
			name: "delete-todo",
			arguments: { id: 999 },
		});
		expect(missingRes.isError).toBe(true);
		expect(
			(missingRes.content as Array<{ type: string; text: string }>)[0]?.text,
		).toBe("No todo with id 999.");
	});

	it("reorder-todos with explicit ids", async () => {
		const a = ctx.service.create("a");
		const b = ctx.service.create("b");
		const c = ctx.service.create("c");

		const res = await client.callTool({
			name: "reorder-todos",
			arguments: { ids: [c.id, a.id] },
		});
		expect(res.isError).toBeFalsy();
		const structured = res.structuredContent as { order: number[] };
		expect(structured.order).toEqual([c.id, a.id, b.id]);
	});

	it("/mcp/todos returns 401 without bearer token when token is configured", async () => {
		const authedApp = createApp(ctx, { tokens: ["super-secret"] });

		const unauthRes = await authedApp.request("/mcp/todos", {
			method: "POST",
		});
		expect(unauthRes.status).toBe(401);
		const json = (await unauthRes.json()) as { message: string };
		expect(json.message).toBe("Missing or invalid access token.");
	});

	it("manages subtasks through MCP tools", async () => {
		const todo = ctx.service.create("Main project");

		// add-subtask
		const addRes = await client.callTool({
			name: "add-subtask",
			arguments: {
				todo_id: todo.id,
				title: "Subtask 1",
				notes: "Markdown subtask notes",
			},
		});
		expect(addRes.isError).toBeFalsy();
		const added = addRes.structuredContent as {
			id: number;
			todo_id: number;
			title: string;
			notes: string | null;
			done: boolean;
		};
		expect(added.title).toBe("Subtask 1");
		expect(added.notes).toBe("Markdown subtask notes");
		expect(added.done).toBe(false);

		// list-subtasks
		const listRes = await client.callTool({
			name: "list-subtasks",
			arguments: { todo_id: todo.id },
		});
		expect(listRes.isError).toBeFalsy();
		const listContent = listRes.structuredContent as {
			subtasks: Array<{ id: number; title: string; notes: string | null }>;
		};
		expect(listContent.subtasks).toHaveLength(1);
		expect(listContent.subtasks[0]?.title).toBe("Subtask 1");
		expect(listContent.subtasks[0]?.notes).toBe("Markdown subtask notes");

		// complete-subtask
		const compRes = await client.callTool({
			name: "complete-subtask",
			arguments: { id: added.id, done: true },
		});
		expect(compRes.isError).toBeFalsy();
		const compContent = compRes.structuredContent as { done: boolean };
		expect(compContent.done).toBe(true);

		// update-subtask
		const updateRes = await client.callTool({
			name: "update-subtask",
			arguments: {
				id: added.id,
				title: "Renamed Subtask",
				notes: "Updated notes",
			},
		});
		expect(updateRes.isError).toBeFalsy();
		const updateContent = updateRes.structuredContent as {
			title: string;
			notes: string | null;
		};
		expect(updateContent.title).toBe("Renamed Subtask");
		expect(updateContent.notes).toBe("Updated notes");

		// delete-subtask
		const delRes = await client.callTool({
			name: "delete-subtask",
			arguments: { id: added.id },
		});
		expect(delRes.isError).toBeFalsy();
		expect(ctx.service.subtasksForTodo(todo.id)).toHaveLength(0);
	});

	it("manages tags through MCP tools", async () => {
		// create-tag
		const createTagRes = await client.callTool({
			name: "create-tag",
			arguments: {
				name: "work",
				color: "#7aa2f7",
			},
		});
		expect(createTagRes.isError).toBeFalsy();
		const tag = createTagRes.structuredContent as {
			id: number;
			name: string;
			color: string;
		};
		expect(tag.name).toBe("work");
		expect(tag.color).toBe("#7aa2f7");

		// update-tag
		const updateTagRes = await client.callTool({
			name: "update-tag",
			arguments: {
				id: tag.id,
				color: "#9ece6a",
			},
		});
		expect(updateTagRes.isError).toBeFalsy();
		const updatedTag = updateTagRes.structuredContent as {
			color: string;
		};
		expect(updatedTag.color).toBe("#9ece6a");

		// list-tags
		const listTagsRes = await client.callTool({
			name: "list-tags",
			arguments: {},
		});
		expect(listTagsRes.isError).toBeFalsy();
		const tagsList = (
			listTagsRes.structuredContent as {
				tags: Array<{ id: number; name: string }>;
			}
		).tags;
		expect(tagsList).toHaveLength(1);
		expect(tagsList[0]?.name).toBe("work");

		// archive tag via update-tag
		const archiveTagRes = await client.callTool({
			name: "update-tag",
			arguments: {
				id: tag.id,
				archived: true,
			},
		});
		expect(archiveTagRes.isError).toBeFalsy();
		expect(
			(archiveTagRes.structuredContent as { archived: boolean }).archived,
		).toBe(true);

		// list-tags excludes archived by default
		const listAfterArchive = await client.callTool({
			name: "list-tags",
			arguments: {},
		});
		expect(
			(listAfterArchive.structuredContent as { tags: Array<{ id: number }> })
				.tags,
		).toHaveLength(0);

		// list-tags with include_archived: true includes archived tag
		const listAllTags = await client.callTool({
			name: "list-tags",
			arguments: { include_archived: true },
		});
		expect(
			(listAllTags.structuredContent as { tags: Array<{ id: number }> }).tags,
		).toHaveLength(1);

		// unarchive tag
		await client.callTool({
			name: "update-tag",
			arguments: {
				id: tag.id,
				archived: false,
			},
		});

		// add-todo with tags
		const addTodoRes = await client.callTool({
			name: "add-todo",
			arguments: { title: "Tagged Task", tags: ["work", "urgent"] },
		});
		expect(addTodoRes.isError).toBeFalsy();
		const createdTodo = addTodoRes.structuredContent as {
			id: number;
			title: string;
			tags: Array<{ name: string }>;
		};
		expect(createdTodo.tags.map((t) => t.name)).toContain("work");
		expect(createdTodo.tags.map((t) => t.name)).toContain("urgent");

		// list-todos with tag filter
		const listFiltered = await client.callTool({
			name: "list-todos",
			arguments: { tag: "work" },
		});
		const filteredTodos = (
			listFiltered.structuredContent as {
				todos: Array<{ id: number; title: string }>;
			}
		).todos;
		expect(filteredTodos).toHaveLength(1);
		expect(filteredTodos[0]?.title).toBe("Tagged Task");

		// remove-tag-from-todo
		const urgentTag = ctx.service.findTagByName("urgent");
		expect(urgentTag).toBeDefined();
		const removeRes = await client.callTool({
			name: "remove-tag-from-todo",
			arguments: { todo_id: createdTodo.id, tag_id: urgentTag?.id },
		});
		expect(removeRes.isError).toBeFalsy();

		// delete-tag
		const delTagRes = await client.callTool({
			name: "delete-tag",
			arguments: { id: tag.id },
		});
		expect(delTagRes.isError).toBeFalsy();
		expect(ctx.service.allTags()).toHaveLength(1); // urgent remains
	});

	it("gets a single todo with subtasks and tags via get-todo", async () => {
		const todo = ctx.service.create("Detailed Todo", "Markdown description", [
			"work",
		]);
		ctx.service.createSubtask(todo.id, "Subtask A", "Subtask notes");

		const res = await client.callTool({
			name: "get-todo",
			arguments: { id: todo.id },
		});
		expect(res.isError).toBeFalsy();
		const result = res.structuredContent as {
			id: number;
			title: string;
			notes: string | null;
			done: boolean;
			subtasks: Array<{ title: string; notes: string | null }>;
			tags: Array<{ name: string }>;
		};
		expect(result.id).toBe(todo.id);
		expect(result.title).toBe("Detailed Todo");
		expect(result.notes).toBe("Markdown description");
		expect(result.done).toBe(false);
		expect(result.subtasks).toHaveLength(1);
		expect(result.subtasks[0]?.title).toBe("Subtask A");
		expect(result.subtasks[0]?.notes).toBe("Subtask notes");
		expect(result.tags).toHaveLength(1);
		expect(result.tags[0]?.name).toBe("work");

		// Non-existent id
		const missingRes = await client.callTool({
			name: "get-todo",
			arguments: { id: 9999 },
		});
		expect(missingRes.isError).toBe(true);
		expect(
			(missingRes.content as Array<{ type: string; text: string }>)[0]?.text,
		).toBe("No todo with id 9999.");
	});

	it("reorders subtasks via reorder-subtasks", async () => {
		const todo = ctx.service.create("Parent task");
		const s1 = ctx.service.createSubtask(todo.id, "First");
		const s2 = ctx.service.createSubtask(todo.id, "Second");
		const s3 = ctx.service.createSubtask(todo.id, "Third");

		const res = await client.callTool({
			name: "reorder-subtasks",
			arguments: {
				todo_id: todo.id,
				ids: [s3.id, s1.id],
			},
		});
		expect(res.isError).toBeFalsy();
		const result = res.structuredContent as {
			subtasks: Array<{ id: number; title: string }>;
		};
		expect(result.subtasks.map((s) => s.id)).toEqual([s3.id, s1.id, s2.id]);
	});

	it("reorders tags via reorder-tags", async () => {
		const t1 = ctx.service.createTag("alpha");
		const t2 = ctx.service.createTag("beta");
		const t3 = ctx.service.createTag("gamma");

		const res = await client.callTool({
			name: "reorder-tags",
			arguments: {
				ids: [t3.id, t1.id],
			},
		});
		expect(res.isError).toBeFalsy();
		const result = res.structuredContent as {
			tags: Array<{ id: number; name: string }>;
		};
		expect(result.tags.map((t) => t.id)).toEqual([t3.id, t1.id, t2.id]);
	});
});
