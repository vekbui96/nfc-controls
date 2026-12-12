import { parsePublicTag } from "../parse";
import type { PublicTag } from "../types";

/**
 * The public gateway client (commons-public, docs/nfc-controls-contract.md):
 *
 *   GET  <base>/nfc/t/:id       X-Tag-Key            -> { ok, tag: { id, name, action } }
 *   POST <base>/nfc/t/:id/run   X-Tag-Key, Idempotency-Key, body {}  -> { ok, run: { at, ok, message } }
 *
 * Every failure for a tag is the same 404 tag_unavailable; 429 rate_limited
 * and 503 busy carry retryAfter. The key travels only in the header, never in a URL, and
 * never appears in an error, a log line or the DOM. This is the only module the
 * public build uses to reach a server.
 */

export const KEY_HEADER = "X-Tag-Key";
export const IDEMPOTENCY_HEADER = "Idempotency-Key";
/** A tag read that takes longer than this counts as "server down" (then the backup copy). */
export const GET_TIMEOUT_MS = 6000;
export const RUN_TIMEOUT_MS = 8000;

export type GetResult =
  | { kind: "ok"; tag: PublicTag }
  | { kind: "unavailable" }
  | { kind: "rate_limited"; retryAfter: number }
  | { kind: "down" };

export type RunOutcome =
  | { kind: "ok"; message: string }
  | { kind: "unavailable" }
  | { kind: "rate_limited"; retryAfter: number }
  | { kind: "busy"; retryAfter: number }
  | { kind: "down" }
  | { kind: "failed"; message: string };

export type FetchLike = typeof fetch;

/** `<base>/` with exactly one trailing slash. */
export function normaliseBase(base: string): string {
  return base.replace(/\/+$/, "") + "/";
}

export function tagUrl(base: string, id: string): string {
  return `${normaliseBase(base)}nfc/t/${encodeURIComponent(id)}`;
}

function retryAfter(body: Record<string, unknown>, res: Response): number {
  const fromBody = typeof body.retryAfter === "number" ? body.retryAfter : NaN;
  // No header is NaN, not Number(null) === 0 (which would retry after 1 s, not 60).
  const header = res.headers.get("Retry-After");
  const fromHeader = header === null || header.trim() === "" ? NaN : Number(header);
  const value = Number.isFinite(fromBody) ? fromBody : Number.isFinite(fromHeader) ? fromHeader : 60;
  return Math.max(1, Math.min(3600, Math.round(value)));
}

/**
 * The answer's JSON object, or null when it isn't one. A non-JSON answer comes
 * from something in front of the gateway (Cloudflare's 502/503/530 HTML pages,
 * its own 429, a challenge page), never from the gateway itself, so callers
 * treat it like a network error (contract: "Public edge (Cloudflare)").
 */
async function body(res: Response): Promise<Record<string, unknown> | null> {
  try {
    const value: unknown = await res.json();
    return typeof value === "object" && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function withTimeout(ms: number, outer?: AbortSignal): { signal: AbortSignal; done: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  const onAbort = () => controller.abort();
  outer?.addEventListener("abort", onAbort, { once: true });
  return {
    signal: controller.signal,
    done: () => {
      clearTimeout(timer);
      outer?.removeEventListener("abort", onAbort);
    },
  };
}

export async function getPublicTag(
  base: string,
  id: string,
  key: string,
  {
    fetch: f = fetch,
    signal,
    timeoutMs = GET_TIMEOUT_MS,
  }: { fetch?: FetchLike; signal?: AbortSignal; timeoutMs?: number } = {},
): Promise<GetResult> {
  const t = withTimeout(timeoutMs, signal);
  try {
    const res = await f(tagUrl(base, id), {
      method: "GET",
      headers: { Accept: "application/json", [KEY_HEADER]: key },
      cache: "no-store",
      credentials: "omit",
      signal: t.signal,
    });
    const json = await body(res);
    if (res.status === 429) return { kind: "rate_limited", retryAfter: retryAfter(json ?? {}, res) };
    if (res.status >= 500 || json === null) return { kind: "down" };
    if (!res.ok) return { kind: "unavailable" };
    const tag = parsePublicTag(json.tag);
    return tag && tag.id === id ? { kind: "ok", tag } : { kind: "unavailable" };
  } catch {
    return { kind: "down" };
  } finally {
    t.done();
  }
}

export async function runPublicTag(
  base: string,
  id: string,
  key: string,
  idempotencyKey: string,
  {
    fetch: f = fetch,
    keepalive = false,
    timeoutMs = RUN_TIMEOUT_MS,
  }: { fetch?: FetchLike; keepalive?: boolean; timeoutMs?: number } = {},
): Promise<RunOutcome> {
  const t = withTimeout(timeoutMs);
  try {
    const res = await f(`${tagUrl(base, id)}/run`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        [KEY_HEADER]: key,
        [IDEMPOTENCY_HEADER]: idempotencyKey,
      },
      body: "{}",
      cache: "no-store",
      credentials: "omit",
      keepalive,
      signal: keepalive ? undefined : t.signal,
    });
    const json = await body(res);
    if (res.status === 429) return { kind: "rate_limited", retryAfter: retryAfter(json ?? {}, res) };
    if (json === null) return { kind: "down" };
    if (res.status === 404) return { kind: "unavailable" };
    if (res.status === 503 && json.error === "busy")
      return { kind: "busy", retryAfter: retryAfter(json, res) };
    if (res.status >= 500) return { kind: "down" };
    const run = (json.run ?? {}) as Record<string, unknown>;
    const message = typeof run.message === "string" ? run.message.slice(0, 200) : "";
    if (res.ok && json.ok !== false && run.ok !== false) return { kind: "ok", message };
    return { kind: "failed", message };
  } catch {
    return { kind: "down" };
  } finally {
    t.done();
  }
}

// ---------------------------------------------------------------- preload

/** How long a preloaded tag read is kept for the runner to pick up. */
export const PRELOAD_TTL_MS = 30000;

const preloaded = new Map<string, { at: number; result: Promise<GetResult> }>();

function preloadKey(base: string, id: string, key: string): string {
  return `${normaliseBase(base)}\n${id}\n${key}`;
}

/** Starts the tag read early (the host calls it before React boots). Safe to skip. */
export function preloadTag(base: string, id: string, key: string, f: FetchLike = fetch): void {
  const k = preloadKey(base, id, key);
  const hit = preloaded.get(k);
  if (hit && Date.now() - hit.at < PRELOAD_TTL_MS) return;
  preloaded.set(k, { at: Date.now(), result: getPublicTag(base, id, key, { fetch: f }) });
}

/** The preloaded read, consumed once; null when there isn't a fresh one. */
export function takePreloaded(base: string, id: string, key: string): Promise<GetResult> | null {
  const k = preloadKey(base, id, key);
  const hit = preloaded.get(k);
  preloaded.delete(k);
  return hit && Date.now() - hit.at < PRELOAD_TTL_MS ? hit.result : null;
}

/** For tests. */
export function clearPreloaded(): void {
  preloaded.clear();
}
