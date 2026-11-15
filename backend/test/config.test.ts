import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadConfig, parseTokens } from "../src/config.js";

describe("config", () => {
	it("uses defaults when no env is set", () => {
		const tempHome = fs.mkdtempSync(path.join(os.tmpdir(), "todo-cfg-test-"));
		try {
			const config = loadConfig({
				HOME: tempHome,
				XDG_DATA_HOME: "",
			});

			expect(config.database).toBe(
				path.join(tempHome, ".local", "share", "shalimer", "todos.sqlite"),
			);
			expect(config.tokens).toEqual([]);
		} finally {
			fs.rmSync(tempHome, { recursive: true, force: true });
		}
	});

	it("respects XDG_DATA_HOME", () => {
		const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "todo-xdg-test-"));
		try {
			const datDir = path.join(tempDir, "custom-data");

			const config = loadConfig({
				XDG_DATA_HOME: datDir,
			});

			expect(config.database).toBe(
				path.join(datDir, "shalimer", "todos.sqlite"),
			);
		} finally {
			fs.rmSync(tempDir, { recursive: true, force: true });
		}
	});

	it("reads the database path and tokens from the environment", () => {
		const config = loadConfig({
			DB_DATABASE: "/custom/path/db.sqlite",
			APP_TOKENS: "token-a,token-b",
		});

		expect(config.database).toBe("/custom/path/db.sqlite");
		expect(config.tokens).toEqual(["token-a", "token-b"]);
	});

	it("parses comma- and whitespace-separated tokens without duplicates", () => {
		expect(parseTokens(" a, b\nc  a,, ")).toEqual(["a", "b", "c"]);
		expect(parseTokens("")).toEqual([]);
		expect(parseTokens(undefined)).toEqual([]);
	});
});
