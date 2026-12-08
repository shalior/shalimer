# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.9.3] - 2026-12-08

### Added

- Drag-hold-drop tag reordering across desktop and Android

### Security

- Disabled Android backups (`android:allowBackup="false"`) so stored workspace tokens and AI keys are not backed up
- Restricted backend CORS to loopback origins when running in `--no-auth` mode
- Validated `attachments:open` IPC paths against registered workspace attachments in the Electron main process
- Removed `-k` (insecure TLS) from curl examples printed by `shalimer-tokens list`

### Changed

- Clarified Electron credential-handling guarantees in `SECURITY.md` and `AGENTS.md`
- Updated `CONTRIBUTING.md`, `README.md`, `deploy.sh`, and `.env.example` for public release consistency

## [0.9.2] - 2026-11-15

### Fixed

- Added fallback from `json_schema` response format when unsupported by an OpenAI-compatible AI API

## [0.9.1] - 2026-11-15

### Added

- Default item numbering/indexing guidance and subtask encouragement in MCP server instructions and tool descriptions
- GitHub Actions CI (`backend`, `app`, `android`) and GitHub Releases workflows (`.github/workflows/ci.yml`, `.github/workflows/release.yml`)
- MIT `LICENSE`, `SECURITY.md`, `CONTRIBUTING.md`, and `CHANGELOG.md`
- Desktop and Android UI screenshots and GitHub Releases installation section in `README.md`
- Documentation for Android cleartext HTTP and mixed-content configuration (`android-app/README.md`)

### Changed

- Updated `deploy.sh` to download, SHA-256 verify, and atomically install prebuilt GitHub Release backend binaries (`linux-x64` / `linux-arm64`) instead of building with Bun on the server
- Rebranded package metadata, app ID (`io.github.shalior.shalimer`), and repository links to `shalior/shalimer`
- Removed personal server defaults, channel IDs, and local filesystem paths from repository defaults and documentation

### Fixed

- Updated Flow 28 E2E test selectors for glyph archive buttons

### Removed

- Stopped tracking generated `app/src/renderer.js` and `app/src/style.css` build artifacts
- Removed unused Capacitor template instrumentation/unit tests from `android-app`

## [0.9.0] - 2026-11-13

### Added

- Client-side multi-workspace backend profiles with keyboard switching (`w`, `[`, `]`, `Ctrl+1`..`9`, `Ctrl+b w`)

### Changed

- Use unicode glyphs for tag archive/unarchive buttons in the tag management modal
- Updated VPS deployment script (`deploy.sh`)

## [0.8.12] - 2026-11-12

### Added

- Tag archive and unarchive support across backend and clients

## [0.8.11] - 2026-11-11

### Fixed

- Resolved Omarchy auto-theme state path dynamically with graceful fallback and zero timer overhead on non-Omarchy systems

## [0.8.10] - 2026-11-11

### Added

- Client-side sorting controls for completed todos and server-side ordering by completion timestamp

## [0.8.9] - 2026-11-10

### Changed

- Auto-scroll active tag pill into view in desktop and Android Tags bars

## [0.8.8] - 2026-11-08

### Fixed

- Resolved Android todo title overlap by moving the subtask counter badge into the metadata row and top-aligning actions

## [0.8.7] - 2026-11-08

### Added

- Command Palette (`:` / `Ctrl+k`), Visual multi-select mode (`v` / `V`), structured search filters (`#tag`, `has:*`, `is:*`), interactive Markdown checklists, and live Omarchy theme syncing
- Client-side AI task breakdown (`B`) and auto-tagging support
- Android feature parity for inline search, filter chips, drag reorder mode, AI breakdown/auto-tag, and batch operations

## [0.8.6] - 2026-11-07

### Security

- Added DOMPurify sanitization for rendered Markdown descriptions

## [0.8.5] - 2026-11-05

### Changed

- Refined Android clipboard copy UX, Tokyo Night theme styling, and toast feedback

## [0.8.4] - 2026-11-05

### Added

- Android clipboard copy support for tasks, subtasks, and descriptions
- Ubuntu/Debian `.deb` packaging target (`npm run dist:deb`)

## [0.8.3] - 2026-10-28

### Added

- HTTP and SOCKS5 proxy support via unified proxy-aware `fetch` in the Electron main process
- App version display in desktop settings

## [0.8.2] - 2026-10-28

### Fixed

- Advance selection cleanly when marking tasks done and avoid delayed jumps during `j`/`k` navigation

## [0.8.1] - 2026-10-28

### Added

- Arch `.pkg.tar.zst` distribution and Android debug APK build workflow support

## [0.8.0] - 2026-10-28

### Added

- Optimistic UI updates with automatic rollback across desktop and Android clients
- Idempotent VPS deployment script (`deploy.sh`), `shalimer-tokens` CLI, and backend CORS support

## [0.7.0] - 2026-10-22

### Added

- Initial Android mobile application (`android-app/`) built with Capacitor 7, React 19, and Tailwind CSS v4
- `Ctrl+b s` tag search picker and multiline paste confirmation dialog

## [0.6.1] - 2026-10-21

### Added

- Clipboard copy keybindings for todos (`y`) and subtasks (`Y`)

## [0.5.0] - 2026-10-17

### Added

- Live Server-Sent Events (SSE) synchronization and manual refresh (`R`)

## [0.4.0] - 2026-10-15

### Added

- Collapsible subtasks and attachments (`z` / `Tab` / `Z`)

## [0.2.0] - 2026-10-15

### Added

- Tag system, horizontal tag navigation bar, and tag management modal
- Markdown descriptions, preview modal, subtask notes, and expanded MCP server tools
- Arch Linux (`.pkg.tar.zst` & `AppImage`) packaging, React 19 + Tailwind CSS v4 Electron UI rewrite, standalone Bun backend (`shalimer-backend`), and client-side AI configuration

[Unreleased]: https://github.com/shalior/shalimer/compare/v0.9.3...HEAD
[0.9.3]: https://github.com/shalior/shalimer/compare/v0.9.2...v0.9.3
[0.9.2]: https://github.com/shalior/shalimer/compare/v0.9.1...v0.9.2
[0.9.1]: https://github.com/shalior/shalimer/releases/tag/v0.9.1
