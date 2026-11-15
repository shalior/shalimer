import { beforeEach, describe, expect, it } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { type AppContext, createContext } from "../src/context.js";

describe("TodoService", () => {
	let ctx: AppContext;

	beforeEach(() => {
		ctx = createContext({ databasePath: ":memory:" });
	});

	it("assigns sequential positions on create starting at 1", () => {
		const first = ctx.service.create("First");
		const second = ctx.service.create("Second");
		const third = ctx.service.create("Third");

		expect(first.position).toBe(1);
		expect(second.position).toBe(2);
		expect(third.position).toBe(3);
	});

	it("sorts open todos before done ones, then by position, then by id", () => {
		const a = ctx.service.create("a"); // pos 1
		const b = ctx.service.create("b"); // pos 2
		const c = ctx.service.create("c"); // pos 3

		// Mark b as done
		ctx.service.update(b.id, { done: true });

		const list = ctx.service.all();
		expect(list.map((t) => t.id)).toEqual([a.id, c.id, b.id]);

		const openOnly = ctx.service.all(false);
		expect(openOnly.map((t) => t.id)).toEqual([a.id, c.id]);
	});

	it("sorts done todos by completed_at descending (most recently completed first)", () => {
		const a = ctx.service.create("Task A");
		const b = ctx.service.create("Task B");
		const c = ctx.service.create("Task C");

		ctx.service.update(a.id, { done: true });
		ctx.service.update(b.id, { done: true });
		ctx.service.update(c.id, { done: true });

		// Backdate completed_at directly in DB to verify sort ordering
		ctx.sqlite.run("UPDATE todos SET completed_at = ? WHERE id = ?", [
			"2026-11-10 10:00:00",
			a.id,
		]);
		ctx.sqlite.run("UPDATE todos SET completed_at = ? WHERE id = ?", [
			"2026-11-10 12:00:00",
			b.id,
		]);
		ctx.sqlite.run("UPDATE todos SET completed_at = ? WHERE id = ?", [
			"2026-11-10 11:00:00",
			c.id,
		]);

		const list = ctx.service.all();
		// B (12:00, most recent) -> C (11:00) -> A (10:00, oldest)
		expect(list.map((t) => t.id)).toEqual([b.id, c.id, a.id]);
	});

	it("does not reorder subtasks by completed_at", () => {
		const parent = ctx.service.create("Parent");
		const s1 = ctx.service.createSubtask(parent.id, "Sub 1");
		const s2 = ctx.service.createSubtask(parent.id, "Sub 2");

		// Complete subtask 2 first, then subtask 1
		ctx.service.updateSubtask(s2.id, { done: true });
		ctx.service.updateSubtask(s1.id, { done: true });

		const refreshed = ctx.service.findOrFail(parent.id);
		// Subtasks keep their position order (s1 then s2)
		expect(refreshed.subtasks.map((s) => s.id)).toEqual([s1.id, s2.id]);
	});

	it("handles completed_at: kept when already done, cleared on undone", () => {
		const todo = ctx.service.create("Task");
		expect(todo.done).toBe(false);
		expect(todo.completed_at).toBeNull();

		// Mark done
		const doneTodo = ctx.service.update(todo.id, { done: true });
		expect(doneTodo.done).toBe(true);
		expect(doneTodo.completed_at).not.toBeNull();
		const initialCompletedAt = doneTodo.completed_at;

		// Re-marking done preserves original completed_at
		const reDone = ctx.service.update(todo.id, {
			done: true,
			title: "Task renamed",
		});
		expect(reDone.completed_at).toBe(initialCompletedAt);

		// Undone clears completed_at
		const undone = ctx.service.update(todo.id, { done: false });
		expect(undone.done).toBe(false);
		expect(undone.completed_at).toBeNull();
	});

	it("applies partial order leaving unlisted todos in relative order", () => {
		const a = ctx.service.create("a"); // pos 1
		const b = ctx.service.create("b"); // pos 2
		const c = ctx.service.create("c"); // pos 3
		const d = ctx.service.create("d"); // pos 4

		ctx.service.applyOrder([c.id, a.id]);

		const refreshed = [
			ctx.service.findOrFail(c.id),
			ctx.service.findOrFail(a.id),
			ctx.service.findOrFail(b.id),
			ctx.service.findOrFail(d.id),
		];

		expect(refreshed[0]?.position).toBe(0);
		expect(refreshed[1]?.position).toBe(1);
		expect(refreshed[2]?.position).toBe(2);
		expect(refreshed[3]?.position).toBe(3);
	});

	it("applyOrder touches done todos and preserves position ordering in rest", () => {
		const a = ctx.service.create("a"); // pos 1
		const b = ctx.service.create("b"); // pos 2
		const c = ctx.service.create("c"); // pos 3

		// Mark b as done
		ctx.service.update(b.id, { done: true });

		// Reorder open items: c, then a
		ctx.service.applyOrder([c.id, a.id]);

		const cFresh = ctx.service.findOrFail(c.id);
		const aFresh = ctx.service.findOrFail(a.id);
		const bFresh = ctx.service.findOrFail(b.id);

		expect(cFresh.position).toBe(0);
		expect(aFresh.position).toBe(1);
		expect(bFresh.position).toBe(2);
	});

	it("deletes a todo and cascades to its subtasks", () => {
		const a = ctx.service.create("Delete me");
		ctx.service.createSubtask(a.id, "Child 1");
		ctx.service.createSubtask(a.id, "Child 2");
		expect(ctx.service.all()).toHaveLength(1);
		expect(ctx.service.subtasksForTodo(a.id)).toHaveLength(2);

		ctx.service.delete(a.id);
		expect(ctx.service.all()).toHaveLength(0);
		expect(ctx.service.find(a.id)).toBeUndefined();
		expect(() => ctx.service.subtasksForTodo(a.id)).toThrow();
	});

	it("handles subtask CRUD and sequential positions", () => {
		const parent = ctx.service.create("Parent Task");
		const s1 = ctx.service.createSubtask(
			parent.id,
			"Subtask 1",
			"Markdown notes for subtask 1",
		);
		const s2 = ctx.service.createSubtask(parent.id, "Subtask 2");

		expect(s1.position).toBe(1);
		expect(s1.notes).toBe("Markdown notes for subtask 1");
		expect(s2.position).toBe(2);
		expect(s2.notes).toBeNull();

		const list = ctx.service.subtasksForTodo(parent.id);
		expect(list).toHaveLength(2);
		expect(list[0]?.title).toBe("Subtask 1");
		expect(list[0]?.notes).toBe("Markdown notes for subtask 1");
		expect(list[1]?.title).toBe("Subtask 2");

		// find & update
		const updated = ctx.service.updateSubtask(s1.id, {
			done: true,
			title: "Subtask 1 done",
			notes: "Updated markdown notes",
		});
		expect(updated.done).toBe(true);
		expect(updated.title).toBe("Subtask 1 done");
		expect(updated.notes).toBe("Updated markdown notes");
		expect(updated.completed_at).not.toBeNull();

		// included in parent.all()
		const all = ctx.service.all();
		expect(all[0]?.subtasks).toHaveLength(2);
		expect(all[0]?.subtasks[0]?.title).toBe("Subtask 1 done");
		expect(all[0]?.subtasks[0]?.notes).toBe("Updated markdown notes");

		// delete
		ctx.service.deleteSubtask(s2.id);
		expect(ctx.service.subtasksForTodo(parent.id)).toHaveLength(1);
	});

	it("reorders subtasks within a parent todo", () => {
		const parent = ctx.service.create("Parent Task");
		const s1 = ctx.service.createSubtask(parent.id, "s1");
		const s2 = ctx.service.createSubtask(parent.id, "s2");
		const s3 = ctx.service.createSubtask(parent.id, "s3");

		ctx.service.applySubtaskOrder(parent.id, [s3.id, s1.id]);

		const refreshed = ctx.service.subtasksForTodo(parent.id);
		expect(refreshed[0]?.id).toBe(s3.id);
		expect(refreshed[0]?.position).toBe(0);
		expect(refreshed[1]?.id).toBe(s1.id);
		expect(refreshed[1]?.position).toBe(1);
		expect(refreshed[2]?.id).toBe(s2.id);
		expect(refreshed[2]?.position).toBe(2);
	});

	it("handles tag CRUD, ordering, and assignment to todos", () => {
		const tag1 = ctx.service.createTag("work", "#7aa2f7");
		const tag2 = ctx.service.createTag("urgent", "#f7768e");
		const tag3 = ctx.service.createTag("personal");

		expect(tag1.position).toBe(1);
		expect(tag2.position).toBe(2);
		expect(tag3.position).toBe(3);

		// Update tag
		const updatedTag1 = ctx.service.updateTag(tag1.id, {
			name: "work-updated",
		});
		expect(updatedTag1.name).toBe("work-updated");

		const allTags = ctx.service.allTags();
		expect(allTags).toHaveLength(3);

		// Reorder tags
		ctx.service.applyTagOrder([tag3.id, tag1.id]);
		const reordered = ctx.service.allTags();
		expect(reordered[0]?.id).toBe(tag3.id);
		expect(reordered[1]?.id).toBe(tag1.id);
		expect(reordered[2]?.id).toBe(tag2.id);

		// Create todo with tags
		const todo1 = ctx.service.create("Task with tag", null, [
			"work",
			"personal",
		]);
		expect(todo1.tags).toHaveLength(2);
		expect(todo1.tags.map((t) => t.name)).toContain("work");
		expect(todo1.tags.map((t) => t.name)).toContain("personal");

		// Filter todos by tag
		const workTodos = ctx.service.all(true, "work");
		expect(workTodos).toHaveLength(1);
		expect(workTodos[0]?.id).toBe(todo1.id);

		const urgentTodos = ctx.service.all(true, "urgent");
		expect(urgentTodos).toHaveLength(0);

		// Update todo tags
		const updatedTodo = ctx.service.update(todo1.id, { tags: ["urgent"] });
		expect(updatedTodo.tags).toHaveLength(1);
		expect(updatedTodo.tags[0]?.name).toBe("urgent");

		// Remove tag and verify cascade to todo_tags
		ctx.service.deleteTag(tag2.id);
		const refreshedTodo = ctx.service.findOrFail(todo1.id);
		expect(refreshedTodo.tags).toHaveLength(0);
	});

	it("allows archiving and un-archiving tags with default visibility hidden", () => {
		const tag1 = ctx.service.createTag("active-tag");
		const tag2 = ctx.service.createTag("soon-archived");

		expect(tag1.archived).toBe(false);
		expect(tag2.archived).toBe(false);

		// Both visible by default
		expect(ctx.service.allTags()).toHaveLength(2);

		// Archive tag2
		const archived = ctx.service.updateTag(tag2.id, { archived: true });
		expect(archived.archived).toBe(true);

		// By default, archived tag is NOT visible in allTags()
		const visibleTags = ctx.service.allTags();
		expect(visibleTags).toHaveLength(1);
		expect(visibleTags[0]?.id).toBe(tag1.id);

		// With includeArchived = true, all tags are returned
		const allTagsWithArchived = ctx.service.allTags(true);
		expect(allTagsWithArchived).toHaveLength(2);

		// Unarchive tag2
		const unarchived = ctx.service.updateTag(tag2.id, { archived: false });
		expect(unarchived.archived).toBe(false);

		// Visible again by default
		expect(ctx.service.allTags()).toHaveLength(2);
	});

	it("unarchives a tag named on a todo, but not one given by id", () => {
		const named = ctx.service.createTag("named");
		const byId = ctx.service.createTag("by-id");
		ctx.service.updateTag(named.id, { archived: true });
		ctx.service.updateTag(byId.id, { archived: true });

		const todo = ctx.service.create("Uses old tags", null, ["named"]);
		expect(todo.tags.map((t) => t.name)).toEqual(["named"]);
		expect(ctx.service.findTag(named.id)?.archived).toBe(false);

		ctx.service.addTagToTodo(todo.id, byId.id);
		expect(ctx.service.findTag(byId.id)?.archived).toBe(true);
	});

	it("notifies subscribers once per change", () => {
		let changes = 0;
		const unsubscribe = ctx.service.subscribe(() => changes++);
		const expectChange = (fn: () => unknown) => {
			const before = changes;
			fn();
			expect(changes).toBe(before + 1);
		};

		const todo = ctx.service.create("Task");
		expect(changes).toBe(1);
		expectChange(() => ctx.service.create("Tagged", undefined, ["work"]));
		expectChange(() => ctx.service.update(todo.id, { done: true }));
		expectChange(() => ctx.service.update(todo.id, { tags: ["home"] }));
		expectChange(() => ctx.service.applyOrder([todo.id]));
		const sub = ctx.service.createSubtask(todo.id, "Sub");
		expectChange(() => ctx.service.updateSubtask(sub.id, { done: true }));
		expectChange(() => ctx.service.deleteSubtask(sub.id));
		const tag = ctx.service.createTag("errands");
		expectChange(() => ctx.service.addTagToTodo(todo.id, tag.id));
		expectChange(() => ctx.service.removeTagFromTodo(todo.id, tag.id));
		expectChange(() => ctx.service.deleteTag(tag.id));
		expectChange(() => ctx.service.delete(todo.id));

		unsubscribe();
		const total = changes;
		ctx.service.create("Unobserved");
		expect(changes).toBe(total);
	});

	it("notifies subscribers of commits made by another process", async () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shalimer-"));
		const databasePath = path.join(dir, "todos.sqlite");
		const server = createContext({ databasePath, externalChangePollMs: 10 });
		const other = createContext({ databasePath });
		try {
			let changes = 0;
			server.service.subscribe(() => changes++);

			server.service.create("Own write");
			await Bun.sleep(50);
			expect(changes).toBe(1);

			other.service.create("External write");
			await Bun.sleep(50);
			expect(changes).toBe(2);
			expect(server.service.all()).toHaveLength(2);
		} finally {
			other.close();
			server.close();
			fs.rmSync(dir, { recursive: true, force: true });
		}
	});
});
