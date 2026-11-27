import { describe, expect, it } from "vitest";
import { backupLookup, decryptEntry, lookupFallback } from "../src/api/fallback";
import { safeUrl, isTagId, isTagKey, parsePublicTag } from "../src/parse";
import { encryptEntry, sha256Hex } from "./fakes";

// docs/nfc-controls-contract.md, "Static backup copy": the test vector.
const ID = "k7m2q9xpa3b4";
const KEY = "AAAAAAAAAAAAAAAAAAAAAAAA";
const PLAIN = {
  id: "k7m2q9xpa3b4",
  name: "Fridge note",
  action: { type: "note" as const, params: { title: "Hi", text: "Milk", items: [] as string[] } },
};
const VECTOR = {
  keyHash: "1bda9f0aed80857d43c9329457f28b1ca29f736a0c539901e1ba16a909eb07b4",
  lookup: "053499967efe7c1f17b9ac389be2d955da6df3d0dff73b01beb6f342772583ba",
  iv: "grJ_jyV7Mhx5lyMC",
  data: "y_ia3OGX_arKiWGrETB8SeiHjrvKvuaqHcxYB8HCDvp1oc7pHf-RcMtbLAI230gWd1m84Q3y5uMh4JWbgwniqWxLivzwKcCcxNg9zTRnJmYCVlqxFzUtme2gqtrVKk2W4GBI0F8c6SU2mRbCo8I610JW213xN6V0BZF0d8q5ok-nViJ0",
};

describe("backup copy: the contract's test vector", () => {
  it("keyHash and lookup", async () => {
    expect(await sha256Hex(KEY)).toBe(VECTOR.keyHash);
    expect(await backupLookup(ID, KEY)).toBe(VECTOR.lookup);
  });

  it("decrypts the vector to the plaintext tag", async () => {
    const tag = await decryptEntry(ID, KEY, { iv: VECTOR.iv, data: VECTOR.data });
    expect(tag).toEqual({
      id: ID,
      name: "Fridge note",
      action: { type: "note", params: { title: "Hi", text: "Milk" } },
    });
  });

  it("our test encrypter makes the same bytes as the server", async () => {
    expect(await encryptEntry(ID, KEY, PLAIN)).toEqual({
      lookup: VECTOR.lookup,
      entry: { iv: VECTOR.iv, data: VECTOR.data },
    });
  });

  it("a wrong key, a wrong id or tampered data decrypts to nothing", async () => {
    expect(await decryptEntry(ID, "BBBBBBBBBBBBBBBBBBBBBBBB", VECTOR)).toBeNull();
    expect(await decryptEntry("k7m2q9xpa3b5", KEY, VECTOR)).toBeNull();
    expect(await decryptEntry(ID, KEY, { iv: VECTOR.iv, data: VECTOR.data.replace(/^y/, "z") })).toBeNull();
  });

  it("lookupFallback finds the entry by lookup, and refuses another version", async () => {
    const doc = { version: 1, tags: { [VECTOR.lookup]: { iv: VECTOR.iv, data: VECTOR.data } } };
    const f = (async () => new Response(JSON.stringify(doc))) as unknown as typeof fetch;
    expect((await lookupFallback("https://b.test/tags.json", ID, KEY, { fetch: f }))?.name).toBe(
      "Fridge note",
    );
    const v2 = (async () => new Response(JSON.stringify({ ...doc, version: 2 }))) as unknown as typeof fetch;
    expect(await lookupFallback("https://b.test/tags.json", ID, KEY, { fetch: v2 })).toBeNull();
  });
});

describe("ids, keys and links", () => {
  it("ids and keys", () => {
    expect(isTagId("k7m2q9xpa3b4")).toBe(true);
    expect(isTagId("front-door")).toBe(true);
    expect(isTagId("Front")).toBe(false);
    expect(isTagId("a".repeat(33))).toBe(false);
    expect(isTagKey(KEY)).toBe(true);
    expect(isTagKey(KEY + "A")).toBe(false);
  });

  it.each([
    ["https://example.com/menu", true],
    ["https://user:pw@example.com/", false],
    ["http://example.com/", false],
    ["javascript:alert(1)", false],
    ["data:text/html,hi", false],
    ["shortcuts://run-shortcut?name=Lights", true],
    ["shortcuts://run-shortcut?name=Lights&input=text&text=on", true],
    ["shortcuts://run-shortcut?name=Lights&input=clipboard", false],
    ["shortcuts://run-shortcut?name=Lights&text=on", false],
    ["shortcuts://open-shortcut?name=Lights", false],
    ["shortcuts://run-shortcut?name=A&name=B", false],
    ["https://example.com/" + "a".repeat(2000), false],
  ])("safeUrl(%s) allowed: %s", (url, ok) => {
    expect(safeUrl(url) !== null).toBe(ok);
  });

  it("drops a tag whose open_url isn't allowed", () => {
    expect(
      parsePublicTag({
        id: ID,
        name: "x",
        action: { type: "open_url", params: { url: "http://x.test", label: "" } },
      }),
    ).toBeNull();
  });
});
