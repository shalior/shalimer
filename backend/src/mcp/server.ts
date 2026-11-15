import type { CallToolResult } from "@modelcontextprotocol/server";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import pkg from "../../package.json" with { type: "json" };
import type { SubtaskRow, TagRow, TodoRow } from "../db/schema.js";
import {
	notesSchema,
	orderIdsSchema,
	tagColorSchema,
	tagNameSchema,
	titleSchema,
} from "../todos/schemas.js";
import type { TodoService } from "../todos/service.js";

const tagOutputSchema = z.object({
	id: z.number(),
	name: z.string(),
	color: z.string().nullable(),
	position: z.number(),
	archived: z.boolean(),
});

const subtaskOutputSchema = z.object({
	id: z.number(),
	todo_id: z.number(),
	title: z.string(),
	notes: z.string().nullable(),
	done: z.boolean(),
});

const todoOutputSchema = z.object({
	id: z.number(),
	title: z.string(),
	notes: z.string().nullable(),
	done: z.boolean(),
	subtasks: z.array(subtaskOutputSchema).optional(),
	tags: z.array(tagOutputSchema).optional(),
});

function toMcpTag(tag: TagRow): z.infer<typeof tagOutputSchema> {
	return {
		id: tag.id,
		name: tag.name,
		color: tag.color,
		position: tag.position,
		archived: Boolean(tag.archived),
	};
}

function toMcpSubtask(
	subtask: SubtaskRow,
): z.infer<typeof subtaskOutputSchema> {
	return {
		id: subtask.id,
		todo_id: subtask.todo_id,
		title: subtask.title,
		notes: subtask.notes ?? null,
		done: Boolean(subtask.done),
	};
}

function toMcpTodo(
	todo: TodoRow & { subtasks?: SubtaskRow[]; tags?: TagRow[] },
): z.infer<typeof todoOutputSchema> {
	return {
		id: todo.id,
		title: todo.title,
		notes: todo.notes,
		done: Boolean(todo.done),
		subtasks: (todo.subtasks ?? []).map(toMcpSubtask),
		tags: (todo.tags ?? []).map(toMcpTag),
	};
}

function text(text: string) {
	return [{ type: "text" as const, text }];
}

function ok<T extends Record<string, unknown>>(structuredContent: T) {
	return {
		structuredContent,
		content: text(JSON.stringify(structuredContent)),
	};
}

// Service errors (NotFoundError) carry user-facing messages; report them as tool errors instead of protocol errors.
function handle<A>(
	fn: (args: A) => CallToolResult,
): (args: A) => CallToolResult {
	return (args) => {
		try {
			return fn(args);
		} catch (err) {
			const msg = err instanceof Error ? err.message : String(err);
			return { isError: true, content: text(msg) };
		}
	};
}

const instructions = `Reads and edits the user's personal todo list, subtasks, and tags. Call list-todos first to get ids. Todos are shown to the user in list order, open items first.

Index every todo and subtask you add so the user can refer to it: start a todo title with a number (e.g. "3. Fix login") or, when grouped, a group letter plus a number (e.g. "A1. …", "A2. …", "B1. …"). Start a subtask title with its parent's index plus a number (e.g. "3.1 Write tests", "A1.2 Update config").
1. Avoid collisions. Before adding, check existing items in the same scope (todos in the same tag or untagged list, or subtasks of the same parent), done ones included, and continue after the highest index in use. Never reuse an index, and never reuse a group letter for a different group.
2. Never change existing indexes. Do not renumber, re-letter, or remove the index of an existing item, even after deletes or reorders; gaps are fine. Leave items that have no index as they are.

Prefer subtasks for small items: when steps or smaller items belong to a larger item, add them as subtasks of one todo instead of creating separate top-level todos.`;

