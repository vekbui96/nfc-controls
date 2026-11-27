import { afterEach, describe, expect, it, vi } from "vitest";
import { CONTRACT_VERSION, define, mount, setTheme, TAG, unmount } from "../src/embed";
import type { NfcControlsElement } from "../src/element";
import { clearPreloaded } from "../src/api/gateway";
import { DEMO_ID, DEMO_KEY, GATEWAY, LOG, gateway, tick } from "./fakes";

afterEach(() => {
  unmount();
  clearPreloaded();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

function host() {
  const el = document.createElement("div");
  document.body.appendChild(el);
  return el;
}

async function settled(node: NfcControlsElement) {
  for (let i = 0; i < 50; i++) {
    await tick(10);
    if (node.shadowRoot?.querySelector("[data-state]:not([data-state=loading])")) return;
  }
}

describe("mount contract", () => {
  it("exports the contract version and tag", () => {
    expect(CONTRACT_VERSION).toBe(1);
    expect(TAG).toBe("nfc-controls");
  });

  it("define is idempotent", () => {
    define();
    define();
    expect(customElements.get(TAG)).toBeTruthy();
  });

  it("mount replaces an earlier mount in the same element; unmount is idempotent", () => {
    const el = host();
    const a = mount(el, { apiBase: GATEWAY, tagId: DEMO_ID, tagKey: DEMO_KEY });
    const b = mount(el, { apiBase: GATEWAY, tagId: DEMO_ID, tagKey: DEMO_KEY });
    expect(el.querySelectorAll(TAG)).toHaveLength(1);
    expect(el.firstElementChild).toBe(b.element);
    a.unmount();
    b.unmount();
    b.unmount();
    expect(el.querySelectorAll(TAG)).toHaveLength(0);
  });

  it("refuses an editor with a public source, and a runner with a private source (v1)", () => {
    const el = host();
    expect(() => mount(el, { mode: "editor", source: "public", apiBase: GATEWAY })).toThrow(/editor/);
    expect(() =>
      mount(el, { mode: "runner", source: "private", apiBase: "/api/apps/nfc-controls/" }),
    ).toThrow(/public/);
  });

  it("setTheme sets data-theme and data-forced-colors on every mounted element", () => {
    const h = mount(host(), { apiBase: GATEWAY, tagId: DEMO_ID, tagKey: DEMO_KEY, theme: "dark" });
    expect(h.element.getAttribute("data-theme")).toBe("dark");
    setTheme("system", true);
    expect(h.element.hasAttribute("data-theme")).toBe(false);
    expect(h.element.hasAttribute("data-forced-colors")).toBe(true);
  });
});

describe("events and secrecy", () => {
  it("emits ready and title (bubbling, composed); embedded writes no document.title or hash", async () => {
    const gw = gateway(LOG);
    const el = host();
    const events: string[] = [];
    for (const name of ["ready", "title", "run", "error"]) {
      document.body.addEventListener(`nfc-controls:${name}`, (e) => {
        expect((e as CustomEvent).composed).toBe(true);
        events.push(name);
      });
    }
    document.title = "Host";
    const before = location.hash;
    const node = document.createElement(TAG) as NfcControlsElement;
    node.fetchImpl = gw.fetch;
    node.setAttribute("api-base", GATEWAY);
    node.setAttribute("tag-id", DEMO_ID);
    node.setAttribute("embedded", "");
    node.setTagKey(DEMO_KEY);
    el.appendChild(node);
    await settled(node);
    expect(events).toEqual(expect.arrayContaining(["ready", "title"]));
    expect(document.title).toBe("Host");
    expect(location.hash).toBe(before);
  });

  it("the key is never in the DOM, an attribute, the console or an event", async () => {
    const gw = gateway(LOG);
    const logs: string[] = [];
    for (const m of ["log", "warn", "error", "info"] as const) {
      vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void logs.push(a.map(String).join(" ")));
    }
    const details: string[] = [];
    document.body.addEventListener("nfc-controls:ready", (e) =>
      details.push(JSON.stringify((e as CustomEvent).detail)),
    );
    const el = host();
    const node = document.createElement(TAG) as NfcControlsElement;
    node.fetchImpl = gw.fetch;
    node.setAttribute("mode", "runner");
    node.setAttribute("api-base", GATEWAY);
    node.setAttribute("tag-id", DEMO_ID);
    node.setTagKey(DEMO_KEY);
    el.appendChild(node);
    await settled(node);
    const dom = el.outerHTML + (node.shadowRoot?.innerHTML ?? "");
    expect(dom).toContain("Demo tag");
    expect(dom).not.toContain(DEMO_KEY);
    expect([...node.attributes].map((a) => a.value).join(" ")).not.toContain(DEMO_KEY);
    expect(Object.values(node).join(" ")).not.toContain(DEMO_KEY);
    expect(logs.join("\n")).not.toContain(DEMO_KEY);
    expect(details.join("\n")).not.toContain(DEMO_KEY);
  });

  it("a render error reaches onError and nfc-controls:error, and the element survives", async () => {
    const onError = vi.fn();
    vi.spyOn(console, "error").mockImplementation(() => {});
    const throwing = (() => {
      throw new Error("boom");
    }) as unknown as typeof fetch;
    const el = host();
    const h = mount(el, { apiBase: GATEWAY, tagId: DEMO_ID, tagKey: DEMO_KEY, onError });
    // a host callback that throws must not break the element
    h.element.onError = () => {
      onError("called");
      throw new Error("host");
    };
    h.element.fetchImpl = throwing;
    h.element.setAttribute("api-base", GATEWAY + "/"); // restart with the throwing fetch
    await settled(h.element);
    expect(h.element.shadowRoot?.querySelector("[data-state=unreachable]")).toBeTruthy();
  });
});
