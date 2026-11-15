#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Find workspace root containing app/ and backend/
let rootDir = path.resolve(__dirname, "../../..");
if (!fs.existsSync(path.join(rootDir, "backend/package.json"))) {
  rootDir = process.cwd();
}

function parseSemver(v) {
  const match = v.trim().replace(/^v/, "").match(/^(\d+)\.(\d+)\.(\d+)(.*)$/);
  if (!match) return null;
  return {
    major: parseInt(match[1], 10),
    minor: parseInt(match[2], 10),
    patch: parseInt(match[3], 10),
    prerelease: match[4] || "",
  };
}

function computeNewVersion(current, arg) {
  const parsed = parseSemver(current);
  if (!parsed) {
    throw new Error(`Cannot parse current version: ${current}`);
  }

  const type = (arg || "").trim().toLowerCase();

  if (type === "major") {
    return `${parsed.major + 1}.0.0`;
  }
  if (type === "minor") {
    return `${parsed.major}.${parsed.minor + 1}.0`;
  }
  if (type === "patch") {
    return `${parsed.major}.${parsed.minor}.${parsed.patch + 1}`;
  }

  // Delta version check (e.g. "0.1.0", "+0.1.0", "0.0.1")
  const deltaMatch = type.replace(/^\+/, "").match(/^(\d+)\.(\d+)\.(\d+)$/);
  if (deltaMatch) {
    const dMajor = parseInt(deltaMatch[1], 10);
    const dMinor = parseInt(deltaMatch[2], 10);
    const dPatch = parseInt(deltaMatch[3], 10);
    if (dMajor > 0) return `${parsed.major + dMajor}.0.0`;
    if (dMinor > 0) return `${parsed.major}.${parsed.minor + dMinor}.0`;
    if (dPatch > 0) return `${parsed.major}.${parsed.minor}.${parsed.patch + dPatch}`;
  }

  // Explicit version format (e.g. "0.7.0")
  if (parseSemver(type)) {
    return type.replace(/^v/, "");
  }

  throw new Error(`Invalid bump target: "${arg}". Expected "major", "minor", "patch", or a semver string (e.g. 0.7.0).`);
}

