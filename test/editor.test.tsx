import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/preact";
import { afterEach, describe, expect, it, vi } from "vitest";
import { actionFrom, Editor } from "../src/editor/Editor";
import { maskLink } from "../src/editor/api";
import { fakeFetch, json, type Call } from "./fakes";

const BASE = "http://commons.test/api/apps/nfc-controls/";
const SESSION = "http://commons.test/api/session";
const LINK = "https://vekbui96.github.io/commons/#/t/demo00000002?k=demoKEY_demoKEY_demoKEY2";

function tagRow(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "demo00000002",
    name: "Front door",
    enabled: true,
    action: { type: "open_url", params: { url: "https://example.com", label: "" } },
    public: true,
    publicLink: LINK,
    revision: 1,
    runCount: 3,
    count: 0,
    lastRun: { id: 1, at: "2026-11-27T18:12:00.000Z", ok: true, via: "public", message: "Opened", ms: 2 },
    ...over,
  };
}

/** A fake private API with an in-memory store. */
function fakeApi(initial = [tagRow()]) {
  const store = new Map(initial.map((t) => [t.id as string, t]));
  let csrf = "tok-1";
  const api = fakeFetch((c: Call) => {
    const path = c.url.replace(BASE, "");
    if (c.url === SESSION) return json(200, { ok: true, login: "demo@example.com", csrfToken: csrf });
    if (c.method !== "GET" && c.headers["x-commons-token"] !== csrf)
      return json(403, { ok: false, error: "csrf_token_invalid" });
    const body = c.body ? JSON.parse(c.body) : {};
    if (c.method === "GET" && path === "tags") return json(200, { ok: true, tags: [...store.values()] });
    if (c.method === "POST" && path === "tags") {
      const t = tagRow({
        id: "demo00000003",
        name: body.name,
        action: body.action,
        publicLink: LINK.replace("demo00000002", "demo00000003"),
        runCount: 0,
        count: 0,
        lastRun: null,
      });
      store.set(t.id as string, t);
      return json(201, { ok: true, tag: t });
    }
    const m = /^tags\/([a-z0-9-]+)(\/.*)?$/.exec(path.split("?")[0]!);
    const tag = m && store.get(m[1]!);
    if (!m || !tag) return json(404, { ok: false, error: "tag_not_found" });
    const rest = m[2] ?? "";
    if (c.method === "GET" && rest === "") return json(200, { ok: true, tag });
    if (c.method === "GET" && rest === "/runs")
      return json(200, { ok: true, runs: [tag.lastRun].filter(Boolean), nextBefore: null });
    if (c.method === "POST" && rest === "/reset") {
      Object.assign(tag, { count: 0, revision: (tag.revision as number) + 1 });
      return json(200, { ok: true, tag });
    }
    if (c.method === "GET" && rest === "" && path === "status") return json(200, { ok: true });
    if (c.method === "POST" && rest === "/public/rotate") {
      Object.assign(tag, {
        publicLink: (tag.publicLink as string).replace(/k=.*/, "k=demoKEY_rotated_rotated1"),
      });
      return json(200, { ok: true, tag });
    }
    if (c.method === "PUT" && rest === "") {
      if (body.revision !== tag.revision)
        return json(409, { ok: false, error: "revision_mismatch", revision: tag.revision });
      Object.assign(tag, {
        name: body.name,
        action: body.action,
        enabled: body.enabled,
        revision: (tag.revision as number) + 1,
      });
      return json(200, { ok: true, tag });
    }
    if (c.method === "DELETE" && rest === "") {
      store.delete(tag.id as string);
      return json(200, { ok: true });
    }
    return json(404, { ok: false, error: "not_found" });
  });
  return { ...api, store, restart: () => (csrf = "tok-2") };
}

afterEach(cleanup);

