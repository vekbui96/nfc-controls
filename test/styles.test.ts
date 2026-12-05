import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { COLOUR_ROLES, SCALE } from "./roles";

const files = ["../src/styles.css", "../src/editor/editor.css"];

describe.each(files)("%s uses only Commons tokens", (file) => {
  const css = readFileSync(resolve(__dirname, file), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/@import[^;]+;/g, "");

  it("every var() is a listed role or scale token", () => {
    const used = [...new Set([...css.matchAll(/var\((--[a-z0-9-]+)/g)].map((m) => m[1]!))];
    expect(used.filter((v) => !COLOUR_ROLES.includes(v) && !SCALE.test(v))).toEqual([]);
  });

  it("defines no custom properties of its own", () => {
    expect(css).not.toMatch(/(^|[;{\s])--[a-z0-9-]+\s*:/);
  });

  it("has no colour literals or font names", () => {
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(css).not.toMatch(/\b(rgb|rgba|hsl|hsla|oklch|color-mix)\(/);
    expect(css).not.toMatch(/font-family:(?!\s*var\()/);
  });

  it("has no px lengths beyond hairlines and focus rings", () => {
    expect(
      [...css.matchAll(/(?<![\w.-])(\d*\.?\d+)px\b/g)].map((m) => m[0]).filter((p) => !/^[012]px$/.test(p)),
    ).toEqual([]);
  });

  it("hover styles only under (hover: hover)", () => {
    const outside = css.replace(/@media \(hover: hover\) \{[\s\S]*?\n\}/g, "");
    expect(outside).not.toMatch(/:hover/);
  });
});

describe("tap targets", () => {
  const runner = readFileSync(resolve(__dirname, "../src/runner/Runner.tsx"), "utf8");
  const button = readFileSync(
    resolve(__dirname, "../node_modules/@vekbui96/design-system/dist/components/button.css"),
    "utf8",
  );
  it("buttons are at least 44px (--tap); the Run button is ui-button--lg (--tap + --space-5, 64px)", () => {
    expect(button).toMatch(/\.ui-button \{[^}]*min-height: var\(--tap\)/);
    expect(button).toMatch(/\.ui-button--lg \{[^}]*min-height: calc\(var\(--tap\) \+ var\(--space-5\)\)/);
    expect(runner).toMatch(/ui-button ui-button--lg ui-button--block/);
  });
});
