import type { Database } from "bun:sqlite";
import type { AppDatabase } from "./db/client.js";
import { openDatabase } from "./db/client.js";
import { runMigrations } from "./db/migrate.js";
import { TodoService } from "./todos/service.js";

export interface AppContext {
	service: TodoService;
	db: AppDatabase;
	sqlite: Database;
	appliedMigrations: string[];
	close: () => void;
}

export interface ContextOptions {
	databasePath: string;
	/** How often to check for commits made by other processes. */
	externalChangePollMs?: number;
}

export function createContext(options: ContextOptions): AppContext {
	const { db, sqlite, close } = openDatabase(options.databasePath);
	const appliedMigrations = runMigrations(sqlite);

	// The service reports its own writes. Writes from another process on the
	// same file (e.g. `shalimer-backend mcp` over stdio) only show in SQLite.
	let stopWatching = () => {};
	const service = new TodoService(
		db,
		options.databasePath === ":memory:"
			? undefined
			: (onChange) => {
					stopWatching = watchExternalCommits(
						sqlite,
						onChange,
						options.externalChangePollMs ?? 1000,
					);
					return stopWatching;
				},
	);

	return {
		service,
		db,
		sqlite,
		appliedMigrations,
		close: () => {
			stopWatching();
			close();
		},
	};
}

/**
 * Calls `onChange` when another connection commits to the database.
 * `PRAGMA data_version` only changes for other connections' commits, so this
 * never fires for this process's own writes.
 */
function watchExternalCommits(
	sqlite: Database,
	onChange: () => void,
	intervalMs: number,
): () => void {
	const query = sqlite.query<{ data_version: number }, []>(
		"PRAGMA data_version",
	);
	let last = query.get()?.data_version;
	const timer = setInterval(() => {
		const current = query.get()?.data_version;
		if (current !== last) {
			last = current;
			onChange();
		}
	}, intervalMs);
	timer.unref();
	return () => clearInterval(timer);
}
