// Real-Lisbon GPU perf probe: node tools/play/perf-lisbon.mjs [gfx]
// Samples the W15 overlay at fixed viewpoints while driving. Hardware GPU (Metal) when available.
import { chromium } from "@playwright/test";
const origin = process.env.LISBOA_ORIGIN ?? "http://127.0.0.1:5181";
const gfx = process.argv[2] ?? "cinematic";
const browser = await chromium.launch({
  args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"],
});
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
const t0 = Date.now();
await page.goto(`${origin}/?world=lisbon&gfx=${gfx}`);
await page.waitForFunction(() => document.querySelector("#game")?.dataset.state === "ready", null, {
  timeout: 180000,
});
const ready = Date.now() - t0;
await page.addScriptTag({ path: "tools/perf/overlay.js" });
await page.evaluate(() => window.LisboaPerf.start());
const spots = [
  ["praca", -11, 34, 0.135],
  ["baixa", -128, -296, -2.85],
  ["alfama", 533, -524, 2.15],
  ["belem", -6845, 1686, 2.45],
  ["jeronimos", -6120, 1190, -0.8],
];
const rows = [];
for (const [name, x, z, h] of spots) {
  await page.evaluate(([x, z, h]) => window.__lisboaQA.teleport(x, z, h, true), [x, z, h]);
  await page.waitForTimeout(2500);
  await page.evaluate(() => window.LisboaPerf.reset?.());
  await page.keyboard.down("KeyW");
  await page.waitForTimeout(4000);
  await page.keyboard.up("KeyW");
  const snap = await page.evaluate(() => window.LisboaPerf.snapshot());
  rows.push({
    name,
    fps: snap.fps,
    avgMs: +snap.frameTimeMs.average.toFixed(2),
    p95Ms: +snap.frameTimeMs.p95.toFixed(2),
    maxMs: +snap.frameTimeMs.max.toFixed(1),
    draws: Math.round(snap.drawCallsPerFrame),
    tris: Math.round(snap.trianglesPerFrame),
    heapMB: Math.round(snap.jsHeapMB),
    longTasks: snap.longTasks.count,
  });
}
const renderer = (await page.evaluate(() => window.LisboaPerf.snapshot())).renderer;
console.log(`gfx=${gfx} ready=${ready}ms renderer=${renderer}`);
console.table(rows);
await browser.close();
