#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Find workspace root containing app/ and backend/
let rootDir = path.resolve(__dirname, "../../..");
if (!fs.existsSync(path.join(rootDir, "backend/package.json"))) {
  rootDir = process.cwd();
}

function loadEnvFiles(root) {
  const envCandidates = [
    path.join(root, ".env"),
    path.join(process.env.HOME || "", ".config/shalimer/release.env"),
  ];

  for (const envPath of envCandidates) {
    if (!fs.existsSync(envPath)) continue;
    try {
      const content = fs.readFileSync(envPath, "utf8");
      for (const line of content.split("\n")) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        const eqIdx = trimmed.indexOf("=");
        if (eqIdx !== -1) {
          const key = trimmed.slice(0, eqIdx).trim();
          let val = trimmed.slice(eqIdx + 1).trim();
          if (
            (val.startsWith('"') && val.endsWith('"')) ||
            (val.startsWith("'") && val.endsWith("'"))
          ) {
            val = val.slice(1, -1);
          }
          if (process.env[key] === undefined) {
            process.env[key] = val;
          }
        }
      }
    } catch {
      // Ignore unreadable env files
    }
  }
}

async function sendSingleDocument(filePath, fileName, botToken, chatId, caption, apiBaseUrl) {
  const form = new FormData();
  form.append("chat_id", chatId);
  const blob = await fs.openAsBlob(filePath);
  form.append("document", blob, fileName);
  if (caption) {
    form.append("caption", caption);
  }

  const url = `${apiBaseUrl.replace(/\/+$/, "")}/bot${botToken}/sendDocument`;
  const res = await fetch(url, {
    method: "POST",
    body: form,
  });

  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`Telegram API responded with HTTP ${res.status}: ${text}`);
  }

  if (!res.ok || !json.ok) {
    throw new Error(
      `Telegram API error (${json.error_code || res.status}): ${json.description || text}`
    );
  }

  return json;
}

async function uploadArtifact(filePath, customName, botToken, chatId, caption, apiBaseUrl) {
  const uploadName = customName || path.basename(filePath);
  const stats = fs.statSync(filePath);
  const MAX_TELEGRAM_SIZE = 49 * 1024 * 1024; // 49 MB safe limit for api.telegram.org

  if (stats.size > MAX_TELEGRAM_SIZE && apiBaseUrl === "https://api.telegram.org") {
    const sizeMb = (stats.size / 1024 / 1024).toFixed(1);
    console.log(
      `📦 ${uploadName} (${sizeMb} MB) exceeds Telegram public bot API limit (50 MB).`
    );
    console.log("   Splitting into parts under 49 MB...");

    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "shalimer-tg-"));
    try {
      execSync(
        `split -b 48M -d -a 2 "${filePath}" "${path.join(tempDir, uploadName)}.part"`
      );
      const parts = fs
        .readdirSync(tempDir)
        .filter((f) => f.startsWith(uploadName + ".part"))
        .sort();

      console.log(`   Uploading ${parts.length} parts to Telegram...`);
      for (let i = 0; i < parts.length; i++) {
        const partFile = parts[i];
        const partPath = path.join(tempDir, partFile);
        const partCaption = [
          caption,
          `Part ${i + 1} of ${parts.length} (${(
            fs.statSync(partPath).size /
            1024 /
            1024
          ).toFixed(1)} MB)`,
          `Recombine with: cat ${uploadName}.part* > ${uploadName}`,
        ]
          .filter(Boolean)
          .join("\n");

        console.log(`   -> Uploading part ${i + 1}/${parts.length} (${partFile})...`);
        await sendSingleDocument(
          partPath,
          partFile,
          botToken,
          chatId,
          partCaption,
          apiBaseUrl
        );
      }
      console.log(`✓ Successfully uploaded ${parts.length} parts for ${uploadName}.`);
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
    return;
  }

  console.log(`   -> Uploading ${uploadName} (${(stats.size / 1024 / 1024).toFixed(1)} MB)...`);
  await sendSingleDocument(filePath, uploadName, botToken, chatId, caption, apiBaseUrl);
  console.log(`✓ Successfully uploaded ${uploadName} to Telegram.`);
}

