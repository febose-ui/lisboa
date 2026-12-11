// node tools/play/run.mjs <scenario.mjs> [outDir] [--query=...] [--size=1440x900] [--video]
// Launches Metal Chromium on the dev server, then calls the scenario's default export with
// { page, canvas, out, shot, qa, hold, wait, log, errors }. Game-canvas screenshots only.
import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "@playwright/test";
import localPreview from "../local-preview.json" with { type: "json" };

const [scenarioPath, outArg] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const flag = (name, fallback) =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const origin = process.env.LISBOA_ORIGIN ?? `http://${localPreview.host}:${localPreview.port}`;
const out = outArg ?? ".cache/play/run";
const [width, height] = flag("size", "1440x900").split("x").map(Number);
await mkdir(out, { recursive: true });
const browser = await chromium.launch({
  args:
    process.platform === "darwin"
      ? ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"]
      : ["--enable-unsafe-swiftshader"],
});
const errors = [];
let code = 0;
try {
  const video = process.argv.includes("--video");
  const context = await browser.newContext({
    viewport: { width, height },
    ...(video ? { recordVideo: { dir: out, size: { width: 960, height: 600 } } } : {}),
  });
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error" || m.type() === "warning") errors.push(`${m.type()}: ${m.text()}`);
  });
  page.on("requestfailed", (r) => errors.push(`requestfailed: ${r.url()}`));
  const query = flag("query", "");
  await page.goto(`${origin}/${query}`);
  const canvas = page.locator("#game canvas[aria-label='Lisbon in 3D']");
  const ctx = {
    page,
    canvas,
    out,
    errors,
    shot: (name, element = canvas) => element.screenshot({ path: join(out, `${name}.png`) }),
    qa: (fn, arg) => page.evaluate(fn, arg),
    wait: (ms) => page.waitForTimeout(ms),
    log: (...a) => console.log(...a),
    hold: async (keys, ms) => {
      for (const k of keys) await page.keyboard.down(k);
      await page.waitForTimeout(ms);
      for (const k of [...keys].reverse()) await page.keyboard.up(k);
    },
    ready: () =>
      page.waitForFunction(() => document.querySelector("#game")?.dataset.state === "ready", null, {
        timeout: 180_000,
      }),
  };
  const scenario = await import(pathToFileURL(resolve(scenarioPath)).href);
  await scenario.default(ctx);
  await context.close();
  if (video) console.log("video:", await page.video()?.path());
} catch (error) {
  console.error("scenario failed:", error);
  code = 1;
} finally {
  await browser.close();
}
console.log("browser errors:", errors.length ? [...new Set(errors)].join("\n") : "none");
process.exit(code);
