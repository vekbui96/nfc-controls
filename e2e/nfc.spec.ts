import { expect, test, type Page } from "@playwright/test";

// Fake ids and keys only (e2e/server.mjs). The gateway is on another origin
// (localhost vs 127.0.0.1), so the runner's CORS path is exercised for real.
const KEY = "demoKEY_demoKEY_demoKEY1";
const GW = "http://localhost:4319/gw/public/v1";
const BACKUP = "http://localhost:4319/backup/nfc-public.json";
const SCHEMES = ["light", "dark"] as const;

function runnerUrl(tagId: string, extra: Record<string, unknown> = {}) {
  const opts = {
    mode: "runner",
    source: "public",
    tagId,
    tagKey: KEY,
    apiBase: GW,
    fallbackUrl: BACKUP,
    ...extra,
  };
  return "/harness.html#" + encodeURIComponent(JSON.stringify(opts));
}

const EDITOR =
  "/harness.html#" +
  encodeURIComponent(
    JSON.stringify({
      mode: "editor",
      source: "private",
      apiBase: "/api/apps/nfc-controls/",
      sessionUrl: "/api/session",
    }),
  );

async function shot(page: Page, name: string, scheme: string) {
  const project = test.info().project.name;
  await page.screenshot({ path: `e2e/screenshots/${project}-${name}-${scheme}.png`, fullPage: true });
}

async function noConsoleErrors(page: Page) {
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(e.message));
  return errors;
}

const runner = (page: Page) => page.locator("nfc-controls");
const run = (page: Page) => runner(page).locator("button[data-run]");

