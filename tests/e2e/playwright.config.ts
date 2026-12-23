import { defineConfig, devices } from "@playwright/test";
import { fileURLToPath } from "node:url";

import { findFreePort, hostForUrl, previewHost, previewPort } from "../../tools/local-preview.mjs";

const repositoryRoot = fileURLToPath(new URL("../..", import.meta.url));
const host = previewHost();
const requestedPort = previewPort();
const externalOrigin = process.env.LISBOA_E2E_ORIGIN?.replace(/\/$/, "");
// Playwright owns this port. If the owner's live preview already occupies the
// requested port (normally 5173), probe upward and pass the free port to Vite;
// the shared preview is neither reused nor stopped.
// Workers re-evaluate this file after the dev server has taken the port, so
// the first resolution is handed down through the environment.
const port = externalOrigin
  ? requestedPort
  : Number(process.env.LISBOA_E2E_RESOLVED_PORT) || (await findFreePort(requestedPort, host));
process.env.LISBOA_E2E_RESOLVED_PORT = String(port);
const origin = externalOrigin ?? `http://${hostForUrl(host)}:${port}`;

/**
 * W15 end-to-end suite.
 *
 * Run from the repository root:
 *   npx playwright test -c tests/e2e/playwright.config.ts
 *
 * The suite owns its Vite dev server on the configured game port. Set
 * LISBOA_PORT (and optionally LISBOA_HOST) to move every local check away
 * from the owner's preview. The config probes for a free port and passes the
 * result explicitly to Vite, so an occupied 5173 is never reused or killed.
 * Set LISBOA_E2E_ORIGIN only when intentionally testing an already-running
 * checkout. Chromium runs with `--enable-unsafe-swiftshader` for headless
 * reproducibility, matching `npm run smoke`; that means fps numbers from
 * these runs are software-rasterizer numbers, not GPU benchmarks.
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
    launchOptions: {
      args:
        process.env.LISBOA_E2E_METAL === "1" && process.platform === "darwin"
          ? ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"]
          : ["--enable-unsafe-swiftshader"],
    },
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 720 } },
    },
  ],
  webServer: {
    command: `npm run dev -- --host ${host} --port ${port} --strictPort`,
    cwd: repositoryRoot,
    url: origin,
    reuseExistingServer: Boolean(externalOrigin),
    timeout: 60_000,
  },
});
