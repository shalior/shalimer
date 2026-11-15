import { Database } from "bun:sqlite";
import { type BunSQLiteDatabase, drizzle } from "drizzle-orm/bun-sqlite";
import * as schema from "./schema.js";

export type AppDatabase = BunSQLiteDatabase<typeof schema>;

export interface DatabaseConnection {
	db: AppDatabase;
	sqlite: Database;
	close: () => void;
}

export function openDatabase(databasePath: string): DatabaseConnection {
	const sqlite = new Database(databasePath);

	sqlite.exec("PRAGMA journal_mode = WAL;");
	sqlite.exec("PRAGMA busy_timeout = 5000;");
	sqlite.exec("PRAGMA foreign_keys = ON;");

	const db = drizzle(sqlite, { schema });

	return {
		db,
		sqlite,
		close: () => {
			sqlite.close();
		},
	};
}
