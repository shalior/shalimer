import type { SubtaskRow, TagRow, TodoRow } from "../db/schema.js";

export interface TagJson {
	id: number;
	name: string;
	color: string | null;
	position: number;
	archived: boolean;
	created_at: string | null;
	updated_at: string | null;
}

export interface SubtaskJson {
	id: number;
	todo_id: number;
	title: string;
	notes: string | null;
	done: boolean;
	position: number;
	completed_at: string | null;
	created_at: string | null;
	updated_at: string | null;
}

export interface TodoJson {
	id: number;
	title: string;
	notes: string | null;
	done: boolean;
	position: number;
	completed_at: string | null;
	created_at: string | null;
	updated_at: string | null;
	subtasks: SubtaskJson[];
	tags: TagJson[];
}

export function formatIsoDate(
	dateStr: string | null | undefined,
): string | null {
	if (!dateStr) return null;
	let d: Date;
	if (dateStr.includes("T")) {
		d = new Date(dateStr);
	} else {
		d = new Date(`${dateStr.replace(" ", "T")}Z`);
	}
	if (Number.isNaN(d.getTime())) return null;
	const iso = d.toISOString();
	return iso.replace(/\.\d{3}Z$/, ".000000Z");
}

export function nowSql(): string {
	const d = new Date();
	const pad = (n: number) => String(n).padStart(2, "0");
	return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}

export function serializeSubtask(row: SubtaskRow): SubtaskJson {
	return {
		id: row.id,
		todo_id: row.todo_id,
		title: row.title,
		notes: row.notes ?? null,
		done: Boolean(row.done),
		position: row.position,
		completed_at: formatIsoDate(row.completed_at),
		created_at: formatIsoDate(row.created_at),
		updated_at: formatIsoDate(row.updated_at),
	};
}

export function serializeTag(row: TagRow): TagJson {
	return {
		id: row.id,
		name: row.name,
		color: row.color ?? null,
		position: row.position,
		archived: Boolean(row.archived),
		created_at: formatIsoDate(row.created_at),
		updated_at: formatIsoDate(row.updated_at),
	};
}

export function serializeTodo(
	row: TodoRow & { subtasks?: SubtaskRow[]; tags?: TagRow[] },
): TodoJson {
	return {
		id: row.id,
		title: row.title,
		notes: row.notes ?? null,
		done: Boolean(row.done),
		position: row.position,
		completed_at: formatIsoDate(row.completed_at),
		created_at: formatIsoDate(row.created_at),
		updated_at: formatIsoDate(row.updated_at),
		subtasks: (row.subtasks ?? []).map(serializeSubtask),
		tags: (row.tags ?? []).map(serializeTag),
	};
}
