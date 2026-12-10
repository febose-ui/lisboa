import { defineConfig, devices } from "@playwright/test";
import { fileURLToPath } from "node:url";

const repositoryRoot = fileURLToPath(new URL("../..", import.meta.url));
const port = Number(process.env.LISBOA_E2E_PORT ?? 4180);

/**
 * W15 end-to-end suite.
 *
 * Run from the repository root:
 *   npx playwright test -c tests/e2e/playwright.config.ts
 *
 * The suite owns its Vite dev server and always uses `--strictPort`, so a
 * stale server on the QA port fails loudly instead of silently testing an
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
    baseURL: `http://127.0.0.1:${port}`,
    viewport: { width: 1280, height: 720 },
    trace: "retain-on-failure",
    video: "off",
    screenshot: "only-on-failure",
    launchOptions: { args: ["--enable-unsafe-swiftshader"] },
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 720 } },
    },
  ],
  webServer: {
    command: `npm run dev -- --host 127.0.0.1 --port ${port} --strictPort`,
    cwd: repositoryRoot,
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
