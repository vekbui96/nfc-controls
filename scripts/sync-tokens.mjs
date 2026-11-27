#!/usr/bin/env node
/**
 * Copy the Commons design tokens into vendor/commons/ for the STANDALONE page
 * (embedded, the host's own tokens apply through the shadow boundary).
 *
 *   source: D:\projects\commons\src\styles\  (override with COMMONS_STYLES_DIR)   READ ONLY, never written
 *   copies: tokens.css, tokens-fonts.css, fonts/*  ->  vendor/commons/
 *   writes: vendor/commons/SOURCE.json  { commit, files: { name: sha256 } }
 *
 * Runs before every build (scripts/build.mjs). Writes only when something changed, so a build is a no-op for git.
 * If the Commons checkout is missing (another machine), it keeps the committed copy and exits 0.
 * `--check` compares only and exits 1 when the copy is out of date (used by test/tokens.test.ts as a warning).
 */
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const dest = resolve(here, "..", "vendor", "commons");
const src = process.env.COMMONS_STYLES_DIR || "D:\\projects\\commons\\src\\styles";
const check = process.argv.includes("--check");

const sha = (buf) => createHash("sha256").update(buf).digest("hex");

export function listSource(dir) {
  const files = ["tokens.css", "tokens-fonts.css"];
  const fontDir = join(dir, "fonts");
  if (existsSync(fontDir)) for (const f of readdirSync(fontDir).sort()) files.push("fonts/" + f);
  return files;
}

function main() {
  if (!existsSync(join(src, "tokens.css"))) {
    console.log("sync-tokens: " + src + " not found; keeping the committed copy in vendor/commons");
    return 0;
  }
  const files = listSource(src);
  const want = {};
  for (const f of files) want[f] = sha(readFileSync(join(src, f)));
  let commit = "unknown";
  try {
    commit = execFileSync("git", ["-C", src, "rev-parse", "HEAD"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    // not a git checkout: keep "unknown"
  }
  const srcFile = join(dest, "SOURCE.json");
  let have = { files: {} };
  try {
    have = JSON.parse(readFileSync(srcFile, "utf8"));
  } catch {
    // first sync
  }
  const stale = files.filter((f) => have.files?.[f] !== want[f] || !existsSync(join(dest, f)));
  const extra = Object.keys(have.files || {}).filter((f) => !(f in want));
  if (check) {
    if (stale.length || extra.length) {
      console.log("sync-tokens: vendor/commons is out of date: " + [...stale, ...extra].join(", "));
      return 1;
    }
    console.log("sync-tokens: vendor/commons matches " + src);
    return 0;
  }
  if (!stale.length && !extra.length) {
    console.log("sync-tokens: up to date");
    return 0;
  }
  mkdirSync(join(dest, "fonts"), { recursive: true });
  for (const f of stale) writeFileSync(join(dest, f), readFileSync(join(src, f)));
  const out = { source: "commons/src/styles", commit, files: want };
  writeFileSync(srcFile, JSON.stringify(out, null, 2) + "\n");
  console.log("sync-tokens: copied " + stale.length + " file(s) from commons " + commit.slice(0, 7));
  return 0;
}

process.exitCode = main();
