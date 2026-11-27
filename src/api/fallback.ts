import { parsePublicTag } from "../parse";
import type { PublicTag } from "../types";
import type { FetchLike } from "./gateway";

/**
 * The static backup copy (docs/nfc-controls-contract.md, "Static backup copy"),
 * read only when the gateway is unreachable (network error, timeout, 5xx). It
 * is world-readable, so every entry is AES-256-GCM encrypted with a key derived
 * from the tag's link:
 *
 *   lookup = hex SHA-256("commons-nfc-backup/v1/lookup\n" + id + "\n" + key)
 *   aesKey = SHA-256("commons-nfc-backup/v1/key\n" + id + "\n" + key)   (32 raw bytes)
 *   { "version": 1, "tags": { [lookup]: { iv, data } } }   base64url; data = ciphertext + 16-byte tag
 *   plaintext = { id, name, action: PublicAction }
 *
 * The decrypted id must equal the link's id. Only open_url and note tags are
 * ever in it. Needs a secure context (crypto.subtle): Pages is https.
 */

export const FALLBACK_TIMEOUT_MS = 5000;

const enc = new TextEncoder();

async function sha256(text: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(text)));
}

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function fromBase64url(s: string): Uint8Array<ArrayBuffer> {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function backupLookup(id: string, key: string): Promise<string> {
  return hex(await sha256(`commons-nfc-backup/v1/lookup\n${id}\n${key}`));
}

/** Decrypts one entry; null if it doesn't decrypt or isn't a valid tag for `id`. */
export async function decryptEntry(id: string, key: string, entry: unknown): Promise<PublicTag | null> {
  if (typeof entry !== "object" || entry === null) return null;
  const { iv, data } = entry as { iv?: unknown; data?: unknown };
  if (typeof iv !== "string" || typeof data !== "string") return null;
  try {
    const raw = await sha256(`commons-nfc-backup/v1/key\n${id}\n${key}`);
    const aes = await crypto.subtle.importKey("raw", raw as Uint8Array<ArrayBuffer>, "AES-GCM", false, [
      "decrypt",
    ]);
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: fromBase64url(iv) },
      aes,
      fromBase64url(data),
    );
    const tag = parsePublicTag(JSON.parse(new TextDecoder().decode(plain)));
    if (!tag || tag.id !== id) return null;
    return tag.action.type === "open_url" || tag.action.type === "note" ? tag : null;
  } catch {
    return null;
  }
}

/** The tag from the backup copy, or null (no copy, not in it, a wrong key, or no WebCrypto). */
export async function lookupFallback(
  url: string,
  id: string,
  key: string,
  { fetch: f = fetch, timeoutMs = FALLBACK_TIMEOUT_MS }: { fetch?: FetchLike; timeoutMs?: number } = {},
): Promise<PublicTag | null> {
  if (!globalThis.crypto?.subtle) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await f(url, { cache: "no-store", credentials: "omit", signal: controller.signal });
    if (!res.ok) return null;
    const doc = (await res.json()) as { version?: unknown; tags?: unknown };
    if (doc?.version !== 1 || typeof doc.tags !== "object" || doc.tags === null) return null;
    const lookup = await backupLookup(id, key);
    if (!Object.prototype.hasOwnProperty.call(doc.tags, lookup)) return null;
    return await decryptEntry(id, key, (doc.tags as Record<string, unknown>)[lookup]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
