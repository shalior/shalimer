# Shalimer

A keyboard-driven todo app for [Omarchy](https://omarchy.org). Electron front end, TypeScript backend on Bun, SQLite storage, AI help from any OpenAI-compatible provider, and an MCP server so assistants can read and edit your list.

> Shalimer is an independent project. It is not affiliated with or endorsed by Omarchy.

```
app/          Electron app (React 19, Tailwind CSS v4)
android-app/  Android mobile app (Capacitor, React 19, Tailwind CSS v4, Vite)
backend/      TypeScript backend (Bun, Hono, Drizzle, MCP)
```

| Desktop (Tokyo Night) | Command Palette | Android |
| :---: | :---: | :---: |
| ![Shalimer desktop workspace](docs/screenshot-desktop.png) | ![Shalimer Command Palette](docs/screenshot-palette.png) | ![Shalimer Android mobile UI](docs/screenshot-android.png) |

## Install

Download prebuilt packages and binaries from [GitHub Releases](https://github.com/shalior/shalimer/releases/latest):

- **Arch Linux / Omarchy (`.pkg.tar.zst`)** — client-only (`shalimer-<version>.pkg.tar.zst`) or bundled with local backend (`shalimer-bundled-<version>.pkg.tar.zst`):
  ```sh
  sudo pacman -U shalimer-<version>.pkg.tar.zst
  ```
- **Ubuntu / Debian (`.deb`)** — client-only (`shalimer_<version>_amd64.deb`) or bundled (`shalimer-bundled_<version>_amd64.deb`):
  ```sh
  sudo apt install ./shalimer_<version>_amd64.deb
  ```
- **Universal Linux (`.AppImage`)** — `Shalimer-<version>.AppImage` or `Shalimer-bundled-<version>.AppImage`:
  ```sh
  chmod +x Shalimer-<version>.AppImage
  ./Shalimer-<version>.AppImage
  ```
- **Android (`.apk`)** — install `shalimer-<version>-debug.apk` on your device and connect it to your self-hosted backend.
- **Standalone backend (`linux-x64` / `linux-arm64`)** — `shalimer-backend-linux-x64` or `shalimer-backend-linux-arm64` for headless servers and MCP (`chmod +x shalimer-backend-linux-*`).

Verify downloaded files against the release `SHA256SUMS.txt`:

```sh
sha256sum -c --ignore-missing SHA256SUMS.txt
```

Desktop packages are published in two variants: **client-only** (connects to an existing or remote backend) and **bundled** (ships `shalimer-backend` for zero-setup local execution).

## Run from source

Requirements: Bun ≥ 1.4 to build; the compiled binary needs nothing. Electron app needs Node 22+.

```sh
cd backend && bun install && bun run build
cd ../app && npm install && npm start
```

With auto-start enabled in the settings form, the app runs the backend itself on the port from the base URL (a free port if it has none). The backend runs migrations and stores todos in `~/.local/share/shalimer/todos.sqlite`. Otherwise the app connects to the backend at the base URL.

## Configuration & AI

The app accepts a configuration file via `--config <path>` (`-c <path>`) or the `SHALIMER_CONFIG` environment variable, defaulting to `~/.config/shalimer/config.json`. If no configuration file exists, the app displays an interactive setup form on launch asking for the backend base URL, token, auto-spawn mode, and client preferences.

```json
{
  "activeWorkspaceId": "default",
  "workspaces": [
    {
      "id": "default",
      "name": "Personal",
      "baseUrl": "http://127.0.0.1:8000",
      "token": "",
      "autoSpawn": false,
      "proxy": ""
    }
  ],
  "hideDone": false,
  "ai": { "url": "https://api.openai.com/v1", "key": "sk-...", "model": "gpt-4o-mini" }
}
```

Workspaces are client-only backend profiles (`name`, `baseUrl`, `token`, `autoSpawn`, `proxy`), while theme, density, and AI settings are shared globally. Legacy single-backend configs migrate automatically into a `Default` workspace.

`proxy` sends every request the app makes, to the backend and to the AI provider, through a proxy such as `socks5://127.0.0.1:1080` or `http://127.0.0.1:8080`. Leave it empty to connect directly. Loopback addresses (`127.0.0.1`, `localhost`) always connect directly, so an auto-started backend is never proxied. Proxies that need a username and password are not supported.

The `ai` settings are used by the app itself, which makes the AI calls; the backend never sees them. Any OpenAI-compatible endpoint works: OpenRouter, Groq, Ollama (`http://localhost:11434/v1`), LM Studio and so on.

* `r` reorders open todos by priority and highlights rank deltas. The app rejects any answer that is not exactly your open todos, and `u` undoes it.
* `B` breaks down the selected task into editable subtasks (`Ctrl+Enter` creates the batch; `u` undoes all created subtasks).
* `f` fixes spelling and grammar of the selected todo (or Visual selection), `F` of all open ones.
* **Auto-tag** (via the Command Palette or Android AI menu) assigns existing tags to untagged open tasks with 1-step `u` undo.

## Keys

| Key | Action |
|---|---|
| `j` `k` | Down, up (extends Visual selection) |
| `g` `G` | Top, bottom |
| `v` `V` (`Shift+Click`) | Visual multi-select mode / select all visible (`x`, `t`, `y`, `Y`, `f`, `dd`, `Esc`) |
| `Alt+0`..`9` | Switch tag (`0`/`1`: All, `2`..`9`: tags) |
| `Ctrl+b` `0`..`9`, `s`, `w` | Prefix: switch tag (`s`: search all) or workspace (`w`) |
| `w` | Switch workspace (backend) |
| `[` `]` | Cycle previous / next workspace |
| `Ctrl+1`..`9` | Jump directly to workspace `1`..`9` |
| `:` / `Ctrl+k` | Command Palette (workspaces, tags, structured filters, AI actions, themes, density) |
| `a` | Add (supports inline `#tag` creation) |
| `o` `O` | Add below, above |
| `s` | Add subtask |
| `z` `Tab` / `Z` | Collapse subtasks & attachments (one / all) |
| `t` | Tag selected todo (batch tag in Visual mode) |
| `T` | Manage tags |
| `n` `m` | Description (Markdown with interactive checklists) |
| `p` | Attach document |
| `e` `Enter` | Edit in prompt / open document |
| `E` / `Double-click` | Inline quick edit |
| `x` `Space` | Toggle done (batch toggle in Visual mode) |
| `y` `Y` | Copy item, with subtasks (batch copy in Visual mode) |
| `Ctrl+v` | Paste (multiline items) |
| `dd` | Delete item (or Visual selection) |
| `DD` | Clear completed tasks (respects active tag/filter) |
| `J` `K` | Move item down, up |
| `u` | Undo |
| `R` | Refresh data |
| `/` | Filter (`text`, `#tag`, `has:notes`, `has:subtasks`, `has:files`, `is:untagged`, `is:done`, `is:open`) |
| `h` | Hide or show done |
| `r` | AI reorder priority |
| `B` | AI break down task into subtasks |
| `f` `F` | AI fix grammar (one/Visual, all open) |
| `P` | Pin / unpin window always-on-top |
| `c` | Settings / config (themes, density, AI, backend) |
| `?` | Help |
| `Esc` | Exit Visual mode / clear filter / cancel |

Hyprland binding example: `bind = SUPER SHIFT, T, exec, shalimer` (installed package) or `bind = SUPER SHIFT, T, exec, npm start --prefix /path/to/shalimer/app` (from source)

## Hosting the backend

The backend can run on a server and be shared by several clients. Each client authenticates with a bearer token from a fixed list:

```sh
./shalimer-backend tokens 5            # prints APP_TOKENS=<token>,<token>,…
APP_TOKENS=<token>,<token>,… ./shalimer-backend serve --host 0.0.0.0 --port 8000
```

Give each client one token. In the app, enter the server's URL as the base URL and the token as the access token (`c` opens the settings). To revoke a token, remove it from `APP_TOKENS` and restart. `serve` refuses to start when `APP_TOKENS` is empty. For local development, `serve --no-auth` runs without tokens, on a loopback host only. Put it behind HTTPS (a reverse proxy such as Caddy or Nginx, with the backend on `127.0.0.1`), because the token travels in every request. Keep `APP_TOKENS` in a file only its owner can read, such as a systemd `EnvironmentFile`.

The HTTP MCP endpoint `/mcp/todos` takes the same tokens.

### Automated VPS Deployment (Systemd & Nginx)

Deploy the backend on a Debian/Ubuntu VPS behind Nginx without installing Bun or compiling on the server. Run [deploy.sh](deploy.sh) directly (standalone or from a clone) with the public URL it will be served from. Later runs reuse the saved URL (`/etc/shalimer/base-url`), so updating to the latest release is just `sudo ./deploy.sh`:

```sh
curl -fsSLO https://raw.githubusercontent.com/shalior/shalimer/main/deploy.sh
chmod +x deploy.sh
sudo ./deploy.sh --url https://example.com/shalimer
```

Configure `DOMAIN_URL`, `RELEASE_VERSION` (`SHALIMER_VERSION`), and `NGINX_CONF` via CLI flags, environment variables, or the variables at the top of [deploy.sh](deploy.sh). The URL can be a subpath or the root `/` of a dedicated domain:

```sh
# Pin a specific GitHub Release tag (default: latest)
sudo ./deploy.sh --version v0.9.3 --url https://example.com/shalimer

# Subpath on an existing domain Nginx config (NGINX_CONF auto-detected from host if omitted)
sudo ./deploy.sh --url https://example.com/shalimer --nginx-conf /etc/nginx/sites-enabled/example.com

# Root path on a new domain (creates a new Nginx virtual host if missing)
sudo DOMAIN_URL="https://todo.example.com" CREATE_NGINX_CONF=true ./deploy.sh
```

The script is idempotent: run and rerun it anytime to download and deploy updates. It automatically:
1. Detects the host architecture (`linux-x64` or `linux-arm64`), downloads the prebuilt binary from [GitHub Releases](https://github.com/shalior/shalimer/releases), verifies its SHA-256 checksum against `SHA256SUMS.txt`, checks `--version`, and installs it atomically to `/usr/local/bin/shalimer-backend`.
2. Creates the system user `shalimer` and sets up `/var/lib/shalimer` (storing `todos.sqlite`).
3. Generates `/etc/shalimer/shalimer.env` with initial tokens if not already present.
4. Runs database migrations (`migrate`).
5. Configures, enables, and restarts the `shalimer.service` systemd unit.
6. Safely updates the target Nginx site configuration (auto-detected from `DOMAIN_URL` or set via `NGINX_CONF`) with the reverse proxy block and reloads Nginx.
7. Installs `/usr/local/bin/shalimer-tokens` for easy token management.

### Managing Access Tokens

Manage access tokens anytime using `shalimer-tokens` (or `./deploy.sh tokens`):

```sh
# List all active tokens and client connection info
sudo shalimer-tokens list

# Add a token (auto-generates a secure token if omitted)
sudo shalimer-tokens add
sudo shalimer-tokens add "my-secret-token"

# Revoke a token by index number or value
sudo shalimer-tokens revoke 1
sudo shalimer-tokens revoke "old-token-value"

# Generate tokens without saving
shalimer-tokens generate 3
```

## MCP

The server exposes `list-todos`, `get-todo`, `add-todo`, `update-todo`, `complete-todo`, `delete-todo`, `reorder-todos`, `add-subtask`, `update-subtask`, `complete-subtask`, `delete-subtask`, `list-subtasks`, `reorder-subtasks`, `list-tags`, `reorder-tags`, `create-tag`, `update-tag`, `delete-tag`, `add-tag-to-todo`, and `remove-tag-from-todo`. It uses the same database as the app.

```json
{
  "mcpServers": {
    "todos": { "command": "/path/to/shalimer-backend", "args": ["mcp"] }
  }
}
```

With Claude Code: `claude mcp add todos -- /path/to/shalimer-backend mcp`.

## Packaging & Distribution (Arch Linux / Ubuntu / Omarchy)

The Electron app can be packaged in two ways:

1. **Client-only (Default):** Connects to your backend deployed on a remote server (or already running locally):
   ```sh
   cd app && npm run dist
   ```
   Generates `shalimer-<version>.pkg.tar.zst`, `Shalimer-<version>.AppImage`, and `shalimer_<version>_amd64.deb` in `app/dist/`.
   Target individual formats with `npm run dist:pacman`, `npm run dist:appimage`, or `npm run dist:deb`.

2. **All-in-One (Bundled backend):** Bundles the compiled Bun backend binary into the package for zero-setup local execution:
   ```sh
   cd app && npm run dist:bundled
   ```
   Generates `shalimer-bundled-<version>.pkg.tar.zst`, `Shalimer-bundled-<version>.AppImage`, and `shalimer-bundled_<version>_amd64.deb` in `app/dist/`.
   Target individual formats with `npm run dist:bundled:pacman`, `npm run dist:bundled:appimage`, or `npm run dist:bundled:deb`.

Install the pacman package on Arch:
```sh
sudo pacman -U app/dist/shalimer-0.9.3.pkg.tar.zst
# Or for the bundled variant:
sudo pacman -U app/dist/shalimer-bundled-0.9.3.pkg.tar.zst
```

Install the deb package on Ubuntu / Debian:
```sh
sudo dpkg -i app/dist/shalimer_0.9.3_amd64.deb
# Or for the bundled variant:
sudo dpkg -i app/dist/shalimer-bundled_0.9.3_amd64.deb
# If missing dependencies:
sudo apt-get install -f
```

Once installed, Shalimer runs directly with native Wayland Ozone acceleration.

## Android App

The Android app is located in `android-app/`. It connects to a remote Shalimer backend over HTTP/HTTPS with live SSE updates and client-side AI. See [android-app/README.md](android-app/README.md) for APK build details and why cleartext HTTP / mixed content is enabled for self-hosted LAN backends.

```sh
cd android-app
npm install

# Run mobile web dev server
npm run dev

# Build and sync to native Android project
npm run sync

# Open in Android Studio
npm run open:android
```

Features touch-first usability (pull-to-refresh, inline live search bar with filter chips, swipe-to-reveal quick actions, drag-handle Reorder Mode and subtask ↑↓ ordering, AI breakdown/auto-tag menu, minimum 48px touch targets, Floating Action Button, mobile bottom sheet) while supporting physical/Bluetooth keyboard shortcuts.

## Tests

```sh
cd backend && bun test
cd ../app && npm test
```

## License

[MIT](LICENSE)
