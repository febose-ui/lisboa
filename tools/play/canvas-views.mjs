// Game-canvas captures of fixed views with time and weather:
// node tools/play/canvas-views.mjs <outDir> '<json [{name, eye, look, time?, weather?, quality?, car?:[x,z,heading], wait?}]>'
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const out = process.argv[2] ?? ".cache/play/views";
const views = JSON.parse(process.argv[3] ?? "[]");
import localPreview from "../local-preview.json" with { type: "json" };

const origin = process.env.LISBOA_ORIGIN ?? `http://${localPreview.host}:${localPreview.port}`;
await mkdir(out, { recursive: true });
const browser = await chromium.launch({
  args:
    process.platform === "darwin"
      ? ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"]
      : ["--enable-unsafe-swiftshader"],
});
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.goto(`${origin}/?world=lisbon&qa=1`);
  await page.waitForFunction(
    () => document.querySelector("#game")?.dataset.state === "ready",
    null,
    {
      timeout: 180_000,
    },
  );
  const canvas = page.locator("#game canvas[aria-label='Lisbon in 3D']");
  for (const view of views) {
    if (view.quality) await page.selectOption("#graphics-mode", view.quality);
    if (view.time) await page.selectOption("#time-mode", view.time);
    if (view.weather) await page.selectOption("#weather-mode", view.weather);
    if (view.car)
      await page.evaluate(
        ([x, z, heading]) => window.__lisboaQA.teleport(x, z, heading, true),
        view.car,
      );
    if (view.eye)
      await page.evaluate(
        ([eye, look]) => window.__lisboaQA.view(eye, look),
        [view.eye, view.look],
      );
    else await page.evaluate(() => window.__lisboaQA.view(null));
    await page.waitForTimeout(view.wait ?? 3500);
    await canvas.screenshot({ path: join(out, `${view.name}.png`) });
    console.log(view.name);
  }
} finally {
  await browser.close();
}
console.log("errors:", errors.length ? errors.join("\n") : "none");
