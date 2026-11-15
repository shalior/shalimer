import { and, asc, eq, inArray, max, notInArray, sql } from "drizzle-orm";
import type { AppDatabase } from "../db/client.js";
import {
	type SubtaskRow,
	subtasks,
	type TagRow,
	type TodoRow,
	tags,
	todos,
	todoTags,
} from "../db/schema.js";
import { NotFoundError } from "./errors.js";
import { nowSql } from "./serialize.js";

export type TodoWithRelations = TodoRow & {
	subtasks: SubtaskRow[];
	tags: TagRow[];
};
export type TodoWithSubtasks = TodoWithRelations;

export class TodoService {
	private changeListeners = new Set<() => void>();
	private mutationDepth = 0;
	private stopWatching?: () => void;

	/**
	 * `watchExternalChanges` starts watching for writes made outside this
	 * service (e.g. by another process) and returns a function that stops it.
	 * It only runs while someone is subscribed.
	 */
	constructor(
		private db: AppDatabase,
		private watchExternalChanges?: (onChange: () => void) => () => void,
	) {}

	/** Calls `listener` after every change. Returns an unsubscribe function. */
	subscribe(listener: () => void): () => void {
		if (this.changeListeners.size === 0) {
			this.stopWatching = this.watchExternalChanges?.(() =>
				this.notifyChange(),
			);
		}
		this.changeListeners.add(listener);
		return () => {
			this.changeListeners.delete(listener);
			if (this.changeListeners.size === 0) {
				this.stopWatching?.();
				this.stopWatching = undefined;
			}
		};
	}

	private notifyChange(): void {
		for (const listener of this.changeListeners) listener();
	}

	/**
	 * Wraps every public write. Listeners hear about it once, when the outermost
	 * call ends, even if it failed partway (some writes may have landed).
	 */
	private mutate<T>(fn: () => T): T {
		this.mutationDepth++;
		try {
			return fn();
		} finally {
			if (--this.mutationDepth === 0) this.notifyChange();
		}
	}

	private getTagsMap(todoIds: number[]): Map<number, TagRow[]> {
		const map = new Map<number, TagRow[]>();
		if (todoIds.length === 0) return map;
		const rows = this.db
			.select({
				todoId: todoTags.todo_id,
				tag: tags,
			})
			.from(todoTags)
			.innerJoin(tags, eq(todoTags.tag_id, tags.id))
			.where(inArray(todoTags.todo_id, todoIds))
			.orderBy(asc(tags.position), asc(tags.id))
			.all();
		for (const r of rows) {
			const arr = map.get(r.todoId) ?? [];
			arr.push(r.tag);
			map.set(r.todoId, arr);
		}
		return map;
	}

	all(includeDone = true, tagIdOrName?: number | string): TodoWithRelations[] {
		let matchingTodoIds: number[] | undefined;
		if (tagIdOrName !== undefined) {
			let tag: TagRow | undefined;
			if (
				typeof tagIdOrName === "number" ||
				/^\d+$/.test(String(tagIdOrName))
			) {
				tag = this.findTag(Number(tagIdOrName));
			}
			if (!tag) {
				tag = this.findTagByName(String(tagIdOrName));
			}
			if (!tag) {
				return [];
			}
			const rows = this.db
				.select({ todoId: todoTags.todo_id })
				.from(todoTags)
				.where(eq(todoTags.tag_id, tag.id))
				.all();
			matchingTodoIds = rows.map((r) => r.todoId);
			if (matchingTodoIds.length === 0) {
				return [];
			}
		}

		const query = this.db.select().from(todos);
		const conditions = [];
		if (!includeDone) {
			conditions.push(eq(todos.done, false));
		}
		if (matchingTodoIds) {
			conditions.push(inArray(todos.id, matchingTodoIds));
		}
		if (conditions.length > 0) {
			query.where(and(...conditions));
		}

		const rows = query
			.orderBy(
				asc(todos.done),
				sql`CASE WHEN ${todos.done} = 1 THEN ${todos.completed_at} END DESC`,
				sql`CASE WHEN ${todos.done} = 1 THEN ${todos.id} END DESC`,
				asc(todos.position),
				asc(todos.id),
			)
			.all();

		const subtaskRows = this.db
			.select()
			.from(subtasks)
			.orderBy(asc(subtasks.position), asc(subtasks.id))
			.all();

		const subtaskMap = new Map<number, SubtaskRow[]>();
		for (const st of subtaskRows) {
			const arr = subtaskMap.get(st.todo_id) ?? [];
			arr.push(st);
			subtaskMap.set(st.todo_id, arr);
		}

		const tagsMap = this.getTagsMap(rows.map((r) => r.id));

		return rows.map((r) => ({
			...r,
			subtasks: subtaskMap.get(r.id) ?? [],
			tags: tagsMap.get(r.id) ?? [],
		}));
	}

