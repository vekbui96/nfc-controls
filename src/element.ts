/**
 * <nfc-controls>: NFC tag controls as a custom element in an open shadow DOM.
 *
 * Attributes (the host sets them through mount(); see docs/nfc-controls-contract.md)
 *   mode          runner | editor. The public build has no editor.
 *   tag-id        runner: the tag. editor: open this tag's detail.
 *   api-base      runner: the public gateway base. editor: the private app base (/api/apps/nfc-controls/).
 *   session-url   editor only: /api/session (CSRF token for writes).
 *   fallback-url  runner only: the static backup copy, used when the gateway is down.
 *   embedded      inside a host: no document.title, location.hash or history writes.
 *
 * The tag key is NEVER an attribute: mount() passes it in, and it lives in a
 * private field (out of the DOM, devtools snapshots and error reports).
 *
 * Events (bubble, composed): nfc-controls:ready { mode, tagId?, ms },
 * nfc-controls:run { tagId, ok, ms }, nfc-controls:title { title },
 * nfc-controls:error { error }.
 */
import { Component, h, render, type ComponentChildren, type VNode } from "preact";
import { Runner } from "./runner/Runner";
import type { FetchLike } from "./api/gateway";
import type { Mode, Theme } from "./types";
import css from "./styles.css?inline";

export const TAG = "nfc-controls";

/** Fixed at build time: "public" builds contain no editor code at all. */
export const TARGET: "public" | "private" = __NFC_TARGET__;

class Boundary extends Component<
  { onError: (e: unknown) => void; children?: ComponentChildren },
  { failed: boolean }
> {
  state = { failed: false };
  componentDidCatch(error: unknown): void {
    this.setState({ failed: true });
    this.props.onError(error);
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

type EditorModule = typeof import("./editor/Editor");

let editorModule: Promise<EditorModule> | null = null;

/** The editor chunk (private build only). In the public build this branch is removed at build time. */
function loadEditor(): Promise<EditorModule> {
  // A literal compare, so Rollup drops the whole branch (and the chunk) from the public build.
  if (__NFC_TARGET__ === "private") {
    if (!editorModule) {
      const attempt = import("./editor/Editor");
      editorModule = attempt;
      attempt.catch(() => {
        if (editorModule === attempt) editorModule = null;
      });
    }
    return editorModule;
  }
  return Promise.reject(new Error("nfc-controls: the public build has no editor"));
}

export class NfcControlsElement extends HTMLElement {
  static get observedAttributes(): string[] {
    return ["mode", "tag-id", "api-base", "session-url", "fallback-url", "embedded"];
  }

  onError: ((err: unknown) => void) | undefined;
  /** Test seams. */
  fetchImpl: FetchLike | undefined;
  navigate: ((url: string) => void) | undefined;

  #key: string | null = null;
  readonly #shadow: ShadowRoot;
  #point: HTMLDivElement | null = null;
  #running = false;
  #generation = 0;

  constructor() {
    super();
    this.#shadow = this.attachShadow({ mode: "open" });
  }

  get mode(): Mode {
    return this.getAttribute("mode") === "editor" ? "editor" : "runner";
  }

  get embedded(): boolean {
    return this.hasAttribute("embedded");
  }

  /** Sets the public tag key (mount() calls this). Kept in a private field only. */
  setTagKey(key: string | null): void {
    this.#key = key;
    if (this.#running) this.#restart();
  }

  connectedCallback(): void {
    this.#start();
  }

  disconnectedCallback(): void {
    this.#stop();
  }

  attributeChangedCallback(_name: string, oldValue: string | null, newValue: string | null): void {
    if (this.#running && oldValue !== newValue) this.#restart();
  }

  setTheme(theme: Theme, forcedColors?: boolean): void {
    if (theme === "system") this.removeAttribute("data-theme");
    else this.setAttribute("data-theme", theme);
    if (forcedColors) this.setAttribute("data-forced-colors", "");
    else this.removeAttribute("data-forced-colors");
  }

  #restart(): void {
    this.#stop();
    this.#start();
  }

  #start(): void {
    if (this.#running) return;
    this.#running = true;
    const generation = ++this.#generation;
    const style = document.createElement("style");
    style.textContent = css;
    this.#point = document.createElement("div");
    this.#point.className = "nfc";
    this.#shadow.replaceChildren(style, this.#point);
    const t0 = performance.now();

    if (this.mode === "runner") {
      this.#paint(
        h(Runner, {
          tagId: this.getAttribute("tag-id") ?? "",
          tagKey: this.#key,
          apiBase: this.getAttribute("api-base") ?? "",
          fallbackUrl: this.getAttribute("fallback-url"),
          ...(this.fetchImpl ? { fetch: this.fetchImpl } : {}),
          ...(this.navigate ? { navigate: this.navigate } : {}),
          onReady: ({ ms }) =>
            this.#emit("ready", { mode: "runner", tagId: this.getAttribute("tag-id"), ms }),
          onRun: ({ ok, ms }) => this.#emit("run", { tagId: this.getAttribute("tag-id"), ok, ms }),
          onTitle: (title) => {
            this.#emit("title", { title });
            if (!this.embedded) document.title = title;
          },
        }),
      );
      return;
    }

    // Editor: its own chunk and stylesheet, loaded on demand (private build only).
    this.#point.setAttribute("aria-busy", "true");
    loadEditor().then(
      (mod) => {
        if (!this.#running || generation !== this.#generation || !this.#point) return;
        this.#point.removeAttribute("aria-busy");
        const editorStyle = document.createElement("style");
        editorStyle.textContent = mod.editorCss;
        this.#shadow.insertBefore(editorStyle, this.#point);
        this.#paint(
          h(mod.Editor, {
            apiBase: this.getAttribute("api-base") ?? "",
            sessionUrl: this.getAttribute("session-url") ?? "",
            initialTagId: this.getAttribute("tag-id"),
            ...(this.fetchImpl ? { fetch: this.fetchImpl } : {}),
            onReady: () => this.#emit("ready", { mode: "editor", ms: Math.round(performance.now() - t0) }),
          }),
        );
      },
      (err) => this.#report(err),
    );
  }

  #stop(): void {
    if (!this.#running) return;
    this.#running = false;
    this.#generation++;
    if (this.#point) render(null, this.#point);
    this.#point = null;
    this.#shadow.replaceChildren();
  }

  #paint(node: VNode<any>): void {
    if (!this.#point) return;
    try {
      render(h(Boundary, { onError: (e: unknown) => this.#report(e) }, node), this.#point);
    } catch (e) {
      this.#report(e);
    }
  }

  #emit(name: string, detail: Record<string, unknown>): void {
    this.dispatchEvent(new CustomEvent(`nfc-controls:${name}`, { detail, bubbles: true, composed: true }));
  }

  #report(error: unknown): void {
    if (typeof console !== "undefined")
      console.error("nfc-controls:", error instanceof Error ? error.message : error);
    try {
      this.onError?.(error);
    } catch {
      // a throwing host callback must not break the element
    }
    this.#emit("error", { error });
  }
}

/** Define <nfc-controls> once; safe to call any number of times (and with two copies of the bundle). */
export function define(): void {
  if (typeof customElements === "undefined") return;
  if (!customElements.get(TAG)) customElements.define(TAG, NfcControlsElement);
}