describe("editor", () => {
  it("lists tags with type and tap count", async () => {
    const api = fakeApi();
    render(<Editor apiBase={BASE} sessionUrl={SESSION} fetch={api.fetch} />);
    const row = await screen.findByRole("button", { name: /Front door/ });
    expect(row.textContent).toMatch(/Open a link · 3 taps/);
  });

  it("creates a tag and shows its masked link with Copy", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const api = fakeApi([]);
    render(<Editor apiBase={BASE} sessionUrl={SESSION} fetch={api.fetch} />);
    await screen.findByText(/No tags yet/);
    fireEvent.click(screen.getByRole("button", { name: "New tag" }));
    fireEvent.input(screen.getByLabelText("Name"), { target: { value: "Cat" } });
    fireEvent.change(screen.getByLabelText("What a tap does"), { target: { value: "log" } });
    fireEvent.click(screen.getByRole("button", { name: "Make tag" }));
    await screen.findByText("Say what a tap counts, e.g. “Fed the cat”.");
    fireEvent.input(screen.getByLabelText(/^What a tap counts/), { target: { value: "Fed the cat" } });
    fireEvent.click(screen.getByRole("button", { name: "Make tag" }));
    await screen.findByText(/Tag made/);
    const link = screen.getByTestId("link");
    expect(link.textContent).toBe("https://vekbui96.github.io/commons/#/t/demo00000003?k=••••••");
    expect(document.body.innerHTML).not.toContain("demoKEY_");
    fireEvent.click(screen.getByRole("button", { name: "Copy link" }));
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith(expect.stringContaining("k=demoKEY_demoKEY_demoKEY2")),
    );
    await screen.findByRole("button", { name: "Copied" });
    // the writing help is open on a fresh tag
    expect(screen.getByText("How to write a tag on iPhone with NFC Tools").closest("details")?.open).toBe(
      true,
    );
    const posts = api.calls.filter((c) => c.method === "POST").map((c) => c.url.replace(BASE, ""));
    expect(posts).toEqual(["tags"]);
    expect(JSON.parse(api.calls.find((c) => c.method === "POST")!.body!)).toEqual({
      name: "Cat",
      action: { type: "log", params: { label: "Fed the cat" } },
      enabled: true,
    });
  });

  it("detail: history, switch off, and a new key behind a confirm", async () => {
    const api = fakeApi();
    render(<Editor apiBase={BASE} sessionUrl={SESSION} fetch={api.fetch} initialTagId="demo00000002" />);
    await screen.findByRole("heading", { name: "Front door" });
    await screen.findByRole("list", { name: "Recent taps" });
    expect(screen.getByText("Public link", { selector: ".hist__via" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show key" }));
    expect(screen.getByTestId("link").textContent).toBe(LINK);
    fireEvent.click(screen.getByRole("button", { name: "Switch off" }));
    await screen.findByRole("button", { name: "Switch on" });
    expect(api.store.get("demo00000002")!.enabled).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "New key" }));
    expect(api.calls.some((c) => c.url.endsWith("/public/rotate"))).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Make a new key" }));
    await waitFor(() => expect(screen.getByTestId("link").textContent).toContain("demoKEY_rotated"));
  });

  it("refetches the session and retries once when the API restarted", async () => {
    const api = fakeApi();
    render(<Editor apiBase={BASE} sessionUrl={SESSION} fetch={api.fetch} initialTagId="demo00000002" />);
    await screen.findByRole("heading", { name: "Front door" });
    fireEvent.click(screen.getByRole("button", { name: "Switch off" }));
    await screen.findByRole("button", { name: "Switch on" });
    api.restart();
    fireEvent.click(screen.getByRole("button", { name: "Switch on" }));
    await screen.findByRole("button", { name: "Switch off" });
    expect(api.calls.filter((c) => c.url === SESSION)).toHaveLength(2);
  });

  it("a log tag shows its count, and Reset count needs a confirm", async () => {
    const api = fakeApi([
      tagRow({ action: { type: "log", params: { label: "Fed the cat" } }, count: 7, notes: "secret" }),
    ]);
    render(<Editor apiBase={BASE} sessionUrl={SESSION} fetch={api.fetch} initialTagId="demo00000002" />);
    await screen.findByRole("heading", { name: "Front door" });
    expect(screen.getByText("7").nextElementSibling?.textContent).toBe("counted");
    fireEvent.click(screen.getByRole("button", { name: "Reset count" }));
    expect(api.calls.some((c) => c.url.endsWith("/reset"))).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Reset to 0" }));
    await waitFor(() => expect(api.store.get("demo00000002")!.count).toBe(0));
  });

  it("switching off keeps the tag's private notes (PUT is a full replace)", async () => {
    const api = fakeApi([tagRow({ notes: "keep me" })]);
    render(<Editor apiBase={BASE} sessionUrl={SESSION} fetch={api.fetch} initialTagId="demo00000002" />);
    await screen.findByRole("heading", { name: "Front door" });
    fireEvent.click(screen.getByRole("button", { name: "Switch off" }));
    await screen.findByRole("button", { name: "Switch on" });
    const put = api.calls.find((c) => c.method === "PUT")!;
    expect(JSON.parse(put.body!)).toMatchObject({ notes: "keep me", enabled: false, revision: 1 });
  });

  it("delete needs a confirm", async () => {
    const api = fakeApi();
    render(<Editor apiBase={BASE} sessionUrl={SESSION} fetch={api.fetch} initialTagId="demo00000002" />);
    await screen.findByRole("heading", { name: "Front door" });
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(api.calls.some((c) => c.method === "DELETE")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Delete tag" }));
    await screen.findByRole("heading", { name: "Tags" });
    expect(api.store.size).toBe(0);
  });
});

describe("form rules", () => {
  const base = { name: "X", type: "open_url" as const, url: "", label: "", title: "", text: "", items: "" };
  it("links must be https or shortcuts", () => {
    expect(actionFrom({ ...base, url: "http://example.com" }).action).toBeNull();
    expect(actionFrom({ ...base, url: "javascript:alert(1)" }).action).toBeNull();
    expect(actionFrom({ ...base, url: "https://example.com" }).action).toEqual({
      type: "open_url",
      params: { url: "https://example.com/", label: "" },
    });
  });
  it("a note needs text or items", () => {
    expect(actionFrom({ ...base, type: "note" }).problems).toHaveLength(1);
    expect(actionFrom({ ...base, type: "note", items: "a\n\nb" }).action).toEqual({
      type: "note",
      params: { title: "", text: "", items: ["a", "b"] },
    });
  });
  it("masks the key", () => {
    expect(maskLink(LINK)).toBe("https://vekbui96.github.io/commons/#/t/demo00000002?k=••••••");
  });
});
