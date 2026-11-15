import type { Database } from "bun:sqlite";
import migration0000 from "../../drizzle/0000_tranquil_raza.sql" with {
	type: "text",
};
import migration0001 from "../../drizzle/0001_white_ricochet.sql" with {
	type: "text",
};
import migration0002 from "../../drizzle/0002_quiet_omega_flight.sql" with {
	type: "text",
};
import migration0003 from "../../drizzle/0003_closed_agent_zero.sql" with {
	type: "text",
};
import migration0004 from "../../drizzle/0004_pale_daredevil.sql" with {
	type: "text",
};

interface Migration {
	name: string;
	sql: string;
}

const MIGRATIONS: Migration[] = [
	{ name: "0000_tranquil_raza", sql: migration0000 },
	{ name: "0001_white_ricochet", sql: migration0001 },
	{ name: "0002_quiet_omega_flight", sql: migration0002 },
	{ name: "0003_closed_agent_zero", sql: migration0003 },
	{ name: "0004_pale_daredevil", sql: migration0004 },
];

export function runMigrations(sqlite: Database): string[] {
	sqlite.exec(`
		CREATE TABLE IF NOT EXISTS _migrations (
			name TEXT PRIMARY KEY,
			applied_at TEXT NOT NULL
		);
	`);

	const appliedRows = sqlite
		.query<{ name: string }, []>("SELECT name FROM _migrations")
		.all();
	const applied = new Set(appliedRows.map((r) => r.name));

	const now = new Date().toISOString();
	const appliedNow: string[] = [];

	sqlite.transaction(() => {
		for (const m of MIGRATIONS) {
			if (!applied.has(m.name)) {
				const statements = m.sql
					.split("--> statement-breakpoint")
					.map((s) => s.trim())
					.filter((s) => s.length > 0);

				for (const stmt of statements) {
					sqlite.exec(stmt);
				}

				sqlite
					.query("INSERT INTO _migrations (name, applied_at) VALUES (?, ?)")
					.run(m.name, now);
				appliedNow.push(m.name);
			}
		}
	})();

	return appliedNow;
}
