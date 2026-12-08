# AGENTS.md

This file provides guidance to AI coding assistants when working with code in this repository.

Keyboard-driven todo app for Omarchy (Hyprland): an Electron UI in `app/` built with React 19 and Tailwind CSS v4 (compiled via `@tailwindcss/cli` and `esbuild` to `src/style.css` and `src/renderer.js` for strict CSP & sandbox isolation) that calls an OpenAI-compatible LLM through the AI SDK (`ai` v6), talking to a TypeScript backend in `backend/` built on Bun that stores todos in SQLite and exposes an MCP server through `@modelcontextprotocol/server`. The backend is a plain todo store deployed separately (e.g. on a remote server); keep client concerns (config, AI) out of it, and do NOT bundle the backend binary into the Electron app distribution packages.

## Commands

Setup (Bun ≥ 1.4, Node 22+):

```sh
cd backend && bun install
cd ../app && npm install
```

| Task | Command |
|---|---|
| Run the app (starts the backend itself when auto-start is on) | `cd app && npm start` |
| JS syntax check (Electron app) | `cd app && npm run check` |
| App E2E tests | `cd app && npm test` |
| Backend tests | `cd backend && bun test` |
| One test file / one test | `bun test test/api.test.ts` · `bun test -t "manual reorder"` |
| Backend type check | `cd backend && bun run typecheck` |
| Backend lint & format check | `cd backend && bun run lint` |
| Build standalone binary | `cd backend && bun run build` |
| Package client (pacman .pkg.tar.zst, deb, & AppImage) | `cd app && npm run dist` |
| Package bundled app with backend | `cd app && npm run dist:bundled` |
| Deploy backend to VPS (systemd & Nginx) | `sudo ./deploy.sh` |
| Manage access tokens | `sudo shalimer-tokens` or `./deploy.sh tokens` |
| Android dev server | `cd android-app && npm run dev` |
| Android build & Capacitor sync | `cd android-app && npm run sync` |
| Android Studio open | `cd android-app && npm run open:android` |
| MCP server over stdio | `bun src/main.ts mcp` (or `./dist/shalimer-backend mcp`) |
| Backend on its own | `bun src/main.ts serve --no-auth` (or `bun run dev`); with tokens: `APP_TOKENS=… ./dist/shalimer-backend serve` |

Tests use in-memory SQLite. Outside tests, the database is `~/.local/share/shalimer/todos.sqlite` unless `DB_DATABASE` is set. Set `DB_DATABASE` to a scratch file for experiments.

When Electron starts the backend, it sends the backend's stdout and stderr to `~/.local/state/shalimer/backend.log`. `SHALIMER_BACKEND` overrides the binary that `app/src/main.js` uses.

## Architecture

**Process model.** `app/src/main.js` accepts a config file via `--config` (`-c`), `SHALIMER_CONFIG`, or defaults to `~/.config/shalimer/config.json`. If no config exists, it displays an interactive setup form to configure the backend URL, token, auto-spawn mode, and client preferences. In auto-spawn mode, it starts the backend (`serve --host=127.0.0.1 --port=<port>`) and polls `/up`. When pointed to an existing backend URL, it connects directly without spawning a child process. Quitting Electron terminates any spawned backend process.

**Renderer isolation.** The renderer is sandboxed with context isolation and a strict CSP in `index.html`. All todo data goes through `window.api.request(method, url, body)` from `preload.js`, which reaches the `api` IPC handler in `main.js` where the bearer token is attached and `{data}` or `{error}` is returned. Settings IPC (`config:get` / `config:save`) loads and persists workspace configs (including tokens and AI settings) for the settings form.

**Proxy.** `main.js` replaces the global `fetch` with one that goes through `session.defaultSession`, Chromium's network stack, instead of Node's. So the `proxy` from the client config, set with `session.setProxy`, covers every request: backend API, event stream, `/up` polling, and the AI SDK, which receives the same `fetch`. "Test Connection" uses a separate `config-test` session so it can try an unsaved proxy.

**Packaging & Remote Backend.** The backend is deployed independently on a server. The default packaged Electron app (`cd app && npm run dist` generating `.pkg.tar.zst`, `.deb`, and `AppImage`) is strictly a client and does not bundle `shalimer-backend`. A separate command, `cd app && npm run dist:bundled`, uses `electron-builder.bundled.js` to compile and bundle the backend binary for standalone all-in-one local setups. The client connects to the remote backend over HTTP/HTTPS using the user's configured `baseUrl` and bearer token.

