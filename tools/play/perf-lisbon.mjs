// Real-Lisbon GPU perf probe: node tools/play/perf-lisbon.mjs [gfx] [output-directory]
// Samples the W15 overlay at fixed viewpoints while driving. Hardware GPU (Metal) when available.
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import localPreview from "../local-preview.json" with { type: "json" };

const origin = process.env.LISBOA_ORIGIN ?? `http://${localPreview.host}:${localPreview.port}`;
const gfx = process.argv[2] ?? "balanced";
const output = process.argv[3];
const browser = await chromium.launch({
  args:
    process.platform === "darwin"
      ? ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"]
      : ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  const t0 = Date.now();
  // Extra query, e.g. LISBOA_PERF_QUERY="&qa=1&hour=22" for a night probe.
  await page.goto(`${origin}/?world=lisbon&gfx=${gfx}${process.env.LISBOA_PERF_QUERY ?? ""}`);
  await page.waitForFunction(
    () => document.querySelector("#game")?.dataset.state === "ready",
    null,
    {
      timeout: 180000,
    },
  );
  const ready = Date.now() - t0;
  await page.addScriptTag({ path: "tools/perf/overlay.js" });
  await page.evaluate(() => window.LisboaPerf.start());
  const spots = [
    ["praca", -11, 34, 0.135],
    ["baixa", -128, -296, -2.85],
    ["alfama", 533, -524, 2.15],
    ["belem", -6845, 1686, 2.45],
  ];
  const rows = [];
  const counters = [];
  if (output) await mkdir(output, { recursive: true });
  for (const [name, x, z, h] of spots) {
    await page.evaluate(([x, z, h]) => window.__lisboaQA.teleport(x, z, h, true), [x, z, h]);
    await page.waitForTimeout(2500);
    await page.evaluate(() => window.LisboaPerf.reset?.());
    await page.keyboard.down("KeyW");
    await page.waitForTimeout(4000);
    await page.keyboard.up("KeyW");
    const snap = await page.evaluate(() => window.LisboaPerf.snapshot());
    const state = await page.locator("#game").evaluate(({ dataset }) => ({
      decode: dataset.chunkDecode,
      loaded: Number(dataset.chunks),
      occluded: Number(dataset.occludedBuildings),
    }));
    counters.push({ name, ...state });
    if (output)
      await page
        .locator("#game canvas[aria-label='Lisbon in 3D']")
        .screenshot({ path: join(output, `${name}.png`) });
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
  assert.deepEqual(errors, []);
  if (output) {
    console.table(counters);
    assert.ok(counters.every((sample) => sample.decode === "worker" && sample.loaded >= 12));
    await writeFile(
      join(output, "probe.json"),
      JSON.stringify({ gfx, ready, renderer, rows, counters, errors }, null, 2),
    );
  }
} finally {
  await browser.close();
}
