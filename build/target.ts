/**
 * The build target switch. One repo, two builds (NFC_TARGET):
 *
 *   - public  (default): the runner only. Served on this repo's Pages site
 *     (https://vekbui96.github.io/nfc-controls/) and mounted by the public
 *     Commons at #/t/<id>. Talks only to the public gateway. No editor code,
 *     no private API paths (scripts/check-dist.mjs enforces it).
 *   - private: the runner and the editor. Mirrored into D:\services\nfc-web and
 *     served tailnet-only at :8445/nfc/ (the "NFC controls" tab).
 */
export type NfcTarget = "public" | "private";

export function resolveTarget(raw: string | undefined): NfcTarget {
  const value = raw?.trim().toLowerCase() ?? "";
  if (value === "" || value === "public") return "public";
  if (value === "private") return "private";
  throw new Error(`NFC_TARGET must be "public" or "private" (got ${JSON.stringify(raw)})`);
}
