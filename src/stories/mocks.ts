/**
 * Storybook only: synthetic tags and in-memory fakes for the gateway and the
 * private API. Stories never reach commons-api or commons-public: every
 * component gets `mockFetch`, which answers from memory and throws for any
 * host that isn't a `.example.test` fake. Ids and keys are fake.
 */
import type { Action, Run, Tag } from "../types";

export const GATEWAY = "https://gateway.example.test/public/v1";
export const API_BASE = "https://commons.example.test/api/apps/nfc-controls/";
export const SESSION_URL = "https://commons.example.test/api/session";

export const DEMO_ID = "demo00000001";
export const DEMO_KEY = "demoKEY_demoKEY_demoKEY1"; // 24 chars, fake

const FAKE_HOST = /^https:\/\/[a-z0-9.-]+\.example\.test\//;

type Answer = { status: number; body?: unknown } | "network" | "hang";
export type Route = (method: string, url: string, body: unknown) => Answer;

/** A fetch that answers from `route` (after `delay` ms) and refuses every real host. */
export function mockFetch(route: Route, delay = 150): typeof fetch {
  return (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input instanceof Request ? input.url : input);
    if (!FAKE_HOST.test(url)) throw new Error(`stories: refused a real request to ${url}`);
    const method = (init.method ?? "GET").toUpperCase();
    let body: unknown = null;
    if (typeof init.body === "string") {
      try {
        body = JSON.parse(init.body);
      } catch {
        body = init.body;
      }
    }
    const answer = route(method, url, body);
    if (answer === "hang") return new Promise<Response>(() => {});
    await new Promise((r) => setTimeout(r, delay));
    if (answer === "network") throw new TypeError("Failed to fetch");
    return new Response(answer.body === undefined ? null : JSON.stringify(answer.body), {
      status: answer.status,
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof fetch;
}

const ok = (body: Record<string, unknown> = {}) => ({ status: 200, body: { ok: true, ...body } });
const fail = (status: number, error: string) => ({ status, body: { ok: false, error } });

// ------------------------------------------------------------------ actions

export const OPEN: Action = {
  type: "open_url",
  params: { url: "https://example.com/menu", label: "Open the menu" },
};
export const SHORTCUT: Action = {
  type: "open_url",
  params: { url: "shortcuts://run-shortcut?name=Lights", label: "Lights" },
};
export const LOG: Action = { type: "log", params: { label: "Fed the cat" } };
export const NOTE: Action = {
  type: "note",
  params: {
    title: "Wi-Fi",
    text: "Network: guest-demo\n\nPassword: demo-pass-1234",
    items: ["Ask at the desk if it drops", "2.4 GHz only"],
  },
};

// ------------------------------------------------------------------ gateway

export interface GatewayOptions {
  action?: Action;
  name?: string;
  get?: "ok" | "unavailable" | "down" | "hang";
  run?: "ok" | "rate_limited" | "busy" | "down" | "hang";
}

/** The public gateway for one fake tag. */
export function gatewayFetch(opts: GatewayOptions = {}): typeof fetch {
  const { action = LOG, name = "Cat food", get = "ok", run = "ok" } = opts;
  return mockFetch((method, url) => {
    if (method === "GET" && url === `${GATEWAY}/nfc/t/${DEMO_ID}`) {
      if (get === "hang") return "hang";
      if (get === "down") return "network";
      if (get === "unavailable") return fail(404, "tag_unavailable");
      return ok({ tag: { id: DEMO_ID, name, action } });
    }
    if (method === "POST" && url === `${GATEWAY}/nfc/t/${DEMO_ID}/run`) {
      if (run === "hang") return "hang";
      if (run === "down") return "network";
      if (run === "rate_limited")
        return { status: 429, body: { ok: false, error: "rate_limited", retryAfter: 30 } };
      if (run === "busy") return { status: 503, body: { ok: false, error: "busy", retryAfter: 90 } };
      return ok({ run: { at: "2026-12-05T09:00:00.000Z", ok: true, message: "Logged. That's 4 today." } });
    }
    return fail(404, "not_found");
  }, 400);
}

// ------------------------------------------------------------------ private API

const link = (id: string) => `https://example.test/commons/#/t/${id}?k=${DEMO_KEY}`;

function tag(id: string, name: string, action: Action, extra: Partial<Tag> = {}): Tag {
  return {
    id,
    name,
    enabled: true,
    notes: "",
    action,
    public: true,
    publicLink: link(id),
    revision: 1,
    createdAt: "2026-11-20T10:00:00.000Z",
    updatedAt: "2026-11-20T10:00:00.000Z",
    lastRun: null,
    runCount: 0,
    count: 0,
    inBackup: action.type !== "log",
    ...extra,
  };
}

const run = (id: number, at: string, ok: boolean, via: string, message: string): Run => ({
  id,
  at,
  ok,
  via,
  message,
});

export const RUNS: Run[] = [
  run(5, "2026-12-05T08:12:00.000Z", true, "public", "Counted"),
  run(4, "2026-12-04T19:40:00.000Z", true, "public", "Counted"),
  run(3, "2026-12-04T07:55:00.000Z", false, "public", "Too many taps"),
  run(2, "2026-12-03T18:02:00.000Z", true, "editor", "Counted"),
  run(1, "2026-12-03T07:30:00.000Z", true, "public", "Counted"),
];

export function sampleTags(): Tag[] {
  return [
    tag("demo00000001", "Cat food", LOG, { count: 4, runCount: 12, lastRun: RUNS[0]! }),
    tag("demo00000002", "Front door: Wi-Fi", NOTE, { runCount: 31, lastRun: RUNS[1]! }),
    tag("demo00000003", "Lights", SHORTCUT, { runCount: 7 }),
    tag("demo00000004", "Cafe menu", OPEN, { enabled: false, inBackup: false }),
  ];
}

export interface ApiOptions {
  tags?: Tag[];
  /** "error": every list read fails; "hang": reads never answer; "down": the network fails. */
  list?: "ok" | "error" | "hang" | "down";
  /** "hang": writes never answer (the busy/disabled state); "error": writes fail. */
  write?: "ok" | "hang" | "error";
  runs?: Run[] | "hang";
  backup?: "ok" | "dirty" | "failed" | "off";
}

/** The private commons-api app, in memory. */
export function apiFetch(opts: ApiOptions = {}): typeof fetch {
  const store = new Map((opts.tags ?? sampleTags()).map((t) => [t.id, t]));
  let next = 10;
  return mockFetch((method, url, body) => {
    if (url === SESSION_URL) return ok({ csrfToken: "fake-csrf-token" });
    if (!url.startsWith(API_BASE)) return fail(404, "not_found");
    const path = url.slice(API_BASE.length);
    const reading = method === "GET";
    if (reading && opts.list === "hang") return "hang";
    if (reading && opts.list === "down") return "network";
    if (reading && opts.list === "error") return fail(500, "internal");
    if (!reading && opts.write === "hang") return "hang";
    if (!reading && opts.write === "error") return fail(409, "revision_mismatch");

    if (path === "status") {
      const b = opts.backup ?? "ok";
      return ok({
        backup: {
          configured: b !== "off",
          publishedAt: b === "off" ? null : "2026-12-05T08:00:00.000Z",
          dirty: b === "dirty",
          lastError: b === "failed" ? "push failed" : null,
        },
      });
    }
    if (reading && path === "tags") return ok({ tags: [...store.values()] });
    if (method === "POST" && path === "tags") {
      const b = body as { name: string; action: Action };
      const t = tag(`demo000000${next++}`, b.name, b.action);
      store.set(t.id, t);
      return { status: 201, body: { ok: true, tag: t } };
    }
    const m = /^tags\/([a-z0-9-]+)(\/.*)?$/.exec(path.split("?")[0]!);
    const t = m ? store.get(m[1]!) : undefined;
    if (!m || !t) return fail(404, "tag_not_found");
    const rest = m[2] ?? "";
    if (reading && rest === "") return ok({ tag: t });
    if (reading && rest === "/runs") {
      if (opts.runs === "hang") return "hang";
      return ok({ runs: opts.runs ?? (t.runCount ? RUNS : []), nextBefore: null });
    }
    if (method === "PUT" && rest === "") {
      const b = body as Partial<Tag>;
      const saved = { ...t, ...b, revision: t.revision + 1 } as Tag;
      store.set(t.id, saved);
      return ok({ tag: saved });
    }
    if (method === "POST" && rest === "/reset") {
      const saved = { ...t, count: 0 };
      store.set(t.id, saved);
      return ok({ tag: saved });
    }
    if (method === "POST" && rest === "/public/rotate")
      return ok({ tag: { ...t, revision: t.revision + 1 } });
    if (method === "DELETE" && rest === "") {
      store.delete(t.id);
      return ok();
    }
    return fail(404, "not_found");
  });
}
