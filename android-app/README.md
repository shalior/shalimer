# Shalimer Android App

A keyboard-driven and touch-first Android mobile client for the Shalimer todo system, built with React 19, Tailwind CSS v4, Vite, and Capacitor.

## Architecture

- **Remote-Only**: Talks exclusively to a remote Shalimer backend over HTTP/HTTPS with bearer token authorization and live SSE events (`/api/events`).
- **Touch-First & Keyboard-Driven**: Features minimum 48px touch targets, CSS Scroll Snap swipe gestures (swipe-to-reveal actions), Floating Action Button (FAB), and a mobile action drawer, while preserving 100% of the desktop keyboard keybindings for physical or Bluetooth keyboards.
- **Client-Side AI**: AI features (prioritize `r` and fix grammar `f`/`F`) connect directly from the device to the user's configured OpenAI-compatible endpoint.
- **Isolated Directory**: Lives independently in `android-app/` with zero impact on the desktop Electron app packaging.

## Commands

```bash
cd android-app

# Run mobile web dev server (for browser / device testing)
npm run dev

# Build production web bundle
npm run build

# Sync assets and plugins to native Android project
npm run sync

# Build debug APK directly
npm run build:apk

# Open Android project in Android Studio
npm run open:android
```

Building the APK needs JDK 21. If it is not your default JDK, export `JAVA_HOME` before `npm run build:apk`, or set `org.gradle.java.home=/path/to/jdk-21` in `~/.gradle/gradle.properties`.

## Networking & Cleartext HTTP

Capacitor serves the bundled UI from `https://localhost` (`server.androidScheme: "https"`). To let release APKs connect to self-hosted `http://` backends on a LAN, the Android emulator host alias, or local OpenAI-compatible servers (such as Ollama), `android:usesCleartextTraffic="true"` in `AndroidManifest.xml` and `server.cleartext` / `android.allowMixedContent` in `capacitor.config.json` are intentionally enabled.

- **Default server URL:** New workspaces default to `http://10.0.2.2:8000` (the Android emulator's alias for the host machine). On a physical device, open Settings (`c`) and set your backend's HTTPS URL or LAN IP.
- **Security:** Use an `https://` backend (e.g. behind Nginx or Caddy) whenever connecting over the internet or untrusted networks so bearer tokens and AI API keys are encrypted in transit.

## Touch Gestures

| Gesture | Action |
|---|---|
| **Tap Todo / Subtask** | Opens bottom drawer for editing, tags, Markdown notes, copy, and subtasks |
| **Swipe Left on Todo** | Reveals quick actions: Done, Copy, Subtask, Delete |
| **Swipe Left on Subtask** | Reveals quick actions: Done, Copy, Delete |
| **Tap Checkbox `[ ]`** | Toggles item between open and completed |
| **Tap Fold Badge `[1/3]`** | Expands or collapses subtasks |
| **Notes Modal** | Read/select or edit Markdown notes with 1-tap Copy |
| **Floating Action Button `(+)`** | Opens new todo prompt |
| **Bottom Bar Tools** | Search/Filter (`/`), Show/Hide Done (`h`), AI Menu (`r`/`f`), Undo (`u`) |

## Keyboard Shortcuts (Hardware / Bluetooth Keyboards)

| Key | Action |
|---|---|
| `j` / `↓` | Move selection down |
| `k` / `↑` | Move selection up |
| `g` / `G` | Move selection to first / last item |
| `a` | Add new todo |
| `o` / `O` | Add new todo below / above current |
| `s` | Add subtask to current todo |
| `e` / `Enter` | Edit title |
| `x` / `Space` | Toggle open / done |
| `y` / `Y` | Copy item checklist / with all subtasks |
| `d d` | Delete selected item |
| `J` / `K` | Move todo or subtask down / up |
| `z` / `Z` | Toggle collapse of current / all subtasks |
| `u` | Undo last mutating action |
| `/` | Filter / search |
| `h` | Toggle hide done |
| `r` | Ask AI to prioritise open todos |
| `f` / `F` | Fix grammar of current / all open todos |
| `t` / `T` | Open tag management modal |
| `n` / `m` | Open markdown notes description |
| `c` | Open remote server & AI configuration |
| `?` | Open shortcuts help modal |
| `Esc` | Clear filter / dismiss modals |
