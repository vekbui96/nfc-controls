import { defineConfig } from "@playwright/test";

// Builds first (npm run build), then: npx playwright test. Fake gateway + API: e2e/server.mjs.
export default defineConfig({
  testDir: "e2e",
  timeout: 30000,
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: "http://127.0.0.1:4319",
    browserName: "chromium",
    deviceScaleFactor: 1.25,
  },
  projects: [
    { name: "phone", use: { viewport: { width: 390, height: 844 }, hasTouch: true } },
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
  ],
  webServer: {
    command: "node e2e/server.mjs",
    url: "http://127.0.0.1:4319/harness.html",
    reuseExistingServer: !process.env.CI,
  },
});
