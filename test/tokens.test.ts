import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { COLOUR_ROLES } from "./roles";

const vendor = resolve(__dirname, "../vendor/commons");
const source = JSON.parse(readFileSync(join(vendor, "SOURCE.json"), "utf8")) as {
  commit: string;
  files: Record<string, string>;
};
const commons = process.env.COMMONS_STYLES_DIR || "D:\\projects\\commons\\src\\styles";

describe("vendored Commons tokens (standalone page)", () => {
  it("SOURCE.json matches the vendored files", () => {
    for (const [f, sum] of Object.entries(source.files)) {
      expect(
        createHash("sha256")
          .update(readFileSync(join(vendor, f)))
          .digest("hex"),
        f,
      ).toBe(sum);
    }
  });

  it("every colour role exists in light and both dark blocks", () => {
    const t = readFileSync(join(vendor, "tokens.css"), "utf8");
    const darkBlocks = t.split(/@media \(prefers-color-scheme: dark\)|:root\[data-theme="dark"\]/).slice(1);
    expect(darkBlocks.length).toBeGreaterThanOrEqual(2);
    for (const role of COLOUR_ROLES) {
      expect(t, role).toMatch(new RegExp(role + "\\s*:"));
      for (const b of darkBlocks) expect(b, role + " (dark)").toMatch(new RegExp(role + "\\s*:"));
    }
  });

  it("warns (does not fail) when the Commons copy has moved on", () => {
    if (!existsSync(join(commons, "tokens.css"))) return;
    const stale = Object.entries(source.files).filter(([f, sum]) => {
      const p = join(commons, f);
      return !existsSync(p) || createHash("sha256").update(readFileSync(p)).digest("hex") !== sum;
    });
    if (stale.length)
      console.warn(
        "vendor/commons is out of date (run npm run sync-tokens): " + stale.map(([f]) => f).join(", "),
      );
    expect(true).toBe(true);
  });
});
