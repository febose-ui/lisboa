// GPU screenshot harness: node tools/play/shots.mjs <outDir> '<json views>'
// Each view: { name, query, time?, city?, wait?, hold?: [keys], holdMs?, eval?: string }
import { chromium } from "@playwright/test";
const out = process.argv[2];
const views = JSON.parse(process.argv[3]);
import localPreview from "../local-preview.json" with { type: "json" };

const origin = process.env.LISBOA_ORIGIN ?? `http://${localPreview.host}:${localPreview.port}`;
const browser = await chromium.launch({
  args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on("console", (m) => {
  if (m.type() === "error" || m.type() === "warning") errors.push(`${m.type()}: ${m.text()}`);
});
page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
for (const view of views) {
  const t0 = Date.now();
  if (view.query !== undefined) await page.goto(`${origin}/?world=lisbon&qa=1${view.query}`);
  await page.waitForFunction(
    () => document.querySelector("#game")?.dataset.state === "ready",
    null,
    {
      timeout: 180000,
    },
  );
  const ready = Date.now() - t0;
  if (view.time) await page.selectOption("#time-mode", view.time);
  if (view.city) await page.click("#view-mode");
  if (view.eval) await page.evaluate(view.eval);
  await page.waitForTimeout(view.wait ?? 6000);
  const f0 = Number(await page.evaluate(() => document.querySelector("#game").dataset.frame));
  const w0 = Date.now();
  if (view.hold) {
    await page
      .locator("canvas")
      .first()
      .click({ position: { x: 640, y: 500 } });
    for (const key of view.hold) await page.keyboard.down(key);
    await page.waitForTimeout(view.holdMs ?? 1500);
  }
  if (view.after) await page.evaluate(view.after);
  const info = await page.evaluate(() => ({ ...document.querySelector("#game").dataset }));
  const fps = ((Number(info.frame) - f0) * 1000) / Math.max(1, Date.now() - w0);
  await page.screenshot({ path: `${out}/${view.name}.png` });
  if (view.hold) for (const key of view.hold) await page.keyboard.up(key);
  console.log(
    view.name,
    JSON.stringify({ ready, fps: view.hold ? fps.toFixed(1) : undefined, ...info }),
  );
}
console.log("console:", errors.slice(0, 25).join("\n") || "none");
await browser.close();
