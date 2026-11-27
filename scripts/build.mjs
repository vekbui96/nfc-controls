// @ts-check
/**
 * node scripts/build.mjs public|private
 *
 * Builds one target into dist/<target>/ (sets NFC_TARGET for Vite, so it works
 * the same from PowerShell, cmd and CI). Never run builds from Git Bash.
 */
import { spawnSync } from "node:child_process";

const target = process.argv[2] ?? "public";
if (target !== "public" && target !== "private") {
  console.error(`build: target must be "public" or "private" (got ${JSON.stringify(target)})`);
  process.exit(2);
}
const sync = spawnSync(process.execPath, ["scripts/sync-tokens.mjs"], { stdio: "inherit" });
if (sync.status !== 0) process.exit(sync.status ?? 1);
const vite = spawnSync(process.execPath, ["node_modules/vite/bin/vite.js", "build"], {
  stdio: "inherit",
  env: { ...process.env, NFC_TARGET: target },
});
process.exit(vite.status ?? 1);
