// Fixed-camera landmark screenshots: node tools/play/views.mjs <outDir> '<json [{name, eye:[x,y,z], look:[x,y,z], time? (hour of a preset: 8, 15, 20.5, 23), weather?, wait?}]>'
import { chromium } from "@playwright/test";
const out = process.argv[2];
const views = JSON.parse(process.argv[3]);
const origin = process.env.LISBOA_ORIGIN ?? "http://127.0.0.1:5181";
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
  // The selects sit in the closed settings panel, so set them directly.
  for (const [id, value] of [
    ["time-mode", view.time],
    ["weather-mode", view.weather],
  ])
    if (value)
      await page.evaluate(
        ([id, value]) => {
          const select = document.getElementById(id);
          select.value = value;
          select.dispatchEvent(new Event("change", { bubbles: true }));
        },
        [id, String(value)],
      );
  await page.evaluate(([eye, look]) => window.__lisboaQA.view(eye, look), [view.eye, view.look]);
  await page.waitForTimeout(view.wait ?? 3500);
  if (view.hideHud)
    await page.addStyleTag({
      content:
        "#game > :not(canvas), body > :not(#game), #game ~ * { visibility: hidden !important }",
    });
  await page.screenshot({ path: `${out}/${view.name}.png` });
  const info = await page.evaluate(() => document.querySelector("#game").dataset.landmarks);
  console.log(view.name, "landmarks:", info);
}
console.log("console:", [...new Set(errors)].slice(0, 20).join("\n") || "none");
await browser.close();
