// @ts-check
/**
 * The e2e test server (Playwright starts it). Fake ids and keys only.
 *
 *   /harness.html            a host page: mounts <nfc-controls> with the options in the hash (JSON)
 *   /nfc/...                 dist/private (the editor build, as on :8445/nfc/)
 *   /nfc-controls/...        dist/public  (the runner build, as on Pages)
 *   /vendor/...              the design system's dist/ (commons theme + fonts, standing in for the host's)
 *   /gw/public/v1/nfc/t/:id  the fake public gateway; behaviour is chosen by the tag id (SCENARIOS)
 *   /backup/nfc-public.json  the fake static backup copy
 *   /api/session, /api/apps/nfc-controls/...  the fake private API (in memory; POST /__reset clears it)
 */
import { createCipheriv, createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const PORT = Number(process.env.E2E_PORT ?? 4319);
export const KEY = "demoKEY_demoKEY_demoKEY1";
const LATENCY_MS = 150;

const OPEN = { type: "open_url", params: { url: "https://example.com/menu", label: "Open the menu" } };
const LOG = { type: "log", params: { label: "Fed the cat" } };
const NOTE = {
  type: "note",
  params: {
    title: "Wi-Fi",
    text: "Network: demo-guest\nPassword: demo-pass-1234",
    items: ["Router is under the desk", "Ask if it drops"],
  },
};

/** id -> { get, run }: what the fake gateway does for that tag. */
const SCENARIOS = {
  demolog00001: { tag: { name: "Fed the cat", action: LOG } },
  demolog00002: { tag: { name: "Fed the cat", action: LOG }, runDelay: 60000 },
  demolog00003: { tag: { name: "Fed the cat", action: LOG }, runStatus: 429 },
  demoopen0001: { tag: { name: "Kitchen menu", action: OPEN } },
  demonote0001: { tag: { name: "Guest Wi-Fi", action: NOTE } },
  demodown0001: { down: true },
  demodown0002: { down: true, backup: { name: "Kitchen menu", action: OPEN } },
  demoslow0001: { tag: { name: "Slow", action: LOG }, getDelay: 60000 },
};

const TYPES = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".woff2": "font/woff2",
  ".svg": "image/svg+xml",
};

function send(res, status, body, headers = {}) {
  res.writeHead(status, { "Cache-Control": "no-store", ...headers });
  res.end(body);
}

function sendJson(res, status, body) {
  send(res, status, JSON.stringify(body), {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
  });
}

function sendFile(res, file) {
  if (!existsSync(file) || !statSync(file).isFile()) return send(res, 404, "not found");
  send(res, 200, readFileSync(file), { "Content-Type": TYPES[extname(file)] ?? "application/octet-stream" });
}

const later = (ms) => new Promise((r) => setTimeout(r, ms));

const HARNESS = `<!doctype html>
<html lang="en"><head><meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<title>Host</title>
<link rel="stylesheet" href="/vendor/fonts/commons.css" />
<link rel="stylesheet" href="/vendor/tokens.css" />
<link rel="stylesheet" href="/vendor/themes/commons.css" />
<style>
  html, body { margin: 0; height: 100%; background: var(--bg); color: var(--text); font-family: var(--font-sans); }
  .top { max-width: 42.5rem; margin: 0 auto; padding: var(--space-3) var(--space-4); color: var(--accent); }
  #host { box-sizing: border-box; max-width: 42.5rem; margin: 0 auto; padding: 0 var(--space-4) var(--space-6); min-height: calc(100dvh - 3rem); display: flex; flex-direction: column; }
  #host > * { flex: 1; }
</style></head>
<body><div class="top">← Commons</div><div id="host"></div>
<script type="module">
  window.__events = [];
  for (const n of ["ready", "run", "title", "error"]) document.addEventListener("nfc-controls:" + n, (e) => window.__events.push([n, e.detail]));
  const opts = JSON.parse(decodeURIComponent(location.hash.slice(1) || "{}"));
  const loader = opts.mode === "editor" ? "/nfc/embed/v1.js" : "/nfc-controls/embed/v1.js";
  const m = await import(loader + "?t=" + Math.floor(Date.now() / 60000));
  if (opts.preload) m.preload(opts);
  m.mount(document.getElementById("host"), { ...opts, embedded: true });
  window.__mounted = true;
</script></body></html>`;

// ---------------------------------------------------------------- fake private API

