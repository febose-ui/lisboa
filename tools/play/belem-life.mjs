import { chromium } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import assert from "node:assert/strict";
import { localGame } from "./local-game.mjs";
const output = process.argv[2] ?? ".cache/play/belem-life";
const before = process.argv.includes("--before");
await mkdir(output, { recursive: true });
const evidence = { errors: [], views: [] };
await localGame(async (origin) => {
  const browser = await chromium.launch({
    args:
      process.platform === "darwin"
        ? ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"]
        : ["--enable-unsafe-swiftshader"],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.routeWebSocket("**/*", () => {});
    page.on("pageerror", (error) => evidence.errors.push(error.message));
    page.on("console", (m) => {
      if (m.type() === "error") evidence.errors.push(m.text());
    });
    await page.goto(origin + "/?world=lisbon&qa=1&gfx=balanced&hour=15");
    await page.waitForFunction(() => document.querySelector("#game")?.dataset.state === "ready");
    await page.addScriptTag({ path: "tools/perf/overlay.js" });
    await page.evaluate(() => window.LisboaPerf.start());
    await page.addStyleTag({
      content:
        "#lisboa-perf-overlay,#game > :not(canvas, #controls, .hud), .hud button, .hud select{display:none!important}",
    });
    const canvas = page.locator("#game canvas[aria-label='Lisbon in 3D']");
    for (const [name, x, z, rise, tx, tz, up] of [
      ["cafe", -5844.5, 1118.2, 1.8, -5849.3, 1111.2, 1.75],
      ["stop", -5957.6, 1144.4, 1.76, -5963.8, 1149.1, 1.69],
      ["promenade", -6852, 1719, 1.73, -6865.4, 1704, 1.45],
    ]) {
      await page.evaluate(
        async ({ x, z, rise, tx, tz, up }) => {
          const qa = window.__lisboaQA;
          await qa.teleport(x - 3, z - 3, 0, false);
          await qa.view([x, qa.height(x, z) + rise, z], [tx, qa.height(tx, tz) + up, tz]);
        },
        { x, z, rise, tx, tz, up },
      );
      await page.waitForTimeout(1400);
      for (const hour of [8, 15, 23]) {
        await page.evaluate((hour) => {
          window.__lisboaQA.setHour(hour);
          window.LisboaPerf.reset();
        }, hour);
        await page.waitForTimeout(1550);
        const data = await page.evaluate((name) => {
          const stats = window.LisboaPerf.snapshot();
          const locals = window.__lisboaQA.pedestrians.filter(({ id }) =>
            id.startsWith("belem-" + (name === "promenade" ? "runner" : name) + "-"),
          );
          return {
            gpu: stats.renderer,
            quality: document.querySelector("#game").dataset.graphics,
            fps: stats.fps,
            p95: +stats.frameTimeMs.p95.toFixed(1),
            draws: Math.round(stats.drawCallsPerFrame),
            triangles: Math.round(stats.trianglesPerFrame),
            locals: locals.map(({ id }) => id),
            runners: locals
              .filter(({ activity }) => activity === "run")
              .map(({ position: { x, z } }) => [x, z]),
          };
        }, name);
        evidence.views.push({ name, hour, ...data });
        console.log(name, hour, data.fps, data.draws, data.triangles, data.locals.length);
        await canvas.screenshot({ path: join(output, name + "-" + hour + ".jpg"), quality: 90 });
      }
      if (!before && name === "cafe") {
        await page.evaluate(() => window.__lisboaQA.setHour(15));
        await page.locator("#weather-mode").selectOption("rain", { force: true });
        await page.waitForTimeout(1400);
        evidence.umbrellas = await page.evaluate(() =>
          Number(document.querySelector("#game").dataset.umbrellas),
        );
        await canvas.screenshot({ path: join(output, "cafe-rain.jpg"), quality: 90 });
        await page.locator("#weather-mode").selectOption("clear", { force: true });
      }
    }
    assert.deepEqual(evidence.errors, []);
    if (!before) assert(evidence.umbrellas > 0);
    if (!before)
      for (const [name, n] of [
        ["cafe", 6],
        ["stop", 3],
        ["promenade", 3],
      ])
        assert(
          evidence.views.find((v) => v.name === name && v.hour === 15).locals.length >= n,
          "Missing " + name + " actors",
        );
  } finally {
    await browser.close();
    await writeFile(join(output, "belem-life.json"), JSON.stringify(evidence, null, 2) + "\n");
  }
});
