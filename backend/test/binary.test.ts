import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

const binaryPath = path.resolve(import.meta.dir, "../dist/shalimer-backend");
const binaryExists = fs.existsSync(binaryPath);

async function getFreePort(): Promise<number> {
	return new Promise((resolve, reject) => {
		const srv = net.createServer();
		srv.unref();
		srv.on("error", reject);
		srv.listen(0, "127.0.0.1", () => {
			const addr = srv.address();
			if (addr && typeof addr === "object") {
				srv.close(() => resolve(addr.port));
			} else {
				srv.close(() => reject(new Error("Unable to get port")));
			}
		});
	});
}

describe.skipIf(!binaryExists)("shalimer-backend binary", () => {
	it("--version prints package version", async () => {
		const proc = Bun.spawn([binaryPath, "--version"], {
			stdout: "pipe",
			stderr: "pipe",
		});
		const stdout = await new Response(proc.stdout).text();
		await proc.exited;

		expect(stdout.trim()).toBe("0.9.0");
	});

	it("serve subcommands responds to /up, POST and GET /api/todos", async () => {
		const tempDir = fs.mkdtempSync(
			path.join(os.tmpdir(), "todo-bin-serve-test-"),
		);
		const port = await getFreePort();

		const proc = Bun.spawn(
			[binaryPath, "serve", "--host", "127.0.0.1", "--port", String(port)],
			{
				env: {
					...process.env,
					XDG_DATA_HOME: path.join(tempDir, "data"),
					XDG_CONFIG_HOME: path.join(tempDir, "config"),
					XDG_STATE_HOME: path.join(tempDir, "state"),
					APP_TOKENS: "bin-test-token",
				},
				stdout: "ignore",
				stderr: "inherit",
			},
		);

		try {
			// Poll /up
			let up = false;
			for (let i = 0; i < 50; i++) {
				try {
					const res = await fetch(`http://127.0.0.1:${port}/up`);
					if (res.ok) {
						up = true;
						break;
					}
				} catch {
					// Wait a bit
				}
				await Bun.sleep(100);
			}
			expect(up).toBe(true);

			// POST /api/todos
			const createRes = await fetch(`http://127.0.0.1:${port}/api/todos`, {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					Authorization: "Bearer bin-test-token",
				},
				body: JSON.stringify({ title: "From binary test" }),
			});
			expect(createRes.status).toBe(201);
			const created = (await createRes.json()) as { id: number; title: string };
			expect(created.title).toBe("From binary test");

			// GET /api/todos
			const getRes = await fetch(`http://127.0.0.1:${port}/api/todos`, {
				headers: { Authorization: "Bearer bin-test-token" },
			});
			expect(getRes.status).toBe(200);
			const list = (await getRes.json()) as Array<{ title: string }>;
			expect(list).toHaveLength(1);
			expect(list[0]?.title).toBe("From binary test");
		} finally {
			proc.kill();
			await proc.exited;
			fs.rmSync(tempDir, { recursive: true, force: true });
		}
	});

	it("mcp subcommand works over stdio with StdioClientTransport", async () => {
		const tempDir = fs.mkdtempSync(
			path.join(os.tmpdir(), "todo-bin-mcp-test-"),
		);

		const transport = new StdioClientTransport({
			command: binaryPath,
			args: ["mcp"],
			env: {
				...process.env,
				XDG_DATA_HOME: path.join(tempDir, "data"),
				XDG_CONFIG_HOME: path.join(tempDir, "config"),
				XDG_STATE_HOME: path.join(tempDir, "state"),
			},
		});

		const client = new Client({
			name: "binary-stdio-client",
			version: "1.0.0",
		});

		try {
			await client.connect(transport);
			const tools = await client.listTools();
			expect(tools.tools).toHaveLength(20);
		} finally {
			await client.close();
			fs.rmSync(tempDir, { recursive: true, force: true });
		}
	});

	it("tokens prints an APP_TOKENS line with the requested count", async () => {
		const proc = Bun.spawn([binaryPath, "tokens", "3"], { stdout: "pipe" });
		const stdout = await new Response(proc.stdout).text();
		expect(await proc.exited).toBe(0);

		const match = stdout.trim().match(/^APP_TOKENS=(.+)$/);
		const tokens = match?.[1]?.split(",") ?? [];
		expect(tokens).toHaveLength(3);
		expect(new Set(tokens).size).toBe(3);
		for (const token of tokens) {
			expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
		}
	});

	async function serveFailure(args: string[], tokens: string) {
		const proc = Bun.spawn([binaryPath, "serve", "--port", "0", ...args], {
			env: { ...process.env, APP_TOKENS: tokens, DB_DATABASE: ":memory:" },
			stdout: "ignore",
			stderr: "pipe",
		});
		const stderr = await new Response(proc.stderr).text();
		return { code: await proc.exited, stderr };
	}

	it("serve refuses to start without access tokens, even on loopback", async () => {
		const { code, stderr } = await serveFailure(["--host", "127.0.0.1"], "");
		expect(code).toBe(1);
		expect(stderr).toContain("APP_TOKENS is empty");
	});

	it("serve allows --no-auth only on loopback and without tokens", async () => {
		const publicHost = await serveFailure(
			["--host", "0.0.0.0", "--no-auth"],
			"",
		);
		expect(publicHost.code).toBe(1);
		expect(publicHost.stderr).toContain("only allowed on a loopback host");

		const withTokens = await serveFailure(["--no-auth"], "some-token");
		expect(withTokens.code).toBe(1);
		expect(withTokens.stderr).toContain("cannot be combined");
	});
});
