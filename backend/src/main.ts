import crypto from "node:crypto";
import { parseArgs } from "node:util";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import pkg from "../package.json" with { type: "json" };
import { type Config, ensureStorage, loadConfig } from "./config.js";
import { type AppContext, createContext } from "./context.js";
import { createApp } from "./http/app.js";
import { createMcpServer } from "./mcp/server.js";

function printHelp(): void {
	console.log(`shalimer-backend v${pkg.version}

Usage:
  shalimer-backend <command> [options]

Commands:
  serve [--host <host>] [--port <port>] [--no-auth]
                                         Start the HTTP API and MCP endpoint.
                                         --no-auth runs without tokens
                                         (development, loopback hosts only)
  mcp                                    Start the MCP server over stdio
  migrate                                Apply database migrations and exit
  tokens [count]                         Generate access tokens (default 5)

Environment:
  APP_TOKENS    Comma-separated access tokens; clients send one as
                "Authorization: Bearer <token>". Required by serve unless
                --no-auth is given.
  DB_DATABASE   SQLite file (default ~/.local/share/shalimer/todos.sqlite)

Options:
  -v, --version                          Print version and exit
  -h, --help                             Show this help message
`);
}

/** Loads config, creates storage and opens a migrated database. */
function boot({ config = loadConfig(), log = console.log } = {}): {
	config: Config;
	ctx: AppContext;
} {
	ensureStorage(config);
	const ctx = createContext({ databasePath: config.database });
	log(`Database: ${config.database}`);
	if (ctx.appliedMigrations.length > 0) {
		log(`Applied migrations: ${ctx.appliedMigrations.join(", ")}`);
	}
	return { config, ctx };
}

function isLoopback(host: string): boolean {
	return host === "localhost" || host === "::1" || host.startsWith("127.");
}

function fail(message: string): never {
	console.error(message);
	process.exit(1);
}

function onExit(cleanup: () => void): void {
	const shutdown = () => {
		cleanup();
		process.exit(0);
	};
	process.on("SIGTERM", shutdown);
	process.on("SIGINT", shutdown);
}

async function main(): Promise<void> {
	const { values, positionals } = parseArgs({
		args: process.argv.slice(2),
		options: {
			version: { type: "boolean", short: "v" },
			help: { type: "boolean", short: "h" },
			host: { type: "string", default: process.env.HOST || "127.0.0.1" },
			port: { type: "string", default: process.env.PORT || "8000" },
			"no-auth": { type: "boolean", default: false },
		},
		allowPositionals: true,
	});

	if (values.version) {
		console.log(pkg.version);
		process.exit(0);
	}

	if (values.help) {
		printHelp();
		process.exit(0);
	}

	const command = positionals[0];

	if (!command || command === "help") {
		printHelp();
		process.exit(0);
	}

	if (command === "tokens") {
		const count = Number(positionals[1] ?? "5");
		if (!Number.isInteger(count) || count < 1) {
			fail("tokens: count must be a positive integer");
		}
		const tokens = Array.from({ length: count }, () =>
			crypto.randomBytes(32).toString("base64url"),
		);
		console.log(`APP_TOKENS=${tokens.join(",")}`);
		process.exit(0);
	}

	if (command === "migrate") {
		const { ctx } = boot();
		if (ctx.appliedMigrations.length === 0) {
			console.log("Database is already up to date.");
		}
		ctx.close();
		process.exit(0);
	}

	if (command === "serve") {
		const log = (msg: string) => console.log(`[shalimer] ${msg}`);
		const config = loadConfig();
		// Refuse to start without tokens unless explicitly asked: a loopback
		// backend can still be published by a reverse proxy.
		const noAuth = values["no-auth"];
		if (noAuth && config.tokens.length > 0) {
			fail("--no-auth cannot be combined with APP_TOKENS.");
		}
		if (!noAuth && config.tokens.length === 0) {
			fail(
				'APP_TOKENS is empty. Set it (see "shalimer-backend tokens"), or pass --no-auth for local development.',
			);
		}
		if (noAuth && !isLoopback(values.host)) {
			fail(`--no-auth is only allowed on a loopback host, not ${values.host}.`);
		}
		const { ctx } = boot({ config, log });
		const app = createApp(ctx, { tokens: config.tokens, logging: true });
		const server = Bun.serve({
			hostname: values.host,
			port: Number(values.port),
			fetch: app.fetch,
			idleTimeout: 0,
		});

		log(
			`Server v${pkg.version} listening on http://${values.host}:${values.port}`,
		);
		log(
			config.tokens.length > 0
				? `Bearer authentication: ${config.tokens.length} access token(s)`
				: "Bearer authentication: disabled (--no-auth)",
		);

		onExit(() => {
			log("Shutting down...");
			server.stop();
			ctx.close();
		});
		return;
	}

	if (command === "mcp") {
		// stdout carries the MCP protocol, so log to stderr.
		const log = (msg: string) => console.error(`[shalimer-mcp] ${msg}`);
		const { ctx } = boot({ log });
		log(`Server v${pkg.version} started over stdio`);
		await createMcpServer(ctx.service).connect(new StdioServerTransport());
		onExit(() => {
			log("Shutting down...");
			ctx.close();
		});
		return;
	}

	console.error(`Unknown command: ${command}`);
	printHelp();
	process.exit(1);
}

main().catch((err) => {
	console.error(err);
	process.exit(1);
});
