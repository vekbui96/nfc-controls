import { describe, expect, it } from "vitest";
import { getPublicTag, runPublicTag } from "../src/api/gateway";
import { DEMO_ID, DEMO_KEY, GATEWAY, OPEN, fakeFetch, json, publicTag } from "./fakes";

// Contract "Public edge (Cloudflare)": answers that come from Cloudflare, not the
// gateway, are non-JSON. Any non-JSON answer counts as a network error ("down",
// so the runner uses the backup copy); a non-JSON 429 is rate_limited with
// retryAfter from Retry-After, else 60.
const html = (status: number, headers?: Record<string, string>) => ({
  status,
  raw: "<!DOCTYPE html><html><body>error</body></html>",
  ...(headers ? { headers } : {}),
});

const get = (answer: Parameters<typeof fakeFetch>[0]) =>
  getPublicTag(GATEWAY, DEMO_ID, DEMO_KEY, { fetch: fakeFetch(answer).fetch });
const run = (answer: Parameters<typeof fakeFetch>[0]) =>
  runPublicTag(GATEWAY, DEMO_ID, DEMO_KEY, "idem-1", { fetch: fakeFetch(answer).fetch });

describe("gateway client: answers from the Cloudflare edge", () => {
  for (const status of [502, 503, 530, 200, 403, 404]) {
    it(`a non-JSON ${status} is down (tag read and run)`, async () => {
      expect(await get(() => html(status))).toEqual({ kind: "down" });
      expect(await run(() => html(status))).toEqual({ kind: "down" });
    });
  }

  it("a non-JSON 429 is rate_limited, retryAfter from Retry-After, else 60", async () => {
    expect(await get(() => html(429, { "Retry-After": "17" }))).toEqual({
      kind: "rate_limited",
      retryAfter: 17,
    });
    expect(await get(() => html(429))).toEqual({ kind: "rate_limited", retryAfter: 60 });
    expect(await run(() => html(429, { "Retry-After": "5" }))).toEqual({
      kind: "rate_limited",
      retryAfter: 5,
    });
    expect(await run(() => html(429))).toEqual({ kind: "rate_limited", retryAfter: 60 });
  });

  it("a 429 without CORS headers reaches the page as a network error: down", async () => {
    expect(await get(() => "network")).toEqual({ kind: "down" });
    expect(await run(() => "network")).toEqual({ kind: "down" });
  });

  it("the gateway's own JSON answers keep their meaning", async () => {
    const tag = publicTag(OPEN);
    expect((await get(() => json(200, tag))).kind).toBe("ok");
    expect(await get(() => json(404, { ok: false, error: "tag_unavailable" }))).toEqual({
      kind: "unavailable",
    });
    expect(await get(() => json(429, { ok: false, error: "rate_limited", retryAfter: 9 }))).toEqual({
      kind: "rate_limited",
      retryAfter: 9,
    });
    expect(await run(() => json(404, { ok: false, error: "tag_unavailable" }))).toEqual({
      kind: "unavailable",
    });
    expect(await run(() => json(503, { ok: false, error: "busy", retryAfter: 3 }))).toEqual({
      kind: "busy",
      retryAfter: 3,
    });
  });
});
