import type { Action, PublicTag, Run, Tag } from "./types";

/**
 * Defensive parsing of network answers. Anything that doesn't fit is `null`
 * (the runner then shows "unavailable"), never a throw inside a view.
 */

const ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** Tag ids: 12 server-made [a-z0-9] or a claimed kebab-case id, 32 chars at most (contract). */
export function isTagId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 32 && ID.test(value);
}

/** Public keys: 24 characters base64url (contract). */
export function isTagKey(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{24}$/.test(value);
}

/**
 * The URL if an open_url tag may navigate to it, else null (contract, "Action types"):
 *   - https:// with a host and no user name or password;
 *   - shortcuts://run-shortcut?name=<name>, optionally &input=text&text=<text>, nothing else.
 * At most 2000 characters. No http:, javascript:, data: or any other scheme.
 */
export function safeUrl(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 2000) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol === "https:") {
    return url.hostname && !url.username && !url.password ? url.href : null;
  }
  if (url.protocol === "shortcuts:") {
    if (url.host !== "run-shortcut" || (url.pathname !== "" && url.pathname !== "/")) return null;
    const keys = [...url.searchParams.keys()];
    const name = url.searchParams.get("name");
    if (!name || new Set(keys).size !== keys.length) return null;
    const allowed = keys.every((k) => k === "name" || k === "input" || k === "text");
    const input = url.searchParams.get("input");
    if (
      !allowed ||
      (input !== null && input !== "text") ||
      (url.searchParams.has("text") && input !== "text")
    ) {
      return null;
    }
    return raw;
  }
  return null;
}

function str(value: unknown, max: number): string | undefined {
  return typeof value === "string" ? value.slice(0, max) : undefined;
}

function obj(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/**
 * An action, as `{ type, params: {...} }` (the contract) or, tolerated, with
 * the fields flat on the object. Unknown types are null.
 */
export function parseAction(raw: unknown): Action | null {
  const a = obj(raw);
  if (!a) return null;
  const p = obj(a.params) ?? a;
  switch (a.type) {
    case "open_url": {
      const url = safeUrl(p.url);
      return url ? { type: "open_url", params: { url, label: str(p.label, 120) ?? "" } } : null;
    }
    case "log": {
      const note = str(p.note, 200);
      return { type: "log", params: { label: str(p.label, 120) ?? "", ...(note ? { note } : {}) } };
    }
    case "note": {
      const text = str(p.text, 4000) ?? "";
      const title = str(p.title, 80);
      const items = Array.isArray(p.items)
        ? p.items.filter((i): i is string => typeof i === "string").slice(0, 50)
        : undefined;
      return {
        type: "note",
        params: { text, ...(title ? { title } : {}), ...(items?.length ? { items } : {}) },
      };
    }
    default:
      return null;
  }
}

export function parsePublicTag(raw: unknown): PublicTag | null {
  const t = obj(raw);
  if (!t || !isTagId(t.id)) return null;
  const action = parseAction(t.action);
  const name = str(t.name, 60);
  return action && name ? { id: t.id, name, action } : null;
}

export function parseRun(raw: unknown): Run | null {
  const r = obj(raw);
  if (!r || typeof r.at !== "string") return null;
  return {
    id: typeof r.id === "number" || typeof r.id === "string" ? r.id : r.at,
    at: r.at,
    ok: r.ok === true,
    via: str(r.via, 20) ?? "",
    message: str(r.message, 200) ?? "",
    ...(typeof r.code === "string" ? { code: r.code.slice(0, 20) } : {}),
  };
}

export function parseTag(raw: unknown): Tag | null {
  const t = obj(raw);
  if (!t || !isTagId(t.id)) return null;
  const action = parseAction(t.action);
  if (!action || typeof t.name !== "string") return null;
  const lastRun = t.lastRun ? parseRun(t.lastRun) : null;
  return {
    id: t.id,
    name: t.name,
    enabled: t.enabled !== false,
    ...(typeof t.autoRun === "boolean" ? { autoRun: t.autoRun } : {}),
    ...(typeof t.notes === "string" ? { notes: t.notes } : {}),
    action,
    public: t.public === true,
    publicLink: typeof t.publicLink === "string" ? t.publicLink : null,
    revision: typeof t.revision === "number" ? t.revision : 0,
    ...(typeof t.createdAt === "string" ? { createdAt: t.createdAt } : {}),
    ...(typeof t.updatedAt === "string" ? { updatedAt: t.updatedAt } : {}),
    lastRun,
    runCount: typeof t.runCount === "number" ? t.runCount : 0,
    count: typeof t.count === "number" ? t.count : 0,
    inBackup: t.inBackup === true,
  };
}

/** A fresh Idempotency-Key (8-64 chars, [A-Za-z0-9_-]). */
export function newIdempotencyKey(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  const bytes = new Uint8Array(16);
  c.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