	find(id: number): TodoWithRelations | undefined {
		const todo = this.db.select().from(todos).where(eq(todos.id, id)).get();
		if (!todo) return undefined;
		const todoSubtasks = this.db
			.select()
			.from(subtasks)
			.where(eq(subtasks.todo_id, id))
			.orderBy(asc(subtasks.position), asc(subtasks.id))
			.all();
		const todoTagsList = this.db
			.select({ tag: tags })
			.from(todoTags)
			.innerJoin(tags, eq(todoTags.tag_id, tags.id))
			.where(eq(todoTags.todo_id, id))
			.orderBy(asc(tags.position), asc(tags.id))
			.all()
			.map((r) => r.tag);

		return {
			...todo,
			subtasks: todoSubtasks,
			tags: todoTagsList,
		};
	}

	findOrFail(id: number): TodoWithRelations {
		const todo = this.find(id);
		if (!todo) {
			throw new NotFoundError(id);
		}
		return todo;
	}

	create(
		title: string,
		notes?: string | null,
		tagIdentifiers?: (number | string)[],
	): TodoWithRelations {
		return this.mutate(() => {
			const maxRow = this.db
				.select({ maxPos: max(todos.position) })
				.from(todos)
				.get();
			const position = (maxRow?.maxPos ?? 0) + 1;
			const now = nowSql();

			const inserted = this.db
				.insert(todos)
				.values({
					title,
					notes: notes ?? null,
					done: false,
					position,
					completed_at: null,
					created_at: now,
					updated_at: now,
				})
				.returning()
				.get();

			if (!inserted) {
				throw new Error("Failed to create todo");
			}

			if (tagIdentifiers && tagIdentifiers.length > 0) {
				this.setTodoTags(inserted.id, tagIdentifiers);
			}

			return this.findOrFail(inserted.id);
		});
	}

	update(
		id: number,
		attributes: {
			title?: string;
			notes?: string | null;
			done?: boolean;
			tags?: (number | string)[];
		},
	): TodoWithRelations {
		return this.mutate(() => {
			const todo = this.findOrFail(id);

			const patch: Partial<typeof todos.$inferInsert> = {};

			if (attributes.title !== undefined) {
				patch.title = attributes.title;
			}

			if (attributes.notes !== undefined) {
				patch.notes = attributes.notes;
			}

			if (attributes.done !== undefined) {
				patch.done = attributes.done;
				patch.completed_at = attributes.done
					? (todo.completed_at ?? nowSql())
					: null;
			}

			patch.updated_at = nowSql();

			const updated = this.db
				.update(todos)
				.set(patch)
				.where(eq(todos.id, todo.id))
				.returning()
				.get();

			if (!updated) {
				throw new NotFoundError(todo.id);
			}

			if (attributes.tags !== undefined) {
				this.setTodoTags(todo.id, attributes.tags);
			}

			return this.findOrFail(todo.id);
		});
	}

	delete(id: number): TodoWithRelations {
		return this.mutate(() => {
			const todo = this.findOrFail(id);

			this.db.transaction((tx) => {
				tx.delete(todoTags).where(eq(todoTags.todo_id, todo.id)).run();
				tx.delete(subtasks).where(eq(subtasks.todo_id, todo.id)).run();
				tx.delete(todos).where(eq(todos.id, todo.id)).run();
			});
			return todo;
		});
	}

	applyOrder(ids: number[]): void {
		this.mutate(() => {
			const rest = this.db
				.select({ id: todos.id })
				.from(todos)
				.where(ids.length > 0 ? notInArray(todos.id, ids) : undefined)
				.orderBy(asc(todos.position))
				.all()
				.map((r) => r.id);

			const fullOrder = [...ids, ...rest];
			this.db.transaction((tx) => {
				for (const [i, id] of fullOrder.entries()) {
					tx.update(todos).set({ position: i }).where(eq(todos.id, id)).run();
				}
			});
		});
	}

	// Subtask operations
	findSubtask(id: number): SubtaskRow | undefined {
		return this.db.select().from(subtasks).where(eq(subtasks.id, id)).get();
	}

	findSubtaskOrFail(id: number): SubtaskRow {
		const subtask = this.findSubtask(id);
		if (!subtask) {
			throw new NotFoundError(id, "subtask");
		}
		return subtask;
	}

