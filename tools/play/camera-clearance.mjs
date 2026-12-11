import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { recordCanvas } from "./canvas-clip.mjs";
import preview from "../local-preview.json" with { type: "json" };

const origin = process.env.LISBOA_ORIGIN ?? `http://${preview.host}:${preview.port}`;
const output = process.argv[2] ?? ".cache/play/camera";
await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"],
});
const errors = [];
const runs = [];
let stop;
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  const canvas = page.locator("#game canvas").first();
  const shot = (name) => canvas.screenshot({ path: join(output, name + ".jpg"), quality: 90 });
  const start = async (closed) => {
    await page.goto(
      origin + "/?world=lisbon&qa=1&cameraAudit=1&gfx=balanced" + (closed ? "&traffic=0" : ""),
    );
    await page.waitForFunction(() => document.querySelector("#game")?.dataset.state === "ready");
  };
  await start(false);
  await page.evaluate(() => window.__lisboaQA.teleport(-60, -250, Math.PI, true));
  await page.waitForTimeout(1700);
  await shot("after");
  const regression = await page.evaluate(() => {
    const qa = window.__lisboaQA;
    return {
      camera: qa.camera,
      car: qa.car,
      ...JSON.parse(document.querySelector("#game").dataset.cameraAudit),
    };
  });
  assert.ok(
    regression.hidden >= 1 && regression.onScreen && !regression.inside && !regression.blocked,
  );
  await page.evaluate(() => window.__lisboaQA.crime(100));
  await page.waitForFunction(() => window.__lisboaQA.police.level === 5);
  await page.waitForTimeout(500);
  await shot("pursuit");
  await start(true);
  // Long straight sections of the mapped centrelines. Rua do Ouro is Rua Áurea in the graph.
  for (const [name, x, z, endX, endZ] of [
    ["prata", 15, -200, -91, -549],
    ["augusta", -161, -527, -55, -183],
    ["ouro", -230, -506, -124, -158],
  ]) {
    const dx = endX - x,
      dz = endZ - z,
      n = Math.ceil(Math.hypot(dx, dz));
    const path = Array.from({ length: n + 1 }, (_, i) => ({
      x: x + (dx * i) / n,
      z: z + (dz * i) / n,
    }));
    await page.evaluate(
      ([x, z, h]) => window.__lisboaQA.teleport(x, z, h, true),
      [x, z, Math.atan2(-dx, -dz)],
    );
    await page.waitForTimeout(1600);
    stop ??= await recordCanvas(page, canvas, join(output, "streets.webm"));
    const stats = await page.evaluate(async (path) => {
      const qa = window.__lisboaQA;
      const game = document.querySelector("#game");
      const counts = { frames: 0, masked: 0, inside: 0, blocked: 0, offscreen: 0, missing: 0 };
      const first = +game.dataset.frame;
      const start = performance.now();
      qa.autopilot(path, 16);
      while (qa.autopilotIndex < path.length - 3 && performance.now() - start < 38000) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
        const frame = +game.dataset.frame;
        if (frame === first + counts.frames) continue;
        counts.missing += frame - first - counts.frames - 1;
        counts.frames++;
        const sample = JSON.parse(game.dataset.cameraAudit);
        if (sample.inside) counts.inside++;
        if (sample.blocked) counts.blocked++;
        if (!sample.onScreen) counts.offscreen++;
        if (sample.hidden) counts.masked++;
      }
      const result = {
        ...counts,
        metres: qa.autopilotIndex,
        seconds: +((performance.now() - start) / 1000).toFixed(2),
        car: qa.car,
        recoveries: qa.recoveries,
      };
      qa.autopilot(null);
      return result;
    }, path);
    runs.push({ name, ...stats });
    console.log(name, stats);
    await shot(name);
    assert.ok(stats.metres >= n - 2);
    for (const key of ["inside", "blocked", "offscreen", "missing", "recoveries"])
      assert.equal(stats[key], 0, key);
  }
  assert.deepEqual(errors, []);
  await writeFile(
    join(output, "results.json"),
    JSON.stringify({ regression, runs, errors }, null, 2) + "\n",
  );
} finally {
  try {
    await stop?.();
  } finally {
    await browser.close();
  }
}
