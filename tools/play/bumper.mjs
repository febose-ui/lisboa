import { chromium } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { join } from "node:path";
import preview from "../local-preview.json" with { type: "json" };
const output = process.argv[2] ?? ".cache/play/bumper";
const origin = process.env.LISBOA_ORIGIN ?? `http://${preview.host}:${preview.port}`;
await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"],
});
const runs = [];
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.routeWebSocket("**/*", () => {});
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  await page.goto(origin + "/?world=lisbon&qa=1&cameraAudit=1&gfx=cinematic&traffic=0");
  await page.waitForFunction(() => window.__lisboaQA?.mission, null, { timeout: 90000 });
  const canvas = page.locator("#game canvas").first();
  for (const [name, x, z, heading] of [
    ["bica-reverse", -843, -246, 1.24],
    ["alfama-reverse", 446, -403, 1.27],
    ["baixa-reverse", -128, -296, -1.27],
    ["bica", -843, -246, 2.81],
    ["baixa", 15, -200, 0.295],
    ["prata", -60, -250, Math.PI],
    ["arsenal", -40.9, -61.9, 1.867],
  ]) {
    await page.evaluate(([x, z, h]) => window.__lisboaQA.teleport(x, z, h, true), [x, z, heading]);
    await page.waitForTimeout(1700);
    const key = name.endsWith("-reverse") ? "KeyS" : "KeyW";
    await page.keyboard.down(key);
    const stats = await page.evaluate(async () => {
      const game = document.querySelector("#game");
      const qa = window.__lisboaQA;
      const t0 = performance.now();
      let worst = 1,
        frames = 0,
        clipped = 0,
        compressed = 0,
        peak = 0,
        at;
      while (performance.now() - t0 < 2950) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
        const sample = JSON.parse(game.dataset.cameraAudit);
        if (!Number.isFinite(sample.bumperY)) throw Error("No bumper measurement");
        frames++;
        if (sample.bumperY < -1) clipped++;
        if (game.dataset.cameraShortened === "true") compressed++;
        if (sample.bumperY < worst) {
          worst = sample.bumperY;
          at = { car: qa.car, eye: qa.camera };
        }
        peak = Math.max(peak, Math.abs(qa.car.speed));
      }
      return { frames, clipped, compressed, worst, at, peak };
    });
    await page.keyboard.up(key);
    await canvas.screenshot({ path: join(output, name + ".jpg"), quality: 90 });
    runs.push({ name, ...stats });
    console.log(name, stats.frames, stats.clipped, stats.compressed, stats.worst, stats.peak);
  }
  await writeFile(join(output, "bumper.json"), JSON.stringify({ runs, errors }, null, 2) + "\n");
  assert.deepEqual(errors, []);
  for (const run of runs) {
    assert(run.frames > 20 && run.peak > 1, run.name + " must drive");
    if (run.name === "bica-reverse" || run.name === "alfama-reverse")
      assert(run.compressed > 0, run.name + " must reach a wall");
    assert.equal(run.clipped, 0, run.name + " lost the bumper");
  }
} finally {
  await browser.close();
}
