// @ts-check
/**
 * node scripts/check-dist.mjs public|private
 *
 * public  (dist/public): runner only. No editor chunk or editor text, no
 *         private API path (/api/), no CSRF token or header, no tailnet host,
 *         no :8445. Loader + runner (embed/v1.js and every module it imports
 *         statically) is at most BUDGET_GZ bytes gzipped (a cold load from a
 *         tag tap on cellular).
 * private (dist/private): the editor chunk and the private API client are present.
 *
 * Both: embed/v1.js exists and re-exports one hashed bundle.
 * CI and the Pages deploy run "public"; scripts/deploy-private.ps1 runs "private".
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

export const BUDGET_GZ = 20 * 1024;

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const target = process.argv[2];
if (target !== "public" && target !== "private") {
  console.error('check-dist: say "public" or "private"');
  process.exit(2);
}
const DIST = join(ROOT, "dist", target);
if (!existsSync(DIST)) {
  console.error(`check-dist: ${relative(ROOT, DIST)} is missing; run npm run build:${target}`);
  process.exit(1);
}

/** @param {string} dir @returns {string[]} */
function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

const text = files(DIST)
  .filter((f) => /\.(html|js|css|map|json|txt|svg)$/.test(f))
  .map((f) => ({ file: relative(DIST, f).replaceAll("\\", "/"), body: readFileSync(f, "utf8") }));

const problems = [];

// The stable loader.
const loaderPath = join(DIST, "embed", "v1.js");
const loader = existsSync(loaderPath) ? readFileSync(loaderPath, "utf8") : "";
const entry = /from '\.\.\/(assets\/nfc-controls-[\w-]+\.js)'/.exec(loader)?.[1];
if (!entry) problems.push("embed/v1.js is missing or doesn't re-export assets/nfc-controls-<hash>.js");

/** Loader + everything the entry imports statically, gzipped. */
function staticGraphBytes(start) {
  const seen = new Set();
  const queue = [resolve(DIST, start)];
  let total = gzipSync(loader).length;
  while (queue.length) {
    const file = /** @type {string} */ (queue.shift());
    if (seen.has(file) || !existsSync(file)) continue;
    seen.add(file);
    const src = readFileSync(file, "utf8");
    total += gzipSync(src).length;
    // static imports only (import x from "./a.js" / export * from "./a.js"); import("...") is lazy
    for (const m of src.matchAll(
      /(?:^|[;\n}])\s*(?:import|export)\s*(?:[^"'()]*?\sfrom\s*)?["'](\.{1,2}\/[^"']+)["']/g,
    )) {
      queue.push(resolve(dirname(file), m[1]));
    }
  }
  return { total, files: [...seen].map((f) => relative(DIST, f).replaceAll("\\", "/")) };
}

if (target === "public") {
  const needles = [
    ["the editor chunk", /assets\/Editor-/],
    ["editor text", /How to write a tag on iPhone/],
    ["a private API path (/api/)", /\/api\//],
    ["the CSRF header", /X-Commons-Token/i],
    ["a CSRF token field", /csrfToken/],
    ["a tailnet host (.ts.net)", /\.ts\.net/],
    ["the private Commons port (:8445)", /:8445\b/],
  ];
  for (const [label, pattern] of needles) {
    const hits = text.filter(({ body }) => pattern.test(body)).map(({ file }) => file);
    if (hits.length) problems.push(`${label} in the public build:\n  ${hits.join("\n  ")}`);
  }
  if (files(DIST).some((f) => /Editor-[\w-]+\.js$/.test(f)))
    problems.push("an Editor chunk file is in the public build");
  if (entry) {
    const { total, files: graph } = staticGraphBytes(entry);
    const kb = (total / 1024).toFixed(1);
    if (total > BUDGET_GZ)
      problems.push(
        `loader + runner is ${kb} KB gzipped (budget ${BUDGET_GZ / 1024} KB): ${graph.join(", ")}`,
      );
    else
      console.log(`check-dist (public): loader + runner ${kb} KB gzipped (budget ${BUDGET_GZ / 1024} KB).`);
  }
} else {
  if (!files(DIST).some((f) => /Editor-[\w-]+\.js$/.test(f)))
    problems.push("the Editor chunk is missing from the private build");
  if (!text.some(({ body }) => body.includes("X-Commons-Token")))
    problems.push("the private API client is missing");
}

if (problems.length) {
  console.error(`check-dist (${target}) FAILED\n${problems.join("\n")}`);
  process.exit(1);
}
console.log(
  target === "public"
    ? `check-dist (public): ${text.length} files, runner only, no private traces.`
    : "check-dist (private): editor and private API client present.",
);