function main() {
  const args = process.argv.slice(2);
  const flags = new Set(args.filter((a) => a.startsWith("-")));
  const positional = args.filter((a) => !a.startsWith("-"));

  const isDryRun = flags.has("--dry-run");
  const skipBuild = flags.has("--skip-build");
  const skipTest = flags.has("--skip-test") || flags.has("-s");
  const shouldCommit = flags.has("--commit") || flags.has("-c");

  const appPkgPath = path.join(rootDir, "app/package.json");
  const backendPkgPath = path.join(rootDir, "backend/package.json");
  const appLockPath = path.join(rootDir, "app/package-lock.json");
  const binaryTestPath = path.join(rootDir, "backend/test/binary.test.ts");
  const readmePath = path.join(rootDir, "README.md");
  const androidPkgPath = path.join(rootDir, "android-app/package.json");
  const androidLockPath = path.join(rootDir, "android-app/package-lock.json");
  const androidGradlePath = path.join(rootDir, "android-app/android/app/build.gradle");

  if (!fs.existsSync(appPkgPath) || !fs.existsSync(backendPkgPath)) {
    console.error(`Error: Could not locate workspace files at ${rootDir}`);
    process.exit(1);
  }

  const appPkg = JSON.parse(fs.readFileSync(appPkgPath, "utf8"));
  const currentVersion = appPkg.version;
  const bumpArg = positional[0] || "patch";
  const newVersion = computeNewVersion(currentVersion, bumpArg);

  console.log(`Bumping version: ${currentVersion} -> ${newVersion} (${bumpArg})`);

  if (isDryRun) {
    console.log("[dry-run] Would update files:");
    console.log(`  - ${appPkgPath}`);
    console.log(`  - ${appLockPath}`);
    console.log(`  - ${backendPkgPath}`);
    console.log(`  - ${binaryTestPath}`);
    console.log(`  - ${readmePath}`);
    if (fs.existsSync(androidPkgPath)) {
      console.log(`  - ${androidPkgPath}`);
    }
    if (fs.existsSync(androidLockPath)) {
      console.log(`  - ${androidLockPath}`);
    }
    if (fs.existsSync(androidGradlePath)) {
      console.log(`  - ${androidGradlePath}`);
    }
    if (shouldCommit) {
      console.log(`[dry-run] Would create git commit: "chore: bump to ${newVersion}"`);
    }
    return;
  }

  // 1. app/package.json
  let appPkgRaw = fs.readFileSync(appPkgPath, "utf8");
  appPkgRaw = appPkgRaw.replace(
    `"version": "${currentVersion}"`,
    `"version": "${newVersion}"`
  );
  fs.writeFileSync(appPkgPath, appPkgRaw, "utf8");

  // 2. app/package-lock.json (replace top 2 occurrences for root and packages[""])
  if (fs.existsSync(appLockPath)) {
    let appLockRaw = fs.readFileSync(appLockPath, "utf8");
    let count = 0;
    appLockRaw = appLockRaw.replace(
      new RegExp(`"version": "${currentVersion}"`, "g"),
      (match) => {
        count++;
        return count <= 2 ? `"version": "${newVersion}"` : match;
      }
    );
    fs.writeFileSync(appLockPath, appLockRaw, "utf8");
  }

  // 3. backend/package.json
  let backendPkgRaw = fs.readFileSync(backendPkgPath, "utf8");
  backendPkgRaw = backendPkgRaw.replace(
    `"version": "${currentVersion}"`,
    `"version": "${newVersion}"`
  );
  fs.writeFileSync(backendPkgPath, backendPkgRaw, "utf8");

  // 4. backend/test/binary.test.ts
  if (fs.existsSync(binaryTestPath)) {
    let binaryTestRaw = fs.readFileSync(binaryTestPath, "utf8");
    binaryTestRaw = binaryTestRaw.replace(
      `expect(stdout.trim()).toBe("${currentVersion}");`,
      `expect(stdout.trim()).toBe("${newVersion}");`
    );
    fs.writeFileSync(binaryTestPath, binaryTestRaw, "utf8");
  }

  // 5. README.md
  if (fs.existsSync(readmePath)) {
    let readmeRaw = fs.readFileSync(readmePath, "utf8");
    readmeRaw = readmeRaw
      .replace(
        `shalimer-${currentVersion}.pkg.tar.zst`,
        `shalimer-${newVersion}.pkg.tar.zst`
      )
      .replace(
        `shalimer-bundled-${currentVersion}.pkg.tar.zst`,
        `shalimer-bundled-${newVersion}.pkg.tar.zst`
      )
      .replace(
        `shalimer_${currentVersion}_amd64.deb`,
        `shalimer_${newVersion}_amd64.deb`
      )
      .replace(
        `shalimer-bundled_${currentVersion}_amd64.deb`,
        `shalimer-bundled_${newVersion}_amd64.deb`
      );
    fs.writeFileSync(readmePath, readmeRaw, "utf8");
  }

  // 6. android-app/package.json
  if (fs.existsSync(androidPkgPath)) {
    let androidPkgRaw = fs.readFileSync(androidPkgPath, "utf8");
    androidPkgRaw = androidPkgRaw.replace(
      `"version": "${currentVersion}"`,
      `"version": "${newVersion}"`
    );
    fs.writeFileSync(androidPkgPath, androidPkgRaw, "utf8");
  }

  // 7. android-app/package-lock.json (replace top 2 occurrences for root and packages[""])
  if (fs.existsSync(androidLockPath)) {
    let androidLockRaw = fs.readFileSync(androidLockPath, "utf8");
    let count = 0;
    androidLockRaw = androidLockRaw.replace(
      new RegExp(`"version": "${currentVersion}"`, "g"),
      (match) => {
        count++;
        return count <= 2 ? `"version": "${newVersion}"` : match;
      }
    );
    fs.writeFileSync(androidLockPath, androidLockRaw, "utf8");
  }

  // 8. android-app/android/app/build.gradle
  if (fs.existsSync(androidGradlePath)) {
    let gradleRaw = fs.readFileSync(androidGradlePath, "utf8");
    gradleRaw = gradleRaw.replace(/(\bversionCode\s+)(\d+)/, (match, prefix, code) => {
      const nextCode = parseInt(code, 10) + 1;
      return `${prefix}${nextCode}`;
    });
    gradleRaw = gradleRaw.replace(/(\bversionName\s+)"[^"]+"/, `$1"${newVersion}"`);
    fs.writeFileSync(androidGradlePath, gradleRaw, "utf8");
  }

  console.log("✓ Updated version in package and test files.");

  // Build standalone binary, frontend assets, and sync android app
  if (!skipBuild) {
    console.log("Building backend binary...");
    execSync("bun run build", { cwd: path.join(rootDir, "backend"), stdio: "inherit" });

    console.log("Building renderer and styles...");
    execSync("npm run build", { cwd: path.join(rootDir, "app"), stdio: "inherit" });

    if (fs.existsSync(path.join(rootDir, "android-app"))) {
      console.log("Syncing android app assets and capacitor...");
      execSync("npm run sync", { cwd: path.join(rootDir, "android-app"), stdio: "inherit" });
    }
  }

  // Verify tests
  if (!skipTest) {
    console.log("Running backend tests...");
    execSync("bun test", { cwd: path.join(rootDir, "backend"), stdio: "inherit" });

    console.log("Running app checks and tests...");
    execSync("npm run check", { cwd: path.join(rootDir, "app"), stdio: "inherit" });
    execSync("npm test", { cwd: path.join(rootDir, "app"), stdio: "inherit" });
  }

  // Git commit
  if (shouldCommit) {
    console.log(`Committing version bump to ${newVersion}...`);
    const filesToStage = [
      readmePath,
      appPkgPath,
      appLockPath,
      backendPkgPath,
      binaryTestPath,
      androidPkgPath,
      androidLockPath,
      androidGradlePath,
    ].filter((f) => fs.existsSync(f));

    execSync(
      `git add ${filesToStage.map((f) => `"${f}"`).join(" ")}`,
      { cwd: rootDir, stdio: "inherit" }
    );
    execSync(`git commit -m "chore: bump to ${newVersion}"`, {
      cwd: rootDir,
      stdio: "inherit",
    });
    console.log(`✓ Created git commit: "chore: bump to ${newVersion}"`);
  }

  console.log(`\nVersion successfully bumped to ${newVersion}!`);
}

main();
