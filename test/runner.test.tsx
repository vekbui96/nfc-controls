import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/preact";
import { afterEach, describe, expect, it, vi } from "vitest";
import { clearPreloaded, preloadTag } from "../src/api/gateway";
import { Runner } from "../src/runner/Runner";
import {
  backupDoc,
  DEMO_ID,
  DEMO_KEY,
  GATEWAY,
  LOG,
  NOTE,
  OPEN,
  SHORTCUT,
  gateway,
  json,
  tick,
} from "./fakes";

afterEach(() => {
  cleanup();
  clearPreloaded();
  vi.useRealTimers();
});

function renderRunner(fetch: typeof globalThis.fetch, extra: Partial<Parameters<typeof Runner>[0]> = {}) {
  const navigate = vi.fn();
  const onReady = vi.fn();
  const onRun = vi.fn();
  render(
    <Runner
      tagId={DEMO_ID}
      tagKey={DEMO_KEY}
      apiBase={GATEWAY}
      fetch={fetch}
      navigate={navigate}
      onReady={onReady}
      onRun={onRun}
      {...extra}
    />,
  );
  return { navigate, onReady, onRun };
}

const runButton = () => document.querySelector<HTMLButtonElement>("button[data-run]")!;

describe("runner: safety", () => {
  it("shows a skeleton, then the tag, and sends no POST before the tap", async () => {
    const gw = gateway(LOG);
    const { onReady } = renderRunner(gw.fetch);
    expect(screen.getByRole("status").textContent).toMatch(/Loading/);
    await screen.findByRole("heading", { name: "Demo tag" });
    expect(screen.getByText("Fed the cat")).toBeTruthy();
    await tick(50);
    expect(gw.calls.map((c) => c.method)).toEqual(["GET"]);
    expect(gw.calls[0]!.headers["x-tag-key"]).toBe(DEMO_KEY);
    expect(gw.calls[0]!.url).not.toContain(DEMO_KEY);
    expect(onReady).toHaveBeenCalledTimes(1);
    expect(onReady.mock.calls[0]![0].state).toBe("ready");
  });

  it("one tap sends exactly one POST with an Idempotency-Key, disables the button, and never re-runs", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const gw = gateway(LOG, {
      run: () => json(200, { ok: true, run: { at: "x", ok: true, message: "Logged at 08:14" } }),
    });
    const slowFetch = (async (u: RequestInfo | URL, i?: RequestInit) => {
      if (i?.method === "POST") await gate;
      return gw.fetch(u, i);
    }) as typeof fetch;
    const { onRun } = renderRunner(slowFetch);
    await screen.findByRole("heading", { name: "Demo tag" });
    fireEvent.click(runButton());
    fireEvent.click(runButton()); // a double tap
    const btn = runButton() as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect(btn.textContent).toMatch(/Logging/);
    release();
    await screen.findByText("Logged at 08:14");
    const posts = gw.calls.filter((c) => c.method === "POST");
    expect(posts).toHaveLength(1);
    expect(posts[0]!.headers["idempotency-key"]).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    expect(posts[0]!.headers["content-type"]).toBe("application/json");
    expect(posts[0]!.body).toBe("{}");
    expect(onRun).toHaveBeenCalledWith({ ok: true, ms: expect.any(Number) });
    await tick(100);
    expect(gw.calls.filter((c) => c.method === "POST")).toHaveLength(1);
    expect(runButton().textContent).toBe("Log");
  });

  it("a second tap gets a fresh Idempotency-Key; Try again after a network failure reuses it", async () => {
    let fail = true;
    const gw = gateway(LOG, {
      run: () => (fail ? "network" : json(200, { ok: true, run: { at: "x", ok: true, message: "Logged" } })),
    });
    renderRunner(gw.fetch);
    await screen.findByRole("heading", { name: "Demo tag" });
    fireEvent.click(runButton());
    await screen.findByText("Couldn't reach the server.");
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByText("Logged");
    fireEvent.click(screen.getByRole("button", { name: "Log" }));
    await waitFor(() => expect(gw.calls.filter((c) => c.method === "POST")).toHaveLength(3));
    const keys = gw.calls.filter((c) => c.method === "POST").map((c) => c.headers["idempotency-key"]);
    expect(keys[0]).toBe(keys[1]);
    expect(keys[2]).not.toBe(keys[1]);
  });

  it("rate limited: says so plainly", async () => {
    const gw = gateway(LOG, { run: () => json(429, { ok: false, error: "rate_limited", retryAfter: 30 }) });
    renderRunner(gw.fetch);
    await screen.findByRole("heading", { name: "Demo tag" });
    fireEvent.click(runButton());
    await screen.findByText("Too many taps right now. Try again in 30 seconds.");
    expect(screen.getByText("Didn't work")).toBeTruthy();
  });
});

