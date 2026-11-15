import {
	index,
	integer,
	primaryKey,
	sqliteTable,
	text,
} from "drizzle-orm/sqlite-core";

export const todos = sqliteTable(
	"todos",
	{
		id: integer("id").primaryKey({ autoIncrement: true }),
		title: text("title").notNull(),
		notes: text("notes"),
		done: integer("done", { mode: "boolean" }).notNull().default(false),
		position: integer("position").notNull().default(0),
		completed_at: text("completed_at"),
		created_at: text("created_at"),
		updated_at: text("updated_at"),
	},
	(table) => [index("todos_position_index").on(table.position)],
);

export type TodoRow = typeof todos.$inferSelect;
export type NewTodoRow = typeof todos.$inferInsert;

export const subtasks = sqliteTable(
	"subtasks",
	{
		id: integer("id").primaryKey({ autoIncrement: true }),
		todo_id: integer("todo_id")
			.notNull()
			.references(() => todos.id, { onDelete: "cascade" }),
		title: text("title").notNull(),
		notes: text("notes"),
		done: integer("done", { mode: "boolean" }).notNull().default(false),
		position: integer("position").notNull().default(0),
		completed_at: text("completed_at"),
		created_at: text("created_at"),
		updated_at: text("updated_at"),
	},
	(table) => [
		index("subtasks_todo_id_index").on(table.todo_id),
		index("subtasks_position_index").on(table.position),
	],
);

export type SubtaskRow = typeof subtasks.$inferSelect;
export type NewSubtaskRow = typeof subtasks.$inferInsert;

export const tags = sqliteTable(
	"tags",
	{
		id: integer("id").primaryKey({ autoIncrement: true }),
		name: text("name").notNull().unique(),
		color: text("color"),
		position: integer("position").notNull().default(0),
		archived: integer("archived", { mode: "boolean" }).notNull().default(false),
		created_at: text("created_at"),
		updated_at: text("updated_at"),
	},
	(table) => [
		index("tags_name_index").on(table.name),
		index("tags_position_index").on(table.position),
	],
);

export type TagRow = typeof tags.$inferSelect;
export type NewTagRow = typeof tags.$inferInsert;

export const todoTags = sqliteTable(
	"todo_tags",
	{
		todo_id: integer("todo_id")
			.notNull()
			.references(() => todos.id, { onDelete: "cascade" }),
		tag_id: integer("tag_id")
			.notNull()
			.references(() => tags.id, { onDelete: "cascade" }),
	},
	(table) => [
		primaryKey({ columns: [table.todo_id, table.tag_id] }),
		index("todo_tags_todo_id_index").on(table.todo_id),
		index("todo_tags_tag_id_index").on(table.tag_id),
	],
);

export type TodoTagRow = typeof todoTags.$inferSelect;
export type NewTodoTagRow = typeof todoTags.$inferInsert;