**Android App.** Located in `android-app/`, built with React 19, Tailwind CSS v4, Vite, and Capacitor 7. Connects strictly to a remote backend over HTTP/HTTPS with live SSE synchronization and client-side AI. Offers a touch-first mobile UX (min 48px targets, swipe-to-reveal quick actions, FAB, bottom sheet) while keeping 100% of the desktop keyboard keybindings for physical or Bluetooth keyboards. Its dependencies and Gradle project are isolated from the desktop Electron app.

**Auth.** The backend may be public, so `/api/*` and the HTTP MCP route `/mcp/todos` accept a bearer token from a fixed list in `APP_TOKENS` (comma-separated; `shalimer-backend tokens [count]` generates one). Tokens are compared as SHA-256 hashes with `timingSafeEqual`. `createApp` with no tokens turns auth off, which is how tests run. `serve` refuses to start without tokens unless `--no-auth` is passed, and `--no-auth` only works on a loopback host, because a reverse proxy can publish even a loopback backend. Without tokens, `/mcp/*` keeps the localhost Host check against DNS rebinding. 500 responses say only "Internal Server Error"; details go to the server log. `/up` is always unauthenticated. The client sends the access token from its config, and an auto-started backend gets that token, or a random per-launch one, as `APP_TOKENS`. A 401 opens the client's settings form to ask for a token.

**`TodoService` in `src/todos/service.ts` is the only place todos change.** Both the REST API (`src/http/app.ts`) and every tool in `src/mcp/server.ts` call it. New behaviour belongs in the service and then gets exposed through both the REST API and MCP. Missing records are handled with `NotFoundError`.

**Ordering.** `todos` are ordered open before done; open todos by `position`, then `id`; done todos by completion time (`completed_at` descending, most recently completed first), then `id`. Subtasks keep their position order. `applyOrder(ids)` rewrites positions in one transaction. Ids not passed keep their relative order after the listed ones, so callers may send a partial list.

**AI is client-side.** The agents live in `app/src/ai.js` (prioritizer, grammar fixer, task breakdown, and auto-tagger, structured output with Zod) and run in the Electron main process, using the URL, key and model from the client config. The renderer reaches them through `window.api.prioritize(todos)`, `window.api.fixGrammar(todo)`, `window.api.breakdown(todo)`, and `window.api.autoTag(payload)` so the todo backend never sees AI credentials. The model's output is never trusted: a reorder must be an exact permutation of the open todo ids, and a grammar fix must return a non-empty title. The renderer applies results through the normal REST API (`POST /api/todos/reorder`, `PATCH /api/todos/:id`).

**Backend config.** `backend/src/config.ts` takes only environment variables: `DB_DATABASE` (default `~/.local/share/shalimer/todos.sqlite`) and `APP_TOKENS`. `shalimer-backend mcp` launched by an MCP client without Electron uses the same default database as the app.

**Optimistic updates.** Both clients share three framework-free modules in `src/context/`, kept identical between `app/` and `android-app/`: `optimisticStore.js` (the engine), `todoState.js` (pure state transforms) and `todoActions.js` (every todo, subtask and tag change). The UI shows the last server snapshot with pending mutations applied on top. Requests run one at a time in order; a failed request drops its mutation, which is the rollback. Snapshots that were fetched while a change was being saved are discarded, and the store reloads once the queue drains. Optimistic records get negative temporary ids, so requests, and lookups of ids held across renders, must resolve them through `ref` or `resolveId`. `TodoContext.jsx` holds only UI state. Selection is stored as a row `{kind, id}`, not an index, so it follows the row when the list changes.

**Undo is client-side only.** Each mutation in `todoActions.js` registers its inverse with the store when it starts, AI actions included, so `u` always reverts the latest action even while its request is still in flight. Undo runs on the same queue, after the request it reverts. Grammar fixing calls the AI once per todo, `F` covers every open todo, and one undo reverts the whole batch.

**Keybindings are listed in three places:** the `keydown` switch in `App.jsx`, the help `<dl>` in `HelpModal.jsx`, and the table in `README.md`. Keep them in sync.
