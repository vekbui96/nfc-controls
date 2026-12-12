import type { Action } from "../src/types";

/** Fake ids and keys only (never real ones). */
export const DEMO_ID = "demo00000001";
export const DEMO_KEY = "demoKEY_demoKEY_demoKEY1"; // 24 chars
export const GATEWAY = "https://gateway.test/public/v1";

export interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string | null;
  keepalive: boolean;
}

export type Handler = (
  call: Call,
) => { status: number; body?: unknown; raw?: string; headers?: Record<string, string> } | "network";

export function json(status: number, body: unknown) {
  return { status, body };
}

/** A fetch that records calls and answers from a handler. */
export function fakeFetch(handler: Handler) {
  const calls: Call[] = [];
  const f = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const headers: Record<string, string> = {};
    new Headers(init.headers).forEach((v, k) => (headers[k.toLowerCase()] = v));
    const call: Call = {
      url: String(input),
      method: (init.method ?? "GET").toUpperCase(),
      headers,
      body: typeof init.body === "string" ? init.body : null,
      keepalive: init.keepalive === true,
    };
    calls.push(call);
    const answer = handler(call);
    if (answer === "network") throw new TypeError("Failed to fetch");
    // raw: a non-JSON answer (e.g. Cloudflare's HTML error page in front of the gateway).
    if (answer.raw !== undefined)
      return new Response(answer.raw, {
        status: answer.status,
        headers: { "Content-Type": "text/html", ...answer.headers },
      });
    return new Response(answer.body === undefined ? null : JSON.stringify(answer.body), {
      status: answer.status,
      headers: { "Content-Type": "application/json", ...answer.headers },
    });
  }) as typeof fetch;
  return { fetch: f, calls };
}

export function publicTag(action: Action, name = "Demo tag") {
  return { ok: true, tag: { id: DEMO_ID, name, action } };
}

export const OPEN: Action = {
  type: "open_url",
  params: { url: "https://example.com/menu", label: "Open the menu" },
};
export const SHORTCUT: Action = {
  type: "open_url",
  params: { url: "shortcuts://run-shortcut?name=Lights", label: "" },
};
export const LOG: Action = { type: "log", params: { label: "Fed the cat" } };
export const NOTE: Action = {
  type: "note",
  params: { title: "Wi-Fi", text: "Network: demo\nPassword: demo-pass", items: ["Ask at the desk"] },
};

/** A gateway that serves one tag and counts runs. */
export function gateway(action: Action, opts: { run?: Handler; get?: Handler } = {}) {
  return fakeFetch((call) => {
    if (call.method === "GET" && call.url === `${GATEWAY}/nfc/t/${DEMO_ID}`) {
      if (opts.get) return opts.get(call);
      return call.headers["x-tag-key"] === DEMO_KEY
        ? json(200, publicTag(action))
        : json(404, { ok: false, error: "tag_unavailable" });
    }
    if (call.method === "POST" && call.url === `${GATEWAY}/nfc/t/${DEMO_ID}/run`) {
      if (opts.run) return opts.run(call);
      return json(200, { ok: true, run: { at: "2026-11-27T18:00:00.000Z", ok: true, message: "Logged" } });
    }
    return json(404, { ok: false, error: "not_found" });
  });
}

export async function sha256Hex(text: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return Array.from(d, (b) => b.toString(16).padStart(2, "0")).join("");
}

function b64url(bytes: Uint8Array): string {
  let s = "";
  bytes.forEach((b) => (s += String.fromCharCode(b)));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** A backup-copy entry, made the way the contract says the server makes it. */
export async function encryptEntry(
  id: string,
  key: string,
  tag: { id: string; name: string; action: Action },
) {
  const enc = new TextEncoder();
  const aesKey = new Uint8Array(
    await crypto.subtle.digest("SHA-256", enc.encode(`commons-nfc-backup/v1/key\n${id}\n${key}`)),
  );
  const plain = enc.encode(JSON.stringify(tag));
  const ivSrc = new Uint8Array(aesKey.length + plain.length);
  ivSrc.set(aesKey);
  ivSrc.set(plain, aesKey.length);
  const iv = new Uint8Array(await crypto.subtle.digest("SHA-256", ivSrc)).slice(0, 12);
  const k = await crypto.subtle.importKey("raw", aesKey, "AES-GCM", false, ["encrypt"]);
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, k, plain));
  const lookup = await sha256Hex(`commons-nfc-backup/v1/lookup\n${id}\n${key}`);
  return { lookup, entry: { iv: b64url(iv), data: b64url(data) } };
}

export async function backupDoc(
  entries: { id: string; key: string; tag: { id: string; name: string; action: Action } }[],
) {
  const tags: Record<string, { iv: string; data: string }> = {};
  for (const e of entries) {
    const { lookup, entry } = await encryptEntry(e.id, e.key, e.tag);
    tags[lookup] = entry;
  }
  return { version: 1, tags };
}

export const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
