/**
 * The shared design system check.
 *
 * 1. Our CSS never restyles a ui-* class, imports components only from the package, and
 *    sets no component styling (backgrounds, boxes, radii) outside STYLE_EXCEPTIONS.
 * 2. Every ui-* class the markup uses exists in the package (catches typos and removals).
 * 3. Version drift: the pin is a github tag of the design system, the installed copy is that
 *    version, and no newer tag exists. Offline-safe: locally a newer tag or no network is a
 *    warning; in CI (CI set) both fail.
 */
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { COMPONENT_PROPS, DS_PACKAGE, DS_REPO, STYLE_EXCEPTIONS } from "./design-system";

const ROOT = resolve(__dirname, "..");
const SRC = join(ROOT, "src");
const DS = join(ROOT, "node_modules", ...DS_PACKAGE.split("/"));
const CI = Boolean(process.env.CI);

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)],
  );
}
const rel = (f: string) => relative(ROOT, f).replace(/\\/g, "/");
const cssFiles = walk(SRC).filter((f) => f.endsWith(".css"));
const markupFiles = walk(SRC).filter((f) => /\.tsx?$/.test(f));

/** [selector, declarations] for every rule, @media blocks unwrapped. */
function rules(css: string): [string, string][] {
  const out: [string, string][] = [];
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/@import[^;]+;/g, "");
  const walkBlock = (t: string) => {
    let i = 0;
    while (i < t.length) {
      const open = t.indexOf("{", i);
      if (open < 0) return;
      let depth = 0;
      let close = open;
      for (; close < t.length; close++) {
        if (t[close] === "{") depth++;
        else if (t[close] === "}" && --depth === 0) break;
      }
      const prelude = t.slice(i, open).trim();
      const body = t.slice(open + 1, close);
      if (prelude.startsWith("@media")) walkBlock(body);
      else if (!prelude.startsWith("@")) out.push([prelude.replace(/\s+/g, " "), body]);
      i = close + 1;
    }
  };
  walkBlock(text);
  return out;
}

describe("component styling lives in the design system", () => {
  it.each(cssFiles.map(rel))("%s does not restyle ui-* classes", (file) => {
    const sel = rules(readFileSync(join(ROOT, file), "utf8")).map(([s]) => s);
    expect(sel.filter((s) => /\.ui-/.test(s))).toEqual([]);
  });

  // src/page.css is the standalone page's host: it loads the theme itself.
  it.each(cssFiles.map(rel))("%s imports components only from the package", (file) => {
    const imports = [...readFileSync(join(ROOT, file), "utf8").matchAll(/@import\s+["']([^"']+)["']/g)].map(
      (m) => m[1]!,
    );
    const allowed = file === "src/page.css" ? `${DS_PACKAGE}/` : `${DS_PACKAGE}/components/`;
    expect(imports.filter((i) => !i.startsWith(allowed))).toEqual([]);
  });

  it.each(cssFiles.map(rel))("%s sets no component styling outside the documented exceptions", (file) => {
    const found: string[] = [];
    for (const [selector, body] of rules(readFileSync(join(ROOT, file), "utf8"))) {
      const props = [...body.matchAll(/(?:^|;)\s*([a-z-]+)\s*:/g)].map((m) => m[1]!);
      const styling = props.filter((p) => COMPONENT_PROPS.test(p));
      if (!styling.length) continue;
      const parts = selector.split(",").map((s) => s.trim());
      const unexplained = parts.filter((p) => !(p in STYLE_EXCEPTIONS));
      if (unexplained.length) found.push(`${unexplained.join(", ")} { ${styling.join(", ")} }`);
    }
    expect(found).toEqual([]);
  });

  it("every documented exception is still used", () => {
    const all = cssFiles.map((f) => readFileSync(f, "utf8")).join("\n");
    for (const sel of Object.keys(STYLE_EXCEPTIONS)) expect(all, sel).toContain(sel + " ");
  });

  it("markup sets no inline colours or fonts", () => {
    const found = markupFiles.flatMap((f) =>
      readFileSync(f, "utf8")
        .split("\n")
        .map((line, i) => [line, i] as const)
        .filter(([line]) => /#[0-9a-fA-F]{6}\b|\brgba?\(|\bhsla?\(|fontFamily\s*:/.test(line))
        .map(([line, i]) => `${rel(f)}:${i + 1} ${line.trim()}`),
    );
    expect(found).toEqual([]);
  });

  it("every ui-* class in the markup exists in the package", () => {
    const shipped = readFileSync(join(DS, "dist", "components.css"), "utf8");
    const used = new Set(
      markupFiles.flatMap((f) => [...readFileSync(f, "utf8").matchAll(/\bui-[a-z0-9_-]+/g)].map((m) => m[0])),
    );
    expect([...used].filter((c) => !shipped.includes(`.${c}`))).toEqual([]);
  });
});

/** "1.2.3" -> comparable tuple. */
const semver = (v: string) => v.split(".").map(Number) as [number, number, number];
const newer = (a: string, b: string) => {
  const [x, y] = [semver(a), semver(b)];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i]! > y[i]!;
  return false;
};

describe("design system version", () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as {
    dependencies?: Record<string, string>;
  };
  const spec = pkg.dependencies?.[DS_PACKAGE] ?? "";
  const pinned = spec.match(/^github:vekbui96\/design-system#v(\d+\.\d+\.\d+)$/)?.[1];

  it("is pinned to a release tag (github:vekbui96/design-system#vX.Y.Z)", () => {
    expect(spec).toMatch(/^github:vekbui96\/design-system#v\d+\.\d+\.\d+$/);
  });

  it("the installed copy is the pinned version (run npm install after changing the pin)", () => {
    const installed = JSON.parse(readFileSync(join(DS, "package.json"), "utf8")) as { version: string };
    expect(installed.version).toBe(pinned);
  });

  it("the pin is the latest tag (warns locally, fails in CI)", () => {
    let tags: string[];
    try {
      tags = execFileSync("git", ["ls-remote", "--tags", "--refs", DS_REPO], {
        encoding: "utf8",
        timeout: 15000,
        stdio: ["ignore", "pipe", "ignore"],
      })
        .split("\n")
        .map((l) => l.match(/refs\/tags\/v(\d+\.\d+\.\d+)$/)?.[1])
        .filter((v): v is string => Boolean(v));
    } catch {
      if (CI) throw new Error("could not list the design system's tags");
      console.warn("design system: offline, skipped the latest-tag check");
      return;
    }
    expect(tags.length, "the design system has release tags").toBeGreaterThan(0);
    const latest = tags.reduce((a, b) => (newer(b, a) ? b : a));
    if (pinned && newer(latest, pinned)) {
      const msg = `design system v${pinned} is pinned but v${latest} is out: update the pin in package.json`;
      if (CI) throw new Error(msg);
      console.warn("WARNING: " + msg);
    }
  });
});
