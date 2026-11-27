/**
 * The module a host imports (embed/v1.js re-exports it). Contract:
 * docs/nfc-controls-contract.md, "Mount API". A breaking change ships as
 * embed/v2.js; v1.js stays until Commons moves.
 */
import { preloadTag } from "./api/gateway";
import { define, NfcControlsElement, TAG, TARGET } from "./element";
import type { Mode, Theme } from "./types";

export { define, NfcControlsElement, TAG, TARGET };
export const CONTRACT_VERSION = 1;

export interface MountOptions {
  mode?: Mode;
  /** runner: the tag. editor: open this tag's detail. */
  tagId?: string;
  /** runner: the public key from the link (?k=). Never put in the DOM. */
  tagKey?: string;
  /** v1: the runner is always "public" (the gateway), the editor always "private" (commons-api). */
  source?: "public" | "private";
  /** runner: the gateway base (…/public/v1). editor: /api/apps/nfc-controls/. */
  apiBase: string;
  /** editor: /api/session. */
  sessionUrl?: string;
  /** runner: the static backup copy's URL, used only when the gateway is down. */
  fallbackUrl?: string;
  embedded?: boolean;
  theme?: Theme;
  forcedColors?: boolean;
  onError?: (err: unknown) => void;
}

export interface MountHandle {
  element: NfcControlsElement;
  unmount(): void;
  setTheme(theme: Theme, forcedColors?: boolean): void;
}

const mounted = new Map<Element, NfcControlsElement>();

/** Mount <nfc-controls> inside `el`, replacing an earlier mount there. */
export function mount(el: Element, opts: MountOptions): MountHandle {
  const mode: Mode = opts.mode ?? "runner";
  const source = opts.source ?? (mode === "editor" ? "private" : "public");
  if (mode === "editor" && (source !== "private" || TARGET !== "private")) {
    throw new Error("nfc-controls: the editor exists only in the private build, with source 'private'");
  }
  if (mode === "runner" && source !== "public") {
    throw new Error("nfc-controls: v1 has public tags only; the runner needs source 'public'");
  }
  if (!opts.apiBase) throw new Error("nfc-controls: apiBase is required");
  define();
  unmount(el);
  const node = document.createElement(TAG) as NfcControlsElement;
  node.setAttribute("mode", mode);
  node.setAttribute("api-base", opts.apiBase);
  if (opts.tagId) node.setAttribute("tag-id", opts.tagId);
  if (mode === "editor" && opts.sessionUrl) node.setAttribute("session-url", opts.sessionUrl);
  if (mode === "runner" && opts.fallbackUrl) node.setAttribute("fallback-url", opts.fallbackUrl);
  if (opts.embedded) node.setAttribute("embedded", "");
  node.onError = opts.onError;
  if (opts.theme || opts.forcedColors) node.setTheme(opts.theme ?? "system", opts.forcedColors);
  if (mode === "runner") node.setTagKey(opts.tagKey ?? null);
  el.appendChild(node);
  mounted.set(el, node);
  return {
    element: node,
    unmount: () => unmount(el),
    setTheme: (t, fc) => node.setTheme(t, fc),
  };
}

/** Unmount the element in `el`, or every mounted element. Idempotent. */
export function unmount(el?: Element): void {
  const targets = el ? [el] : [...mounted.keys()];
  for (const t of targets) {
    const node = mounted.get(t);
    mounted.delete(t);
    node?.remove();
  }
}

/** Theme hint for every mounted element. */
export function setTheme(theme: Theme, forcedColors?: boolean): void {
  mounted.forEach((node) => node.setTheme(theme, forcedColors));
}

/**
 * Runner speed-up: start the tag read before mounting (the host calls this as
 * soon as it sees #/t/). Returns nothing; safe to skip.
 */
export function preload(opts: { tagId: string; tagKey: string; apiBase: string }): void {
  if (!opts.tagId || !opts.tagKey || !opts.apiBase) return;
  preloadTag(opts.apiBase, opts.tagId, opts.tagKey);
}

define();