for (const scheme of SCHEMES) {
  test.describe(`runner (${scheme})`, () => {
    test.beforeEach(async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.route("https://example.com/**", (r) =>
        r.fulfill({ contentType: "text/html", body: "<h1>Landed on example.com</h1>" }),
      );
    });

    test("loading", async ({ page }) => {
      await page.goto(runnerUrl("demoslow0001"));
      await expect(runner(page).locator("[data-state=loading]")).toBeVisible();
      await shot(page, "1-loading", scheme);
    });

    test("ready, running, done (log)", async ({ page }) => {
      const errors = await noConsoleErrors(page);
      let posts = 0;
      page.on("request", (r) => r.method() === "POST" && r.url().includes("/run") && posts++);
      await page.goto(runnerUrl("demolog00001"));
      await expect(runner(page).getByRole("heading", { name: "Fed the cat" })).toBeVisible();
      await shot(page, "2-ready", scheme);
      const box = await run(page).boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(64);
      await page.waitForTimeout(300);
      expect(posts).toBe(0); // nothing runs on load
      await run(page).click();
      await expect(runner(page).getByText("Logged", { exact: true })).toBeVisible();
      await expect(run(page)).toHaveText("Log");
      await shot(page, "4-done", scheme);
      expect(posts).toBe(1);
      expect(errors).toEqual([]);
    });

    test("running", async ({ page }) => {
      await page.goto(runnerUrl("demolog00002"));
      await run(page).click();
      await expect(run(page)).toBeDisabled();
      await expect(run(page)).toContainText("Logging");
      await shot(page, "3-running", scheme);
    });

    test("failed (rate limited)", async ({ page }) => {
      await page.goto(runnerUrl("demolog00003"));
      await run(page).click();
      await expect(runner(page).getByText("Too many taps right now. Try again in 40 seconds.")).toBeVisible();
      await shot(page, "5-failed", scheme);
    });

    test("note", async ({ page }) => {
      await page.goto(runnerUrl("demonote0001"));
      await run(page).click();
      await expect(runner(page).getByText("Password: demo-pass-1234", { exact: false })).toBeVisible();
      await shot(page, "6-note", scheme);
    });

    test("open link navigates after the tap", async ({ page }) => {
      await page.goto(runnerUrl("demoopen0001"));
      await expect(runner(page).getByText("Goes to example.com.")).toBeVisible();
      await run(page).click();
      await expect(page.getByRole("heading", { name: "Landed on example.com" })).toBeVisible();
    });

    test("unavailable (wrong key)", async ({ page }) => {
      await page.goto(runnerUrl("demolog00001", { tagKey: "wrongKEY_wrongKEY_wrong1" }));
      await expect(runner(page).getByRole("heading", { name: "This tag isn't available." })).toBeVisible();
      await shot(page, "7-unavailable", scheme);
    });

    test("server down, no backup copy: unreachable", async ({ page }) => {
      await page.goto(runnerUrl("demodown0001"));
      await expect(
        runner(page).getByRole("heading", { name: "This tag can't be reached right now." }),
      ).toBeVisible();
      await expect(runner(page).getByRole("button", { name: "Try again" })).toBeVisible();
      await shot(page, "8-unreachable", scheme);
    });

    test("server down: the backup copy opens the link, uncounted", async ({ page }) => {
      await page.goto(runnerUrl("demodown0002"));
      await expect(runner(page).getByText(/server is offline, so this is a saved copy/)).toBeVisible();
      await shot(page, "9-fallback", scheme);
      await run(page).click();
      await expect(page.getByRole("heading", { name: "Landed on example.com" })).toBeVisible();
    });
  });

  test.describe(`editor (${scheme})`, () => {
    test.beforeEach(async ({ page, request }) => {
      await request.post("/__reset");
      await page.emulateMedia({ colorScheme: scheme });
    });

    test("list, create, copy link", async ({ page, context }) => {
      const errors = await noConsoleErrors(page);
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      await page.goto(EDITOR);
      const el = runner(page);
      await expect(el.getByRole("button", { name: /Fed the cat/ })).toBeVisible();
      await shot(page, "e1-list", scheme);
      await el.getByRole("button", { name: "New tag" }).click();
      await el.getByLabel("Name", { exact: true }).fill("Desk: focus");
      await el.getByLabel(/^Link/).fill("https://example.com/focus");
      await shot(page, "e2-new", scheme);
      await el.getByRole("button", { name: "Make tag" }).click();
      await expect(el.getByText(/Tag made/)).toBeVisible();
      await expect(el.getByTestId("link")).toHaveText(/\?k=••••••$/);
      const html = await page.evaluate(() => document.querySelector("nfc-controls")!.shadowRoot!.innerHTML);
      expect(html).not.toContain("demoKEY_demoKEY_newnew01");
      await el.getByRole("button", { name: "Copy link" }).click();
      await expect(el.getByRole("button", { name: "Copied" })).toBeVisible();
      expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(
        "?k=demoKEY_demoKEY_newnew01",
      );
      await shot(page, "e3-detail", scheme);
      expect(errors).toEqual([]);
    });
  });
}

test("cold load under Fast 4G: skeleton < 1 s, Run ready < 2 s", async ({ page, context }) => {
  test.skip(test.info().project.name !== "phone", "phone only");
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
  // Fast 4G-ish: 9 Mbps down, 1.5 Mbps up, 150 ms RTT (+150 ms fake API latency).
  await cdp.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: 150,
    downloadThroughput: (9 * 1024 * 1024) / 8,
    uploadThroughput: (1.5 * 1024 * 1024) / 8,
  });
  const start = Date.now();
  await page.goto(runnerUrl("demolog00001"), { waitUntil: "commit" });
  await expect(runner(page).locator("[data-state]")).toBeAttached({ timeout: 5000 });
  const skeleton = Date.now() - start;
  await expect(run(page)).toBeEnabled({ timeout: 5000 });
  const interactive = Date.now() - start;
  console.log(`cold load: skeleton ${skeleton} ms, Run ready ${interactive} ms`);
  expect(skeleton).toBeLessThan(1000 + 600); // + harness page and its tokens/fonts round trips
  expect(interactive).toBeLessThan(2000);
});
