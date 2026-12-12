import { defineConfig, devices } from "@playwright/test";
import { fileURLToPath } from "node:url";

import localPreview from "../../tools/local-preview.json" with { type: "json" };

const repositoryRoot = fileURLToPath(new URL("../..", import.meta.url));
const origin = process.env.LISBOA_E2E_ORIGIN ?? `http://${localPreview.host}:${localPreview.port}`;

/**
 * W15 end-to-end suite.
 *
 * Run from the repository root:
 *   npx playwright test -c tests/e2e/playwright.config.ts
 *
 * The suite owns its Vite dev server on the game port, so an occupied
 * port fails loudly unless the caller explicitly sets LISBOA_E2E_ORIGIN
 * to the shared local origin. This avoids silently testing an
 * older checkout. Chromium runs with `--enable-unsafe-swiftshader` for
 * headless reproducibility, matching `npm run smoke`; that means fps numbers
 * from these runs are software-rasterizer numbers, not GPU benchmarks.
 */
export default defineConfig({
  testDir: ".",
  testMatch: ["*.spec.ts"],
  fullyParallel: false,
  workers: 1,
  timeout: 180_000,
  expect: { timeout: 10_000 },
  reporter: [
    ["list"],
    ["json", { outputFile: "../../test-results/e2e/results.json" }],
    ["html", { outputFolder: "../../test-results/playwright-report", open: "never" }],
  ],
  outputDir: "../../test-results/e2e",
  use: {
    baseURL: origin,
    viewport: { width: 1280, height: 720 },
    trace: { mode: "retain-on-failure", screenshots: false },
    video: "off",
    screenshot: "off",
    launchOptions: { args: ["--enable-unsafe-swiftshader"] },
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 720 } },
    },
  ],
  webServer: {
    command: "npm run dev",
    cwd: repositoryRoot,
    url: origin,
    reuseExistingServer: process.env.LISBOA_E2E_ORIGIN === origin,
    timeout: 60_000,
  },
});