export function createMcpServer(service: TodoService): McpServer {
	const server = new McpServer(
		{
			name: "Shalimer",
			version: pkg.version,
		},
		{ instructions },
	);

	server.registerTool(
		"list-todos",
		{
			description:
				"Lists todos in the order the user sees them, open items first. Optional tag filter.",
			inputSchema: z.object({
				include_done: z
					.boolean()
					.describe("Include completed todos.")
					.optional()
					.default(true),
				tag: z
					.string()
					.describe("Optional tag name or ID to filter todos by.")
					.optional(),
			}),
			outputSchema: z.object({ todos: z.array(todoOutputSchema) }),
			annotations: {
				readOnlyHint: true,
			},
		},
		handle(({ include_done, tag }) =>
			ok({ todos: service.all(include_done ?? true, tag).map(toMcpTodo) }),
		),
	);

	server.registerTool(
		"get-todo",
		{
			description: "Gets a single todo with its subtasks and tags by id.",
			inputSchema: z.object({
				id: z.number().int().describe("Todo id."),
			}),
			outputSchema: todoOutputSchema,
			annotations: {
				readOnlyHint: true,
			},
		},
		handle(({ id }) => ok(toMcpTodo(service.findOrFail(id)))),
	);

	server.registerTool(
		"add-todo",
		{
			description:
				'Adds a todo at the end of the list, with optional tags. Start the title with the next free index in its scope, e.g. "4. " or "B2. "; check list-todos first so it does not collide with an existing index. Add small steps of a larger item with add-subtask instead.',
			inputSchema: z.object({
				title: titleSchema.describe(
					'Short todo text, starting with its index, e.g. "4. Ship release".',
				),
				notes: notesSchema
					.optional()
					.describe("Optional longer notes or markdown description."),
				tags: z
					.array(z.string())
					.optional()
					.describe(
						"Optional tag names to attach. Naming an archived tag unarchives it.",
					),
			}),
			outputSchema: todoOutputSchema,
		},
		handle(({ title, notes, tags }) =>
			ok(toMcpTodo(service.create(title, notes, tags))),
		),
	);

	server.registerTool(
		"update-todo",
		{
			description:
				"Changes the title, notes, or tags of a todo. Keep the title's existing index prefix unchanged.",
			inputSchema: z.object({
				id: z.number().int(),
				title: titleSchema.optional(),
				notes: notesSchema
					.optional()
					.describe("Optional longer notes or markdown description."),
				tags: z
					.array(z.string())
					.optional()
					.describe(
						"Optional tag names to set on this todo. Naming an archived tag unarchives it.",
					),
			}),
			outputSchema: todoOutputSchema,
		},
		handle(({ id, title, notes, tags }) =>
			ok(toMcpTodo(service.update(id, { title, notes, tags }))),
		),
	);

	server.registerTool(
		"complete-todo",
		{
			description: "Marks a todo done, or not done again with done=false.",
			inputSchema: z.object({
				id: z.number().int(),
				done: z.boolean().optional().default(true),
			}),
			outputSchema: todoOutputSchema,
			annotations: {
				idempotentHint: true,
			},
		},
		handle(({ id, done }) =>
			ok(toMcpTodo(service.update(id, { done: done ?? true }))),
		),
	);

	server.registerTool(
		"delete-todo",
		{
			description: "Deletes a todo permanently.",
			inputSchema: z.object({
				id: z.number().int(),
			}),
			annotations: {
				destructiveHint: true,
			},
		},
		handle(({ id }) => {
			const deleted = service.delete(id);
			return { content: text(`Deleted "${deleted.title}".`) };
		}),
	);

	server.registerTool(
		"reorder-todos",
		{
			description:
				"Reorders todos. Unlisted todos keep their order after the listed ones.",
			inputSchema: z.object({
				ids: orderIdsSchema.describe("Todo ids, highest priority first."),
			}),
			outputSchema: z.object({
				order: z.array(z.number()),
			}),
		},
		handle(({ ids }) => {
			service.applyOrder(ids);
			return ok({ order: service.all(false).map((t) => t.id) });
		}),
	);

	// Subtask tools
	server.registerTool(
		"add-subtask",
		{
			description:
				'Adds a subtask to an existing todo. Use subtasks for the small steps of a larger item. Start the title with the parent\'s index plus the next free number, e.g. "4.2 " or "A1.3 "; check existing subtasks first so it does not collide.',
			inputSchema: z.object({
				todo_id: z.number().int().describe("Parent todo id."),
				title: titleSchema.describe(
					'Subtask title, starting with its index, e.g. "4.2 Write tests".',
				),
				notes: notesSchema
					.optional()
					.describe("Optional markdown notes or description."),
			}),
			outputSchema: subtaskOutputSchema,
		},
		handle(({ todo_id, title, notes }) =>
			ok(toMcpSubtask(service.createSubtask(todo_id, title, notes))),
		),
	);

	server.registerTool(
		"update-subtask",
		{
			description:
				"Changes the title, notes/description, or completion status of a subtask. Keep the title's existing index prefix unchanged.",
			inputSchema: z.object({
				id: z.number().int().describe("Subtask id."),
				title: titleSchema.optional(),
				notes: notesSchema.optional(),
				done: z.boolean().optional(),
			}),
			outputSchema: subtaskOutputSchema,
		},
		handle(({ id, title, notes, done }) =>
			ok(toMcpSubtask(service.updateSubtask(id, { title, notes, done }))),
		),
	);

	server.registerTool(
		"complete-subtask",
		{
			description: "Marks a subtask done, or not done again with done=false.",
			inputSchema: z.object({
				id: z.number().int().describe("Subtask id."),
				done: z.boolean().optional().default(true),
			}),
			outputSchema: subtaskOutputSchema,
			annotations: {
				idempotentHint: true,
			},
		},
		handle(({ id, done }) =>
			ok(toMcpSubtask(service.updateSubtask(id, { done: done ?? true }))),
		),
	);

	server.registerTool(
		"delete-subtask",
		{
			description: "Deletes a subtask permanently.",
			inputSchema: z.object({
				id: z.number().int().describe("Subtask id."),
			}),
			annotations: {
				destructiveHint: true,
			},
		},
		handle(({ id }) => {
			const deleted = service.deleteSubtask(id);
			return { content: text(`Deleted subtask "${deleted.title}".`) };
		}),
	);

	server.registerTool(
		"list-subtasks",
		{
			description: "Lists all subtasks for a specific parent todo.",
			inputSchema: z.object({
				todo_id: z.number().int().describe("Parent todo id."),
			}),
			outputSchema: z.object({
				subtasks: z.array(subtaskOutputSchema),
			}),
			annotations: {
				readOnlyHint: true,
			},
		},
		handle(({ todo_id }) =>
			ok({ subtasks: service.subtasksForTodo(todo_id).map(toMcpSubtask) }),
		),
	);

	server.registerTool(
		"reorder-subtasks",
		{
			description:
				"Reorders subtasks within a parent todo. Unlisted subtasks keep their relative order.",
			inputSchema: z.object({
				todo_id: z.number().int().describe("Parent todo id."),
				ids: orderIdsSchema.describe("Subtask ids in desired order."),
			}),
			outputSchema: z.object({
				subtasks: z.array(subtaskOutputSchema),
			}),
		},
		handle(({ todo_id, ids }) => {
			service.applySubtaskOrder(todo_id, ids);
			return ok({
				subtasks: service.subtasksForTodo(todo_id).map(toMcpSubtask),
			});
		}),
	);

	// Tag tools
	server.registerTool(
		"list-tags",
		{
			description:
				"Lists tags ordered by user position. Excludes archived tags by default unless include_archived is true.",
			inputSchema: z.object({
				include_archived: z
					.boolean()
					.optional()
					.describe("Include archived tags. Defaults to false."),
			}),
			outputSchema: z.object({
				tags: z.array(tagOutputSchema),
			}),
			annotations: {
				readOnlyHint: true,
			},
		},
		handle(({ include_archived }) =>
			ok({ tags: service.allTags(include_archived ?? false).map(toMcpTag) }),
		),
	);

	server.registerTool(
		"reorder-tags",
		{
			description:
				"Reorders tags. Unlisted tags keep their order after the listed ones.",
			inputSchema: z.object({
				ids: orderIdsSchema.describe("Tag ids in desired order."),
			}),
			outputSchema: z.object({
				tags: z.array(tagOutputSchema),
			}),
		},
		handle(({ ids }) => {
			service.applyTagOrder(ids);
			return ok({ tags: service.allTags().map(toMcpTag) });
		}),
	);

	server.registerTool(
		"create-tag",
		{
			description: "Creates a new tag with optional color.",
			inputSchema: z.object({
				name: tagNameSchema.describe("Tag name."),
				color: tagColorSchema
					.optional()
					.describe("Optional hex color or name."),
			}),
			outputSchema: tagOutputSchema,
		},
		handle(({ name, color }) => ok(toMcpTag(service.createTag(name, color)))),
	);

	server.registerTool(
		"update-tag",
		{
			description: "Updates an existing tag's name, color, or archived status.",
			inputSchema: z.object({
				id: z.number().int().describe("Tag id."),
				name: tagNameSchema.optional().describe("New tag name."),
				color: tagColorSchema.optional().describe("New hex color or name."),
				archived: z
					.boolean()
					.optional()
					.describe("Whether the tag is archived."),
			}),
			outputSchema: tagOutputSchema,
		},
		handle(({ id, ...data }) => ok(toMcpTag(service.updateTag(id, data)))),
	);

	server.registerTool(
		"delete-tag",
		{
			description: "Deletes a tag permanently and untags associated todos.",
			inputSchema: z.object({
				id: z.number().int().describe("Tag id."),
			}),
			annotations: {
				destructiveHint: true,
			},
		},
		handle(({ id }) => {
			const deleted = service.deleteTag(id);
			return { content: text(`Deleted tag "${deleted.name}".`) };
		}),
	);

	server.registerTool(
		"add-tag-to-todo",
		{
			description: "Attaches a tag to a todo.",
			inputSchema: z.object({
				todo_id: z.number().int().describe("Todo id."),
				tag: z
					.string()
					.describe("Tag name or ID. Naming an archived tag unarchives it."),
			}),
			outputSchema: tagOutputSchema,
		},
		handle(({ todo_id, tag }) =>
			ok(toMcpTag(service.addTagToTodo(todo_id, tag))),
		),
	);

	server.registerTool(
		"remove-tag-from-todo",
		{
			description: "Removes a tag from a todo.",
			inputSchema: z.object({
				todo_id: z.number().int().describe("Todo id."),
				tag_id: z.number().int().describe("Tag id."),
			}),
			annotations: {
				destructiveHint: true,
			},
		},
		handle(({ todo_id, tag_id }) => {
			service.removeTagFromTodo(todo_id, tag_id);
			return { content: text(`Removed tag from todo ${todo_id}.`) };
		}),
	);

	return server;
}