describe("runner: open_url", () => {
  it("an app link navigates synchronously inside the tap and sends the count with keepalive", async () => {
    const gw = gateway(SHORTCUT);
    const { navigate } = renderRunner(gw.fetch);
    await screen.findByRole("heading", { name: "Demo tag" });
    expect(screen.getByText("Runs the Shortcut “Lights”.")).toBeTruthy();
    fireEvent.click(runButton());
    expect(navigate).toHaveBeenCalledWith("shortcuts://run-shortcut?name=Lights");
    const post = gw.calls.find((c) => c.method === "POST");
    expect(post?.keepalive).toBe(true);
  });

  it("an https link navigates once, inside the tap, with the count sent alongside", async () => {
    const gw = gateway(OPEN);
    const { navigate } = renderRunner(gw.fetch);
    await screen.findByRole("heading", { name: "Demo tag" });
    expect(screen.getByText("Goes to example.com.")).toBeTruthy();
    fireEvent.click(runButton());
    expect(navigate).toHaveBeenCalledWith("https://example.com/menu");
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(gw.calls.find((c) => c.method === "POST")?.keepalive).toBe(true);
    await screen.findByText("Opening example.com…");
  });

  it("refuses unsafe schemes (the tag reads as unavailable)", async () => {
    const gw = gateway({ type: "open_url", params: { url: "javascript:alert(1)", label: "" } });
    const { navigate } = renderRunner(gw.fetch);
    await screen.findByRole("heading", { name: "This tag isn't available." });
    expect(navigate).not.toHaveBeenCalled();
  });
});

describe("runner: note", () => {
  it("shows the note after the tap and records it", async () => {
    const gw = gateway(NOTE);
    renderRunner(gw.fetch);
    await screen.findByRole("heading", { name: "Demo tag" });
    expect(screen.queryByText(/Password/)).toBeNull();
    fireEvent.click(runButton());
    expect(screen.getByRole("heading", { name: "Wi-Fi" })).toBeTruthy();
    expect(screen.getByText(/Password: demo-pass/)).toBeTruthy();
    expect(screen.getByText("Ask at the desk")).toBeTruthy();
    expect(gw.calls.filter((c) => c.method === "POST")).toHaveLength(1);
  });
});

describe("runner: unavailable, unreachable and the backup copy", () => {
  it("a wrong key, unknown id or disabled tag all read the same", async () => {
    const gw = gateway(LOG);
    renderRunner(gw.fetch, { tagKey: "wrongKEY_wrongKEY_wrong1" });
    await screen.findByRole("heading", { name: "This tag isn't available." });
  });

  it("no key at all: unavailable without a request", async () => {
    const gw = gateway(LOG);
    renderRunner(gw.fetch, { tagKey: null });
    await screen.findByRole("heading", { name: "This tag isn't available." });
    expect(gw.calls).toHaveLength(0);
  });

  it("server down, no backup copy: neutral words and Try again", async () => {
    let down = true;
    const gw = gateway(LOG, {
      get: () =>
        down ? "network" : json(200, { ok: true, tag: { id: DEMO_ID, name: "Back", action: LOG } }),
    });
    renderRunner(gw.fetch);
    await screen.findByRole("heading", { name: "This tag can't be reached right now." });
    expect(document.body.textContent).not.toMatch(/Tailscale/);
    down = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByRole("heading", { name: "Back" });
  });

  it("server down: an open-link tag runs from the backup copy, uncounted", async () => {
    const doc = await backupDoc([
      { id: DEMO_ID, key: DEMO_KEY, tag: { id: DEMO_ID, name: "Saved copy", action: OPEN } },
    ]);
    const fallbackUrl = "https://backup.test/nfc-public.json";
    const gw = gateway(OPEN, {
      get: () => ({ status: 502, body: {} }),
    });
    const both = (async (u: RequestInfo | URL, i?: RequestInit) => {
      if (String(u) === fallbackUrl) {
        return new Response(JSON.stringify(doc));
      }
      return gw.fetch(u, i);
    }) as typeof fetch;
    const { navigate } = renderRunner(both, { fallbackUrl });
    await screen.findByRole("heading", { name: "Saved copy" });
    expect(screen.getByText(/server is offline, so this is a saved copy/i)).toBeTruthy();
    fireEvent.click(runButton());
    expect(navigate).toHaveBeenCalledWith("https://example.com/menu");
    expect(gw.calls.filter((c) => c.method === "POST")).toHaveLength(0);
  });

  it("the backup copy finds nothing for a different key", async () => {
    const fallbackUrl = "https://backup.test/nfc-public.json";
    const doc = await backupDoc([
      { id: DEMO_ID, key: "otherKEY_otherKEY_other1", tag: { id: DEMO_ID, name: "Saved", action: OPEN } },
    ]);
    const both = (async (u: RequestInfo | URL) => {
      if (String(u) === fallbackUrl) return new Response(JSON.stringify(doc));
      throw new TypeError("down");
    }) as typeof fetch;
    renderRunner(both, { fallbackUrl });
    await screen.findByRole("heading", { name: "This tag can't be reached right now." });
  });
});

describe("runner: preload", () => {
  it("uses the preloaded read instead of a second GET", async () => {
    const gw = gateway(LOG);
    preloadTag(GATEWAY, DEMO_ID, DEMO_KEY, gw.fetch);
    renderRunner(gw.fetch);
    await screen.findByRole("heading", { name: "Demo tag" });
    expect(gw.calls.filter((c) => c.method === "GET")).toHaveLength(1);
  });
});
