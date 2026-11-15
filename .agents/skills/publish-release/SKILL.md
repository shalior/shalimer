---
name: publish-release
description: >-
  Build distribution packages (Arch Linux pacman .pkg.tar.zst, Ubuntu deb, and Android debug APK)
  and upload them to the release Telegram channel (TELEGRAM_CHAT_ID). Use whenever invoked
  via "/publish-release", "/publish", "/release", "publish release", "upload release",
  or when distributing new versions.
---

# Publish Release (`/publish-release`)

This skill automates building distribution packages for Shalimer and publishing them directly to the release Telegram channel set by **`TELEGRAM_CHAT_ID`**.

It handles:
1. **Arch Linux Pacman Package**: Builds `app/dist/shalimer-<version>.pkg.tar.zst` via `npm run dist:pacman` in `app/`.
   - *50MB Limit Handling*: If uploading to standard Telegram servers (`api.telegram.org`), packages larger than 49MB are automatically split into parts (`.part00`, `.part01`, etc.) with recombination instructions.
2. **Ubuntu / Debian Package**: Builds `app/dist/shalimer_<version>_amd64.deb` via `npm run dist:deb` in `app/`.
   - *50MB Limit Handling*: Automatically split into parts if larger than 49MB on standard Telegram servers.
3. **Android Debug APK**: Builds `android-app/android/app/build/outputs/apk/debug/app-debug.apk` via `npm run build:apk` in `android-app/` and uploads it as `shalimer-<version>-debug.apk`.

---

## Quick Execution

Run the workspace publish script from the repository root:

```bash
# Build distribution packages and upload to Telegram channel
node .agents/skills/publish-release/scripts/publish.js

# Preview planned builds and uploads without executing
node .agents/skills/publish-release/scripts/publish.js --dry-run

# Build packages only without uploading
node .agents/skills/publish-release/scripts/publish.js --build-only

# Upload existing built packages without rebuilding
node .agents/skills/publish-release/scripts/publish.js --upload-only

# Publish selectively by skipping formats
node .agents/skills/publish-release/scripts/publish.js --skip-apk
node .agents/skills/publish-release/scripts/publish.js --skip-pacman
node .agents/skills/publish-release/scripts/publish.js --skip-deb
```

Available flags:
- `--dry-run`: Preview planned file paths, package builds, and Telegram uploads without modifying files or uploading.
- `--build-only` (or `--skip-upload`): Only build the packages locally without uploading to Telegram.
- `--upload-only` (or `--skip-build`): Upload pre-existing built artifacts without rebuilding.
- `--skip-pacman`: Exclude the Arch Linux pacman package.
- `--skip-deb`: Exclude the Ubuntu / Debian deb package.
- `--skip-apk`: Exclude the Android debug APK.

---

## Telegram Configuration

The script connects to Telegram to upload the release artifacts. It automatically loads configuration from:

1. **Repository root `.env` file** *(recommended for local development, gitignored)*:
   ```env
   TELEGRAM_BOT_TOKEN="your_bot_token_here"
   TELEGRAM_CHAT_ID="your_channel_id_here"
   ```
   *(A template is provided in [`.env.example`](../../../.env.example)).*

2. **User-level configuration file** *(persists across different checkouts/workspaces)*:
   ```bash
   mkdir -p ~/.config/shalimer
   echo 'TELEGRAM_BOT_TOKEN="your_bot_token_here"' >> ~/.config/shalimer/release.env
   echo 'TELEGRAM_CHAT_ID="your_channel_id_here"' >> ~/.config/shalimer/release.env
   ```

3. **Shell environment variable**:
   ```bash
   export TELEGRAM_BOT_TOKEN="your_bot_token_here"
   export TELEGRAM_CHAT_ID="your_channel_id_here"
   ```

Both `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` (destination channel ID) are required for uploads.

### Optional Environment Variables

- `TELEGRAM_API_URL`: Bot API base URL (defaults to `https://api.telegram.org`; set to a self-hosted Bot API server to bypass the 50MB upload limit).

---

## Manual Step-by-Step Procedure

When performing the publish steps manually:

### 1. Build Arch Linux Pacman Package
```bash
cd app && npm run dist:pacman
```
Target artifact: `app/dist/shalimer-<version>.pkg.tar.zst`

### 2. Build Ubuntu / Debian Deb Package
```bash
cd app && npm run dist:deb
```
Target artifact: `app/dist/shalimer_<version>_amd64.deb`

### 3. Build Android Debug APK
```bash
cd android-app && npm run build:apk
```
Target artifact: `android-app/android/app/build/outputs/apk/debug/app-debug.apk`

### 4. Upload to Telegram
Upload files using Telegram Bot API `sendDocument`:
```bash
# Upload debug APK
curl -F chat_id="${TELEGRAM_CHAT_ID}" \
     -F document=@android-app/android/app/build/outputs/apk/debug/app-debug.apk \
     -F caption="📱 Shalimer v<version> - Android Debug APK" \
     "https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendDocument"
```
*(For the pacman package, if >50MB, split into parts <=49MB using `split -b 48M -d -a 2` and upload each part).*
