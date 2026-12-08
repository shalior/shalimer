# Security Policy

## Supported Versions

Security fixes are applied to the current release line on `main`:

| Version | Supported |
| --- | --- |
| `0.9.x` | Yes |
| `< 0.9.0` | No — please upgrade to the latest release |

## Reporting a Vulnerability

**Please do not report security vulnerabilities through public GitHub issues, discussions, or pull requests.**

Because Shalimer's backend can be exposed directly to the internet with bearer-token authentication, please report suspected vulnerabilities privately using **GitHub Private Vulnerability Reporting** via [Security Advisories](https://github.com/shalior/shalimer/security/advisories/new).

Please include as much detail as possible to help reproduce and assess the issue:

- Affected component (`backend/`, `app/`, `android-app/`, or `deploy.sh`) and version/commit
- Step-by-step reproduction instructions or proof-of-concept
- Potential impact and suggested remediation, if known

You can expect an initial acknowledgment within 72 hours. Please allow reasonable time to develop, verify, and release a fix before disclosing details publicly.

## Deployment & Operational Security

### Internet-Facing Backend

- **Require bearer tokens (`APP_TOKENS`):** All `/api/*` endpoints and the HTTP MCP route `/mcp/todos` require a valid bearer token configured via `APP_TOKENS`. Tokens are SHA-256 hashed and compared using constant-time equality (`timingSafeEqual`). Only `GET /up` is unauthenticated.
- **Never expose `--no-auth`:** `shalimer-backend serve` refuses to start without `APP_TOKENS` unless `--no-auth` is passed, and `--no-auth` is restricted to loopback addresses. Without tokens, CORS is restricted to loopback origins and `/mcp/*` enforces localhost `Host` validation. Do not put a `--no-auth` instance behind a public reverse proxy.
- **Always use HTTPS in production:** Bearer tokens travel in every request header. Terminate TLS in front of the backend (such as Nginx configured by `deploy.sh`, or Caddy) so clients never send tokens in plaintext over untrusted networks.
- **Protect token storage:** Store `APP_TOKENS` in a root- or service-user-readable file only (such as `/etc/shalimer/shalimer.env`), issue one token per client device, and revoke compromised tokens promptly with `sudo shalimer-tokens revoke <token-or-index>`.

### Clients (Desktop & Android)

- **Renderer & credential isolation:** The Electron renderer runs sandboxed with `contextIsolation` enabled and a strict Content Security Policy. API requests and OpenAI-compatible AI calls execute in the Electron main process (`app/src/main.js`), and the todo backend never receives AI provider keys. Settings IPC (`config:get` / `config:save`) reads and updates configured workspace tokens and the AI key only for the settings form.
- **Attachment path validation:** Opening local attachments from the Electron renderer (`attachments:open`) is restricted to paths explicitly registered in the active workspace's attachment list.
- **Config file permissions:** `~/.config/shalimer/config.json` contains workspace tokens and your AI provider key (written with mode `0600` on creation); ensure appropriate filesystem permissions on shared workstations.
- **Markdown sanitization:** Task and subtask descriptions rendered as HTML are sanitized with DOMPurify.
- **Android cleartext HTTP & backups:** The Android build permits cleartext HTTP and mixed content so self-hosted LAN instances work without TLS certificates, and disables Android backups (`android:allowBackup="false"`) so stored bearer tokens and AI keys are not backed up. Always configure an `https://` backend URL when connecting over public or untrusted networks.
