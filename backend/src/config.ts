import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export interface Config {
	database: string;
	/** Accepted bearer tokens. Empty means no authentication. */
	tokens: string[];
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
	const home = env.HOME || os.tmpdir();
	const dataDir = path.join(
		env.XDG_DATA_HOME || path.join(home, ".local", "share"),
		"shalimer",
	);

	return {
		database: env.DB_DATABASE || path.join(dataDir, "todos.sqlite"),
		tokens: parseTokens(env.APP_TOKENS),
	};
}

/** Splits a comma- or whitespace-separated token list, dropping duplicates. */
export function parseTokens(value = ""): string[] {
	return [...new Set(value.split(/[\s,]+/).filter(Boolean))];
}

export function ensureStorage(config: Config): void {
	if (config.database === ":memory:") return;
	fs.mkdirSync(path.dirname(config.database), { recursive: true });
	if (!fs.existsSync(config.database)) {
		fs.closeSync(fs.openSync(config.database, "a"));
	}
}