const LINK_BASE = "https://vekbui96.github.io/commons/#/t/";
function seed() {
  return new Map(
    [
      {
        id: "demo00000002",
        name: "Front door: guest Wi-Fi",
        action: NOTE,
        runCount: 14,
        at: "2026-11-27T08:14:00.000Z",
      },
      { id: "demo00000003", name: "Fed the cat", action: LOG, runCount: 41, at: "2026-11-27T07:02:00.000Z" },
      {
        id: "demo00000004",
        name: "Kitchen menu",
        action: OPEN,
        runCount: 3,
        at: "2026-11-26T19:40:00.000Z",
        enabled: false,
      },
    ].map((t, i) => [
      t.id,
      {
        id: t.id,
        name: t.name,
        enabled: t.enabled ?? true,
        action: t.action,
        notes: "",
        public: true,
        publicLink: `${LINK_BASE}${t.id}?k=demoKEY_demoKEY_demoKE${i}x`,
        inBackup: t.action.type !== "log" && (t.enabled ?? true),
        revision: 1,
        runCount: t.runCount,
        count: t.action.type === "log" ? t.runCount - 2 : 0,
        lastRun: { id: i + 1, at: t.at, ok: true, via: "public", message: "Logged", ms: 3 },
        runs: Array.from({ length: Math.min(t.runCount, 6) }, (_, n) => ({
          id: 100 + n,
          at: new Date(Date.parse(t.at) - n * 3600_000).toISOString(),
          ok: n !== 3,
          via: n === 4 ? "editor" : "public",
          message: n === 3 ? "Rate limited" : "Logged",
          ms: 3,
        })),
      },
    ]),
  );
}
let store = seed();
let nextId = 10;

async function readBody(req) {
  let s = "";
  for await (const c of req) s += c;
  try {
    return s ? JSON.parse(s) : {};
  } catch {
    return {};
  }
}

function view(t) {
  const { runs, ...rest } = t;
  return rest;
}

function row(t) {
  const { runs, notes, ...rest } = t;
  return rest;
}

async function privateApi(req, res, path) {
  await later(LATENCY_MS);
  if (path === "/api/session")
    return sendJson(res, 200, { ok: true, login: "demo@example.com", csrfToken: "demo-token" });
  const p = path.replace("/api/apps/nfc-controls/", "");
  if (req.method !== "GET" && req.headers["x-commons-token"] !== "demo-token")
    return sendJson(res, 403, { ok: false, error: "csrf_token_invalid" });
  const body = req.method === "GET" ? {} : await readBody(req);
  if (p === "status" && req.method === "GET") {
    return sendJson(res, 200, {
      ok: true,
      gateway: {},
      backup: {
        configured: true,
        dirty: false,
        tags: 1,
        publishedAt: "2026-11-27T08:20:00.000Z",
        lastError: null,
      },
    });
  }
  if (p === "tags" && req.method === "GET")
    return sendJson(res, 200, {
      ok: true,
      tags: [...store.values()].map(row).sort((a, b) => a.name.localeCompare(b.name)),
    });
  if (p === "tags" && req.method === "POST") {
    const id = `demo0000${String(nextId++).padStart(4, "0")}`;
    const t = {
      id,
      name: body.name,
      enabled: true,
      notes: "",
      action: body.action,
      public: true,
      publicLink: `${LINK_BASE}${id}?k=demoKEY_demoKEY_newnew01`,
      inBackup: body.action?.type !== "log",
      revision: 1,
      runCount: 0,
      count: 0,
      lastRun: null,
      runs: [],
    };
    store.set(id, t);
    return sendJson(res, 201, { ok: true, tag: view(t) });
  }
  const m = /^tags\/([a-z0-9-]+)(\/[a-z/]+)?/.exec(p);
  const t = m && store.get(m[1]);
  if (!t) return sendJson(res, 404, { ok: false, error: "tag_not_found" });
  const rest = m[2] ?? "";
  if (req.method === "GET" && rest === "") return sendJson(res, 200, { ok: true, tag: view(t) });
  if (req.method === "GET" && rest === "/runs")
    return sendJson(res, 200, { ok: true, runs: t.runs, nextBefore: null });
  if (req.method === "POST" && rest === "/reset") {
    Object.assign(t, { count: 0, revision: t.revision + 1 });
    return sendJson(res, 200, { ok: true, tag: view(t) });
  }
  if (req.method === "POST" && rest === "/public/rotate") {
    t.publicLink = `${LINK_BASE}${t.id}?k=demoKEY_rotated_rotated1`;
    return sendJson(res, 200, { ok: true, tag: view(t) });
  }
  if (req.method === "PUT" && rest === "") {
    Object.assign(t, {
      name: body.name,
      action: body.action,
      enabled: body.enabled,
      revision: t.revision + 1,
    });
    return sendJson(res, 200, { ok: true, tag: view(t) });
  }
  if (req.method === "DELETE" && rest === "") {
    store.delete(t.id);
    return sendJson(res, 200, { ok: true });
  }
  return sendJson(res, 404, { ok: false, error: "not_found" });
}

