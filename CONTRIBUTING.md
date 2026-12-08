# Contributing to Shalimer

Thank you for helping improve Shalimer! Please review these guidelines before opening a pull request.

## Prerequisites

- **Bun ≥ 1.4** — backend runtime, compiler, tests, and Electron app E2E runner
- **Node.js ≥ 22** — Electron desktop frontend build/packaging and Android web bundle build
- **JDK 21 + Android SDK** *(optional)* — only needed if building native Android `.apk` packages

## Repository Structure

```text
app/          Electron desktop app (React 19, Tailwind CSS v4, @tailwindcss/cli + esbuild)
android-app/  Android app (Capacitor 7, React 19, Tailwind CSS v4, Vite)
backend/      TypeScript backend (Bun, Hono, Drizzle SQLite, MCP server)
docs/         Screenshots and documentation assets
```

## Local Setup

Install dependencies for the package(s) you are working on:

```sh
cd backend && bun install
cd ../app && npm install
cd ../android-app && npm install
```

## Development & Verification Commands

### Backend (`backend/`)

```sh
bun run dev         # Run HTTP backend on loopback without auth
bun test            # Run unit & HTTP/MCP tests (in-memory SQLite)
bun run typecheck   # TypeScript check
bun run lint        # Biome lint and formatting check
bun run build       # Compile standalone Linux x64 binary
```

### Electron Desktop App (`app/`)

```sh
npm start           # Launch Electron (builds CSS/JS first)
npm run check       # Build assets and verify JS syntax
npm test            # Run JSDOM E2E tests against live Bun backend
npm run dist        # Package client-only .pkg.tar.zst, .AppImage, .deb
npm run dist:bundled # Package desktop app with bundled backend binary
```

> Note: Compiled assets `app/src/style.css` and `app/src/renderer.js` are build outputs and must not be committed.

### Android App (`android-app/`)

```sh
npm run dev         # Run Vite dev server
npm run build       # Build web assets
npm run sync        # Build web assets and run Capacitor sync
npm run build:apk   # Build unsigned debug APK (requires JDK 21 & Android SDK)
```

## Architecture & Project Conventions

1. **Keep backend and client concerns separate.**
   - `TodoService` (`backend/src/todos/service.ts`) is the single source of truth for all todo, subtask, and tag mutations.
   - New data behavior belongs in `TodoService` first and should be exposed consistently via both the REST API (`backend/src/http/app.ts`) and MCP tools (`backend/src/mcp/server.ts`).
   - Keep client configuration, workspaces, AI prompts/keys, and formatting out of the backend.

2. **Keep shared optimistic state identical across clients.**
   - Both desktop and Android share three framework-free modules:
     - `src/context/optimisticStore.js`
     - `src/context/todoState.js`
     - `src/context/todoActions.js`
   - Changes to any of those files must keep `app/src/context/` and `android-app/src/context/` byte-identical.

3. **Keep keybindings documentation in sync.**
   - Any keyboard shortcut added or modified in `app/src/components/App.jsx` must also be updated in `app/src/components/HelpModal.jsx` and the keys table in [README.md](README.md).

4. **Never commit personal data or secrets.**
   - Never include tokens, API keys, private hostnames/URLs, chat IDs, or personal machine paths in source, configs, or tests.

## Submitting Pull Requests

- Use small, focused commits following Conventional Commits (e.g., `feat:`, `fix:`, `docs:`, `ci:`, `refactor:`, `test:`, `chore:`).
- Verify relevant checks pass locally before submitting:
  - Backend changes: `bun run lint`, `bun run typecheck`, `bun test`
  - App changes: `npm run check`, `npm test`
  - Android changes: `npm run build`
- Update [CHANGELOG.md](CHANGELOG.md) under `## [Unreleased]` for user-visible changes.
