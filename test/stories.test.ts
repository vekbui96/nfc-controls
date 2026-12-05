/**
 * The component library check: every shared component has a Storybook story,
 * and stories stay on fakes (never a real host).
 *
 *   shared component = a PascalCase function exported from a src/**\/*.tsx file
 *                      (story files and src/stories/ helpers aside)
 *   has a story      = some *.stories.tsx file uses it as `component: Name` or renders `<Name`
 *
 * Button variants are design-system classes (ui-button--*); each one the app uses must appear in a story.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = resolve(__dirname, "../src");

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)],
  );
}

const files = walk(SRC);
const rel = (f: string) => relative(SRC, f).replace(/\\/g, "/");
const isStory = (f: string) => /\.stories\.tsx?$/.test(f);
const stories = files.filter(isStory);
const storyText = stories.map((f) => readFileSync(f, "utf8")).join("\n");

const components = files
  .filter((f) => f.endsWith(".tsx") && !isStory(f) && !rel(f).startsWith("stories/"))
  .flatMap((f) =>
    [...readFileSync(f, "utf8").matchAll(/^export function ([A-Z]\w*)/gm)].map((m) => ({
      file: rel(f),
      name: m[1]!,
    })),
  );

describe("Storybook coverage", () => {
  it("finds the shared components and the stories", () => {
    expect(components.length).toBeGreaterThan(0);
    expect(stories.length).toBeGreaterThan(0);
  });

  it("every shared component has a story", () => {
    const missing = components.filter(
      ({ name }) =>
        !new RegExp(`component:\\s*${name}\\b`).test(storyText) &&
        !new RegExp(`<${name}[\\s/>]`).test(storyText),
    );
    expect(missing.map((c) => `${c.file}: ${c.name}`)).toEqual([]);
  });

  it("every button variant the app uses appears in a story", () => {
    const app = components.map(({ file }) => readFileSync(join(SRC, file), "utf8")).join("\n");
    const variants = [...new Set([...app.matchAll(/\b(ui-button--[a-z-]+)/g)].map((m) => m[1]!))];
    expect(variants.length).toBeGreaterThan(0);
    expect(variants.filter((v) => !new RegExp(`\\b${v}\\b`).test(storyText))).toEqual([]);
  });
});

describe("stories stay on fakes", () => {
  const sources = [...stories, ...files.filter((f) => rel(f).startsWith("stories/"))];
  it.each(sources.map(rel))("%s names no real host", (name) => {
    const text = readFileSync(join(SRC, name), "utf8");
    expect(text).not.toMatch(/\.ts\.net|:8445|:10000|github\.io|localhost|127\.0\.0\.1|192\.168\./);
  });
});
