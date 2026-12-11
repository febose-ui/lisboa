// Fixed-camera landmark screenshots: node tools/play/views.mjs <outDir> '<json [{name, eye:[x,y,z], look:[x,y,z], time?, wait?}]>'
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
  if (["error", "warning"].includes(m.type())) errors.push(`${m.type()}: ${m.text()}`);
});
page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
await page.goto(`${origin}/?world=lisbon${process.env.LISBOA_QUERY ?? ""}`);
await page.waitForFunction(() => document.querySelector("#game")?.dataset.state === "ready", null, {
  timeout: 180000,
});
for (const view of views) {
  if (view.time) await page.selectOption("#time-mode", view.time);
  if (view.weather) await page.selectOption("#weather-mode", view.weather);
  await page.evaluate(([eye, look]) => window.__lisboaQA.view(eye, look), [view.eye, view.look]);
  await page.waitForTimeout(view.wait ?? 3500);
  if (view.hideHud)
    await page.addStyleTag({
      content: ".hud, #controls, .panel, header, aside { visibility: hidden !important }",
    });
  await page.screenshot({ path: `${out}/${view.name}.png` });
  const info = await page.evaluate(() => document.querySelector("#game").dataset.landmarks);
  console.log(view.name, "landmarks:", info);
}
console.log("console:", [...new Set(errors)].slice(0, 20).join("\n") || "none");
await browser.close();
