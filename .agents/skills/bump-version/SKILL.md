---
name: bump-version
description: >-
  Bump the version of this project (major, minor, or patch) across backend, app, and android
  packages, compiled binaries, test assertions, and documentation. Supports an optional --commit
  flag to automatically create the release git commit. Use whenever invoked via
  "/bump-version [major|minor|patch] [--commit]", "/bump", "bump version", or when updating release versions.
---

# Bump Version (`/bump-version`)

This skill automates and documents the process of bumping the version for the Shalimer project.
The Electron frontend (`app/`), Bun backend (`backend/`), and Android app (`android-app/`) share synchronized semver numbers.

> [!TIP]
> To package distribution artifacts (Arch Linux pacman `.pkg.tar.zst` and Android debug APK) and upload them to Telegram, use the [`/publish-release`](../publish-release/SKILL.md) skill.

## Quick Execution

Run the workspace bump script from the repository root:

```bash
# Bump patch (default: 0.8.1 -> 0.8.2)
node .agents/skills/bump-version/scripts/bump.js patch

# Bump minor with automatic git commit
node .agents/skills/bump-version/scripts/bump.js minor --commit

# Bump major (0.8.1 -> 1.0.0)
node .agents/skills/bump-version/scripts/bump.js major

# Bump to a specific version or delta
node .agents/skills/bump-version/scripts/bump.js 0.9.0
node .agents/skills/bump-version/scripts/bump.js 0.1.0

# Preview changes without modifying files
node .agents/skills/bump-version/scripts/bump.js minor --commit --dry-run
```

Available flags:
- `--commit` (or `-c`): Automatically stage bumped files and create `chore: bump to <new_version>` git commit.
- `--dry-run`: Preview planned file modifications and commit message without writing.
- `--skip-build`: Update version strings in files without compiling binaries or assets.
- `--skip-test` (or `-s`): Skip running backend and app test suites.

---

## Step-by-Step Procedure

When executing manually or verifying the steps:

### 1. Calculate Target Version
Inspect the current version in [`app/package.json`](../../../app/package.json) (e.g. `0.8.1`).
- **major**: increment major, reset minor and patch to 0 (`1.0.0`)
- **minor**: increment minor, reset patch to 0 (`0.9.0`)
- **patch**: increment patch (`0.8.2`)

### 2. Update Version in Files
Update the version string in the following files:

1. **[`app/package.json`](../../../app/package.json)**
   Update `"version": "<new_version>"`

2. **[`app/package-lock.json`](../../../app/package-lock.json)**
   Update `"version": "<new_version>"` in root and in `packages[""]`.
   > [!NOTE]
   > Avoid full `npm install` runs that touch optional lockfile dependencies. Only update the top-level package version fields.

3. **[`backend/package.json`](../../../backend/package.json)**
   Update `"version": "<new_version>"`

4. **[`backend/test/binary.test.ts`](../../../backend/test/binary.test.ts)**
   Update the `--version` test assertion:
   ```ts
   expect(stdout.trim()).toBe("<new_version>");
   ```

5. **[`README.md`](../../../README.md)**
   Update the Arch pacman and Ubuntu deb artifact installation commands under packaging:
   ```sh
   sudo pacman -U app/dist/shalimer-<new_version>.pkg.tar.zst
   # Or for the bundled variant:
   sudo pacman -U app/dist/shalimer-bundled-<new_version>.pkg.tar.zst
   ```
   and:
   ```sh
   sudo dpkg -i app/dist/shalimer_<new_version>_amd64.deb
   # Or for the bundled variant:
   sudo dpkg -i app/dist/shalimer-bundled_<new_version>_amd64.deb
   ```

6. **[`android-app/package.json`](../../../android-app/package.json)**
   Update `"version": "<new_version>"`

7. **[`android-app/package-lock.json`](../../../android-app/package-lock.json)**
   Update `"version": "<new_version>"` in root and in `packages[""]`.

8. **[`android-app/android/app/build.gradle`](../../../android-app/android/app/build.gradle)**
   Update `versionName` to `"<new_version>"` and increment `versionCode` by 1.

### 3. Rebuild Standalone Binary, Frontend Assets, and Sync Android
The backend binary embeds `package.json` version at compile time. Rebuild it so binary tests pass, build Electron assets, and sync Android Capacitor assets:

```bash
cd backend && bun run build
cd ../app && npm run build
cd ../android-app && npm run sync
```

### 4. Run Verification Suite
Ensure all backend and client test suites pass:

```bash
# Backend checks
cd backend && bun test
cd backend && bun run typecheck
cd backend && bun run lint

# App checks
cd app && npm run check
cd app && npm test
```

### 5. Git Commit Convention
Commit the version bump following the repository's convention:

```bash
git commit -am "chore: bump to <new_version>"
```