// ---------------------------------------------------------------- fake gateway

async function gateway(req, res, id, isRun) {
  if (req.method === "OPTIONS") {
    return send(res, 204, "", {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST",
      "Access-Control-Allow-Headers": "Content-Type, X-Tag-Key, Idempotency-Key",
    });
  }
  const s = SCENARIOS[id];
  await later(LATENCY_MS + (s && !isRun ? (s.getDelay ?? 0) : 0) + (s && isRun ? (s.runDelay ?? 0) : 0));
  if (s?.down) return sendJson(res, 502, {});
  if (!s || req.headers["x-tag-key"] !== KEY)
    return sendJson(res, 404, { ok: false, error: "tag_unavailable" });
  if (!isRun) return sendJson(res, 200, { ok: true, tag: { id, ...s.tag } });
  if (s.runStatus === 429) return sendJson(res, 429, { ok: false, error: "rate_limited", retryAfter: 40 });
  return sendJson(res, 200, { ok: true, run: { at: new Date().toISOString(), ok: true, message: "Logged" } });
}

/** The encrypted backup copy, made as the contract says (lookup, AES-256-GCM, content-derived iv). */
function backup(res) {
  const tags = {};
  for (const [id, s] of Object.entries(SCENARIOS)) {
    if (!s.backup) continue;
    const plain = Buffer.from(JSON.stringify({ id, ...s.backup }));
    const aesKey = createHash("sha256").update(`commons-nfc-backup/v1/key\n${id}\n${KEY}`).digest();
    const iv = createHash("sha256")
      .update(Buffer.concat([aesKey, plain]))
      .digest()
      .subarray(0, 12);
    const cipher = createCipheriv("aes-256-gcm", aesKey, iv);
    const data = Buffer.concat([cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
    const lookup = createHash("sha256").update(`commons-nfc-backup/v1/lookup\n${id}\n${KEY}`).digest("hex");
    tags[lookup] = { iv: iv.toString("base64url"), data: data.toString("base64url") };
  }
  sendJson(res, 200, { version: 1, tags });
}

// ---------------------------------------------------------------- routing

createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://localhost:${PORT}`);
  const path = decodeURIComponent(url.pathname);
  try {
    if (path === "/harness.html") return send(res, 200, HARNESS, { "Content-Type": "text/html" });
    if (path === "/__reset" && req.method === "POST") {
      store = seed();
      nextId = 10;
      return send(res, 204, "");
    }
    const gw = /^\/gw\/public\/v1\/nfc\/t\/([a-z0-9-]+)(\/run)?$/.exec(path);
    if (gw) return gateway(req, res, gw[1], !!gw[2]);
    if (path === "/backup/nfc-public.json") {
      await later(LATENCY_MS);
      return backup(res);
    }
    if (path === "/api/session" || path.startsWith("/api/apps/nfc-controls/"))
      return privateApi(req, res, path);
    const mounts = [
      ["/nfc-controls/", join(ROOT, "dist", "public")],
      ["/nfc/", join(ROOT, "dist", "private")],
      ["/vendor/", join(ROOT, "node_modules", "@vekbui96", "design-system", "dist")],
    ];
    for (const [prefix, dir] of mounts) {
      if (path.startsWith(prefix)) {
        const rel = normalize(path.slice(prefix.length) || "index.html");
        if (rel.startsWith("..")) return send(res, 400, "bad path");
        return sendFile(res, join(dir, rel));
      }
    }
    send(res, 404, "not found");
  } catch (err) {
    send(res, 500, String(err));
  }
}).listen(PORT, "127.0.0.1", () => console.log(`e2e server on http://127.0.0.1:${PORT}`));
