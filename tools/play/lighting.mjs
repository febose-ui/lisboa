import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import preview from "../local-preview.json" with { type: "json" };
const origin = process.env.LISBOA_ORIGIN ?? `http://${preview.host}:${preview.port}`;
const output = process.argv[2] ?? ".cache/play/lighting";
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
  await page.goto(origin + "/?world=lisbon&qa=1&gfx=balanced&hour=20.5");
  await page.waitForFunction(() => document.querySelector("#game")?.dataset.state === "ready");
  await page.addScriptTag({ path: "tools/perf/overlay.js" });
  await page.evaluate(() => window.LisboaPerf.start());
  for (const [name, x, z, h] of [
    ["praca", -11, 34, 0.135],
    ["augusta", -114, -373, -2.845],
    ["baixa", -128, -296, -2.85],
    ["alfama", 468, -467, 1.27],
    ["belem", -6845, 1686, 2.45],
  ]) {
    await page.evaluate(([x, z, h]) => window.__lisboaQA.teleport(x, z, h, true), [x, z, h]);
    for (const hour of [20.5, 23]) {
      await page.evaluate((t) => window.__lisboaQA.setHour(t), hour);
      await page.waitForTimeout(1700);
      await page.evaluate(() => window.LisboaPerf.reset());
      await page.waitForTimeout(2500);
      const data = await page.evaluate(() => {
        const stats = window.LisboaPerf.snapshot();
        const game = document.querySelector("#game");
        const { x, z } = window.__lisboaQA.car;
        return {
          x,
          z,
          gpu: stats.renderer,
          quality: game.dataset.graphics,
          scale: game.dataset.renderScale,
          fps: +stats.fps.toFixed(1),
          p95: +stats.frameTimeMs.p95.toFixed(1),
          max: +stats.frameTimeMs.max.toFixed(1),
          calls: Math.round(stats.drawCallsPerFrame),
          triangles: Math.round(stats.trianglesPerFrame),
        };
      });
      console.log(name, hour, data.fps, data.calls, data.p95);
      rows.push({ name, hour, ...data });
      await page
        .locator("#game canvas")
        .first()
        .screenshot({ path: join(output, name + "-" + hour + ".jpg"), quality: 90 });
    }
  }
  // Vehicle lamp detail at the Baixa pose: an inset tail cluster, a ribbed red
  // lens and two headlamp elements inside each dark housing.
  const landed = await page.evaluate(() => window.__lisboaQA.teleport(-128, -296, -2.85, true));
  await page.evaluate(() => window.__lisboaQA.setHour(23));
  await page.waitForTimeout(1200);
  const car = await page.evaluate(() => window.__lisboaQA.car);
  const forward = { x: -Math.sin(landed.heading), z: -Math.cos(landed.heading) };
  const lampView = async (name, targetSide, eyeSide) => {
    const target = { x: car.x + forward.x * targetSide, z: car.z + forward.z * targetSide };
    const eye = { x: car.x + forward.x * eyeSide, z: car.z + forward.z * eyeSide };
    await page.evaluate(
      ([eye, look]) => window.__lisboaQA.view(eye, look),
      [
        [eye.x, car.y + 0.85, eye.z],
        [target.x, car.y + 0.15, target.z],
      ],
    );
    await page.waitForTimeout(450);
    await page
      .locator("#game canvas")
      .first()
      .screenshot({ path: join(output, name + ".jpg"), quality: 92 });
  };
  // Forward is negative Z in chassis space. The rear view looks from behind the
  // car towards its tail; the front view looks back at the nose.
  await lampView("tail-close", -1.9, -5.2);
  await lampView("front-close", 1.9, 5.2);
  await page.evaluate(() => window.__lisboaQA.view(null));
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await writeFile(join(output, "lighting.json"), JSON.stringify({ rows, errors }, null, 2) + "\n");
}
