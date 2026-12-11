// Scripted audit drive: node tools/play/drive-audit.mjs <outDir> '<json legs>'
// leg: { name, x, z, heading, drive?:bool, keys:[["KeyW",ms],...], time? }
import { chromium } from "@playwright/test";
const out = process.argv[2];
const legs = JSON.parse(process.argv[3]);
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
await page.goto(`${origin}/?world=lisbon${process.env.LISBOA_QUERY ?? ""}`);
await page.waitForFunction(() => document.querySelector("#game")?.dataset.state === "ready", null, {
  timeout: 180000,
});
await page
  .locator("canvas")
  .first()
  .click({ position: { x: 640, y: 500 } });
const state = () => page.evaluate(() => ({ ...document.querySelector("#game").dataset }));
for (const leg of legs) {
  if (leg.time) await page.selectOption("#time-mode", leg.time);
  if (leg.x !== undefined)
    await page.evaluate(
      ([x, z, h, d]) => window.__lisboaQA.teleport(x, z, h, d),
      [leg.x, leg.z, leg.heading ?? 0, !!leg.drive],
    );
  await page.waitForTimeout(leg.settle ?? 2500);
  const s0 = await state();
  const t0 = Date.now();
  const samples = [];
  for (const [key, ms] of leg.keys ?? []) {
    const keys = key.split("+");
    for (const k of keys) await page.keyboard.down(k);
    const end = Date.now() + ms;
    while (Date.now() < end) {
      await page.waitForTimeout(Math.min(500, end - Date.now()));
      const s = await state();
      samples.push(`${s.position}@${Number(s.vehicleSpeed ?? 0).toFixed(1)}y${s.playerY}`);
    }
    for (const k of keys) await page.keyboard.up(k);
  }
  const s1 = await state();
  const fps = ((Number(s1.frame) - Number(s0.frame)) * 1000) / Math.max(1, Date.now() - t0);
  await page.screenshot({ path: `${out}/${leg.name}.png` });
  console.log(
    leg.name,
    `fps=${fps.toFixed(1)} from=${s0.position} to=${s1.position} mode=${s1.mode} speed=${s1.vehicleSpeed} chunks=${s1.chunks} traffic=${s1.traffic} peds=${s1.pedestrians}`,
  );
  if (leg.trace) console.log("  trace", samples.join(" "));
}
console.log("console:", errors.slice(0, 25).join("\n") || "none");
await browser.close();
