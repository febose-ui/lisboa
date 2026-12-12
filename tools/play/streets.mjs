import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import preview from "../local-preview.json" with { type: "json" };

const origin = process.env.LISBOA_ORIGIN ?? `http://${preview.host}:${preview.port}`;
const output = process.argv[2] ?? ".cache/play/streets";
await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"],
});
const errors = [];
const rows = [];
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  // Keep all views on one build when another editor saves during the audit.
  await page.routeWebSocket("ws://127.0.0.1:5173/**", () => {});
  await page.goto(origin + "/?world=lisbon&qa=1&gfx=balanced&hour=15");
  await page.waitForFunction(() => document.querySelector("#game")?.dataset.state === "ready");
  await page.addScriptTag({ path: "tools/perf/overlay.js" });
  await page.evaluate(() => window.LisboaPerf.start());
  for (const [name, x, z, tx, tz] of [
    ["augusta", -107, -352, -100, -341],
    ["garrett", -368, -355, -380, -350],
    ["santiago", 446, -403, 457, -414],
    ["atalaia", -739, -544, -735, -530],
    ["salvador", 538, -649, 537, -640],
  ]) {
    await page.evaluate(
      async ([x, z, tx, tz]) => {
        const qa = window.__lisboaQA;
        await qa.teleport(x - 4, z + 3, 0, false);
        await qa.view(
          [x, qa.height(x, z) + 1.85, z],
          [tx, qa.height(tx, tz) + (x === 538 ? 5.2 : 2.45), tz],
        );
        qa.setHour(15);
      },
      [x, z, tx, tz],
    );
    await page.waitForTimeout(1400);
    await page.evaluate(() => window.LisboaPerf.reset());
    await page.waitForTimeout(2100);
    const data = await page.evaluate(() => {
      const stats = window.LisboaPerf.snapshot();
      return {
        gpu: stats.renderer,
        quality: document.querySelector("#game").dataset.graphics,
        fps: stats.fps,
        p95: +stats.frameTimeMs.p95.toFixed(1),
        draws: Math.round(stats.drawCallsPerFrame),
        triangles: Math.round(stats.trianglesPerFrame),
      };
    });
    rows.push({ name, x, z, tx, tz, ...data });
    console.log(name, data.fps, data.draws, data.triangles);
    await page
      .locator("#game canvas")
      .first()
      .screenshot({ path: join(output, name + ".jpg"), quality: 90 });
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await writeFile(join(output, "streets.json"), JSON.stringify({ rows, errors }, null, 2) + "\n");
}