async function main() {
  loadEnvFiles(rootDir);

  const args = process.argv.slice(2);
  const flags = new Set(args.filter((a) => a.startsWith("-")));

  const isDryRun = flags.has("--dry-run");
  const uploadOnly = flags.has("--upload-only") || flags.has("--skip-build");
  const buildOnly = flags.has("--build-only") || flags.has("--skip-upload");
  const skipPacman = flags.has("--skip-pacman");
  const skipDeb = flags.has("--skip-deb");
  const skipApk = flags.has("--skip-apk");

  const appPkgPath = path.join(rootDir, "app/package.json");
  if (!fs.existsSync(appPkgPath)) {
    console.error(`Error: Could not locate app/package.json at ${rootDir}`);
    process.exit(1);
  }

  const appPkg = JSON.parse(fs.readFileSync(appPkgPath, "utf8"));
  const version = appPkg.version;

  const telegramBotToken = process.env.TELEGRAM_BOT_TOKEN;
  const telegramChatId = process.env.TELEGRAM_CHAT_ID;
  const telegramApiUrl = process.env.TELEGRAM_API_URL || "https://api.telegram.org";

  const pacmanArtifact = path.join(rootDir, `app/dist/shalimer-${version}.pkg.tar.zst`);
  const debArtifact = path.join(rootDir, `app/dist/shalimer_${version}_amd64.deb`);
  const apkArtifact = path.join(
    rootDir,
    "android-app/android/app/build/outputs/apk/debug/app-debug.apk"
  );

  console.log(`Publishing release v${version} to Telegram channel ${telegramChatId || "(TELEGRAM_CHAT_ID not set)"}...`);

  if (isDryRun) {
    console.log("[dry-run] Planned actions:");
    if (!uploadOnly) {
      console.log("  - Build actions:");
      if (!skipPacman) {
        console.log(`    • npm run dist:pacman in app/ (target: app/dist/shalimer-${version}.pkg.tar.zst)`);
      }
      if (!skipDeb) {
        console.log(`    • npm run dist:deb in app/ (target: app/dist/shalimer_${version}_amd64.deb)`);
      }
      if (!skipApk) {
        console.log(`    • npm run build:apk in android-app/ (target: android-app/android/app/build/outputs/apk/debug/app-debug.apk)`);
      }
    }
    if (!buildOnly) {
      console.log(`  - Telegram upload actions to channel ${telegramChatId || "(TELEGRAM_CHAT_ID not set)"}:`);
      if (!skipPacman) {
        console.log(`    • Document: shalimer-${version}.pkg.tar.zst (auto-chunked if >50MB)`);
      }
      if (!skipDeb) {
        console.log(`    • Document: shalimer_${version}_amd64.deb (auto-chunked if >50MB)`);
      }
      if (!skipApk) {
        console.log(`    • Document: shalimer-${version}-debug.apk`);
      }
      if (!telegramBotToken) {
        console.log("    [warning] TELEGRAM_BOT_TOKEN is not set in .env, ~/.config/shalimer/release.env, or environment.");
      }
      if (!telegramChatId) {
        console.log("    [warning] TELEGRAM_CHAT_ID is not set in .env, ~/.config/shalimer/release.env, or environment.");
      }
    }
    return;
  }

  // 1. Build distribution artifacts
  if (!uploadOnly) {
    if (!skipPacman) {
      console.log("\n📦 Packaging Arch Linux pacman (.pkg.tar.zst)...");
      execSync("npm run dist:pacman", { cwd: path.join(rootDir, "app"), stdio: "inherit" });
    }

    if (!skipDeb) {
      console.log("\n📦 Packaging Ubuntu / Debian deb (.deb)...");
      execSync("npm run dist:deb", { cwd: path.join(rootDir, "app"), stdio: "inherit" });
    }

    if (!skipApk && fs.existsSync(path.join(rootDir, "android-app"))) {
      console.log("\n📱 Building Android debug APK...");
      execSync("npm run build:apk", { cwd: path.join(rootDir, "android-app"), stdio: "inherit" });
    }
  }

  // 2. Upload to Telegram
  if (!buildOnly) {
    console.log("\n🚀 Uploading release artifacts to Telegram...");

    const missing = [
      !telegramBotToken && "TELEGRAM_BOT_TOKEN",
      !telegramChatId && "TELEGRAM_CHAT_ID",
    ].filter(Boolean);
    if (missing.length > 0) {
      console.error(`\n❌ Error: ${missing.join(" and ")} ${missing.length > 1 ? "are" : "is"} not set.`);
      console.error("   To upload release packages to Telegram, set TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID in:");
      console.error("   1. .env in project root (see .env.example)");
      console.error("   2. ~/.config/shalimer/release.env");
      console.error("   3. Or shell environment: export TELEGRAM_BOT_TOKEN=\"...\" TELEGRAM_CHAT_ID=\"...\"\n");
      process.exit(1);
    }

    const artifactsToUpload = [];

    if (!skipPacman) {
      if (fs.existsSync(pacmanArtifact)) {
        artifactsToUpload.push({
          path: pacmanArtifact,
          name: `shalimer-${version}.pkg.tar.zst`,
          caption: `📦 Shalimer v${version} - Arch Linux package (.pkg.tar.zst)`,
        });
      } else {
        console.warn(`⚠️  Warning: Pacman artifact not found at ${pacmanArtifact}`);
      }
    }

    if (!skipDeb) {
      if (fs.existsSync(debArtifact)) {
        artifactsToUpload.push({
          path: debArtifact,
          name: `shalimer_${version}_amd64.deb`,
          caption: `📦 Shalimer v${version} - Ubuntu / Debian package (.deb)`,
        });
      } else {
        console.warn(`⚠️  Warning: Deb artifact not found at ${debArtifact}`);
      }
    }

    if (!skipApk) {
      if (fs.existsSync(apkArtifact)) {
        artifactsToUpload.push({
          path: apkArtifact,
          name: `shalimer-${version}-debug.apk`,
          caption: `📱 Shalimer v${version} - Android Debug APK`,
        });
      } else {
        console.warn(`⚠️  Warning: APK artifact not found at ${apkArtifact}`);
      }
    }

    if (artifactsToUpload.length === 0) {
      console.error("❌ No artifacts available to upload. Build them first or run without --skip flags.");
      process.exit(1);
    }

    for (const artifact of artifactsToUpload) {
      await uploadArtifact(
        artifact.path,
        artifact.name,
        telegramBotToken,
        telegramChatId,
        artifact.caption,
        telegramApiUrl
      );
    }

    console.log(`\n🎉 Successfully published release v${version} to Telegram channel ${telegramChatId}!`);
  } else {
    console.log(`\n✓ Distribution packages for v${version} built successfully.`);
  }
}

main().catch((err) => {
  console.error("\n❌ Error during release publishing:", err.message);
  process.exit(1);
});