	subtasksForTodo(todoId: number): SubtaskRow[] {
		this.findOrFail(todoId);
		return this.db
			.select()
			.from(subtasks)
			.where(eq(subtasks.todo_id, todoId))
			.orderBy(asc(subtasks.position), asc(subtasks.id))
			.all();
	}

	createSubtask(
		todoId: number,
		title: string,
		notes?: string | null,
	): SubtaskRow {
		return this.mutate(() => {
			this.findOrFail(todoId);

			const maxRow = this.db
				.select({ maxPos: max(subtasks.position) })
				.from(subtasks)
				.where(eq(subtasks.todo_id, todoId))
				.get();
			const position = (maxRow?.maxPos ?? 0) + 1;
			const now = nowSql();

			const inserted = this.db
				.insert(subtasks)
				.values({
					todo_id: todoId,
					title,
					notes: notes === undefined ? null : notes,
					done: false,
					position,
					completed_at: null,
					created_at: now,
					updated_at: now,
				})
				.returning()
				.get();

			if (!inserted) {
				throw new Error("Failed to create subtask");
			}
			return inserted;
		});
	}

	updateSubtask(
		id: number,
		attributes: {
			title?: string;
			notes?: string | null;
			done?: boolean;
		},
	): SubtaskRow {
		return this.mutate(() => {
			const subtask = this.findSubtaskOrFail(id);

			const patch: Partial<typeof subtasks.$inferInsert> = {};

			if (attributes.title !== undefined) {
				patch.title = attributes.title;
			}

			if (attributes.notes !== undefined) {
				patch.notes = attributes.notes;
			}

			if (attributes.done !== undefined) {
				patch.done = attributes.done;
				patch.completed_at = attributes.done
					? (subtask.completed_at ?? nowSql())
					: null;
			}

			patch.updated_at = nowSql();

			const updated = this.db
				.update(subtasks)
				.set(patch)
				.where(eq(subtasks.id, subtask.id))
				.returning()
				.get();

			if (!updated) {
				throw new NotFoundError(subtask.id, "subtask");
			}

			return updated;
		});
	}

	deleteSubtask(id: number): SubtaskRow {
		return this.mutate(() => {
			const subtask = this.findSubtaskOrFail(id);
			this.db.delete(subtasks).where(eq(subtasks.id, subtask.id)).run();
			return subtask;
		});
	}

	applySubtaskOrder(todoId: number, ids: number[]): void {
		this.mutate(() => {
			this.findOrFail(todoId);

			const rest = this.db
				.select({ id: subtasks.id })
				.from(subtasks)
				.where(eq(subtasks.todo_id, todoId))
				.orderBy(asc(subtasks.position))
				.all()
				.map((r) => r.id)
				.filter((id) => !ids.includes(id));

			const fullOrder = [...ids, ...rest];
			this.db.transaction((tx) => {
				for (const [i, id] of fullOrder.entries()) {
					tx.update(subtasks)
						.set({ position: i })
						.where(eq(subtasks.id, id))
						.run();
				}
			});
		});
	}

	// Tag operations
	allTags(includeArchived = false): TagRow[] {
		const query = this.db.select().from(tags);
		if (!includeArchived) {
			return query
				.where(eq(tags.archived, false))
				.orderBy(asc(tags.position), asc(tags.id))
				.all();
		}
		return query.orderBy(asc(tags.position), asc(tags.id)).all();
	}

	findTag(id: number): TagRow | undefined {
		return this.db.select().from(tags).where(eq(tags.id, id)).get();
	}

	findTagOrFail(id: number): TagRow {
		const tag = this.findTag(id);
		if (!tag) {
			throw new NotFoundError(id, "tag");
		}
		return tag;
	}

	findTagByName(name: string): TagRow | undefined {
		const trimmed = name.trim();
		return this.db.select().from(tags).where(eq(tags.name, trimmed)).get();
	}

	resolveTag(identifier: number | string): TagRow {
		if (typeof identifier === "number") {
			const tag = this.findTag(identifier);
			if (tag) return tag;
			throw new NotFoundError(identifier, "tag");
		}
		const str = String(identifier).trim();
		if (/^\d+$/.test(str)) {
			const tag = this.findTag(Number(str));
			if (tag) return tag;
		}
		// Naming an archived tag brings it back; attached while archived, it
		// would be hidden on the todo.
		const existing = this.findTagByName(str);
		if (existing?.archived) {
			return this.updateTag(existing.id, { archived: false });
		}
		if (existing) return existing;
		return this.createTag(str);
	}

