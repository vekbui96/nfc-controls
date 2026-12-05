/**
 * Storybook only: renders a story inside an open shadow root with the same
 * stylesheets <nfc-controls> uses, so stories look exactly like the shipped
 * element (the Commons tokens inherit through the shadow boundary, as they do
 * in the host). Not imported by the MFE.
 */
import { render, type ComponentChildren } from "preact";
import { useLayoutEffect, useRef } from "preact/hooks";
import css from "../styles.css?inline";
import editorCss from "../editor/editor.css?inline";

export interface InShadowProps {
  mode?: "runner" | "editor";
  /** Embedded in a host (no gutter): the Commons page owns the column. */
  embedded?: boolean;
  children: ComponentChildren;
}

export function InShadow({ mode = "runner", embedded = false, children }: InShadowProps) {
  const host = useRef<HTMLDivElement>(null);
  const point = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    const el = host.current;
    if (!el) return;
    const shadow = el.shadowRoot ?? el.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = mode === "editor" ? css + "\n" + editorCss : css;
    const div = document.createElement("div");
    div.className = "nfc";
    shadow.replaceChildren(style, div);
    point.current = div;
    return () => {
      render(null, div);
      point.current = null;
    };
  }, [mode]);

  useLayoutEffect(() => {
    if (point.current) render(<>{children}</>, point.current);
  });

  // The element's :host([mode]) and :host([embedded]) rules match these attributes.
  const attrs: Record<string, string> = { "data-nfc-host": "", mode };
  if (embedded) attrs.embedded = "";
  return <div ref={host} {...attrs} />;
}

/**
 * The render point inside the story's shadow root, for play functions (Testing
 * Library does not pierce shadow DOM, and wants an element, not the ShadowRoot).
 */
export function shadowOf(canvas: HTMLElement): HTMLElement {
  const point = canvas.querySelector("[data-nfc-host]")?.shadowRoot?.querySelector<HTMLElement>(".nfc");
  if (!point) throw new Error("stories: no <InShadow> host in the canvas");
  return point;
}