	createTag(name: string, color?: string | null): TagRow {
		return this.mutate(() => {
			const trimmed = name.trim();
			if (!trimmed) {
				throw new Error("Tag name cannot be empty.");
			}
			const existing = this.findTagByName(trimmed);
			if (existing) {
				if (existing.archived) {
					throw new Error(`Tag "${trimmed}" already exists (archived).`);
				}
				throw new Error(`Tag "${trimmed}" already exists.`);
			}
			const maxRow = this.db
				.select({ maxPos: max(tags.position) })
				.from(tags)
				.get();
			const position = (maxRow?.maxPos ?? 0) + 1;
			const now = nowSql();

			const inserted = this.db
				.insert(tags)
				.values({
					name: trimmed,
					color: color?.trim() || null,
					position,
					created_at: now,
					updated_at: now,
				})
				.returning()
				.get();

			if (!inserted) {
				throw new Error("Failed to create tag");
			}
			return inserted;
		});
	}

	updateTag(
		id: number,
		attributes: {
			name?: string;
			color?: string | null;
			archived?: boolean;
		},
	): TagRow {
		return this.mutate(() => {
			const tag = this.findTagOrFail(id);
			const patch: Partial<typeof tags.$inferInsert> = {};

			if (attributes.name !== undefined) {
				const trimmed = attributes.name.trim();
				if (!trimmed) {
					throw new Error("Tag name cannot be empty.");
				}
				const existing = this.findTagByName(trimmed);
				if (existing && existing.id !== tag.id) {
					throw new Error(`Tag "${trimmed}" already exists.`);
				}
				patch.name = trimmed;
			}

			if (attributes.color !== undefined) {
				patch.color = attributes.color?.trim() || null;
			}

			if (attributes.archived !== undefined) {
				patch.archived = attributes.archived;
			}

			patch.updated_at = nowSql();

			const updated = this.db
				.update(tags)
				.set(patch)
				.where(eq(tags.id, tag.id))
				.returning()
				.get();

			if (!updated) {
				throw new NotFoundError(tag.id, "tag");
			}
			return updated;
		});
	}

	deleteTag(id: number): TagRow {
		return this.mutate(() => {
			const tag = this.findTagOrFail(id);
			this.db.transaction((tx) => {
				tx.delete(todoTags).where(eq(todoTags.tag_id, tag.id)).run();
				tx.delete(tags).where(eq(tags.id, tag.id)).run();
			});
			return tag;
		});
	}

	applyTagOrder(ids: number[]): void {
		this.mutate(() => {
			const rest = this.db
				.select({ id: tags.id })
				.from(tags)
				.where(ids.length > 0 ? notInArray(tags.id, ids) : undefined)
				.orderBy(asc(tags.position))
				.all()
				.map((r) => r.id);

			const fullOrder = [...ids, ...rest];
			this.db.transaction((tx) => {
				for (const [i, id] of fullOrder.entries()) {
					tx.update(tags).set({ position: i }).where(eq(tags.id, id)).run();
				}
			});
		});
	}

	addTagToTodo(todoId: number, tagIdOrName: number | string): TagRow {
		return this.mutate(() => {
			this.findOrFail(todoId);
			const tag = this.resolveTag(tagIdOrName);
			const existing = this.db
				.select()
				.from(todoTags)
				.where(and(eq(todoTags.todo_id, todoId), eq(todoTags.tag_id, tag.id)))
				.get();
			if (!existing) {
				this.db
					.insert(todoTags)
					.values({ todo_id: todoId, tag_id: tag.id })
					.run();
			}
			return tag;
		});
	}

	removeTagFromTodo(todoId: number, tagId: number): void {
		this.mutate(() => {
			this.findOrFail(todoId);
			this.db
				.delete(todoTags)
				.where(and(eq(todoTags.todo_id, todoId), eq(todoTags.tag_id, tagId)))
				.run();
		});
	}

	setTodoTags(todoId: number, tagIdsOrNames: (number | string)[]): TagRow[] {
		return this.mutate(() => {
			this.findOrFail(todoId);
			const resolvedTags = tagIdsOrNames.map((ident) => this.resolveTag(ident));
			const uniqueTags = Array.from(
				new Map(resolvedTags.map((t) => [t.id, t])).values(),
			);

			this.db.transaction((tx) => {
				tx.delete(todoTags).where(eq(todoTags.todo_id, todoId)).run();
				for (const tag of uniqueTags) {
					tx.insert(todoTags).values({ todo_id: todoId, tag_id: tag.id }).run();
				}
			});

			return uniqueTags;
		});
	}
}
