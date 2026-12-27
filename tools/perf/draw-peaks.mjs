#!/usr/bin/env node
/**
 * Names the owners of the heaviest frame at busy junctions, by weather.
 *
 *   LISBOA_PORT=5291 node tools/perf/draw-peaks.mjs [low|medium|high] [seconds=40] [--as-hardware]
 *
 * Draw counts do not depend on frame rate, so a software renderer can check
 * them. By itself it skips shadows and other hardware passes. `--as-hardware`
 * hides the renderer name from the game, which then runs the full pipeline.
 * `--drive` samples the mapped coastal drive in rain instead of the fixed views,
 * under the autopilot. It needs a dev server, which plans the route.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { chromium } from "@playwright/test";
import { planCoastalDrive } from "../play/coastal-route.mjs";
import { localGame } from "../play/local-game.mjs";
import budgets from "./budgets.json" with { type: "json" };

const args = process.argv.slice(2);
const hardware = args.includes("--as-hardware");
const drive = args.includes("--drive");
const STATIONS = 10;
const [preset = "low", seconds = 40] = args.filter((arg) => !arg.startsWith("--"));
const limit = budgets.visualCapture.presets[preset].maxDrawCallsPerFrame;
// Culling depends on the shape of the view, not its size. Fewer pixels let a
// software renderer simulate more traffic in the same time.
const [width, height] = budgets.visualCapture.presets[preset].viewport
  .split("x")
  .map((pixels) => Math.round(Number(pixels) / 3));
const views = [
  ["praca-rain", -11, 34, 0.135, "rain", 15],
  ["baixa-rain", -128, -296, -2.85, "rain", 18],
  ["cais-rain-night", -700, 40, -1.4, "rain", 22],
  ["avenida-storm", -620, -1240, 0.5, "storm", 18],
  ["praca-clear", -11, 34, 0.135, "clear", 15],
];

async function stations(page) {
  const { points, offset } = await planCoastalDrive(page);
  return Array.from({ length: STATIONS }, (_, i) => {
    const at = Math.floor((i * (points.length - 2)) / STATIONS);
    const a = points[at];
    const b = points[at + 1];
    const heading = Math.atan2(a.x - b.x, a.z - b.z);
    const hour = i % 2 ? 22 : 18;
    return [`drive-${i}`, a.x, a.z, heading, "rain", hour, points.slice(at), offset];
  });
}

await mkdir(".cache/perf", { recursive: true });
await localGame(
  async (origin) => {
    const browser = await chromium.launch({
      args:
        process.platform === "darwin"
          ? ["--use-angle=metal", "--enable-gpu"]
          : ["--enable-unsafe-swiftshader"],
    });
    const rows = [];
    const errors = [];
    let late;
    try {
      const page = await browser.newPage({ viewport: { width, height } });
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("console", (message) => {
        if (message.type() === "error") errors.push(message.text());
      });
      if (hardware)
        await page.addInitScript(() => {
          const read = WebGL2RenderingContext.prototype.getParameter;
          WebGL2RenderingContext.prototype.getParameter = function (name) {
            return name === 37446 ? "Unnamed test renderer" : read.call(this, name);
          };
        });
      await page.goto(`${origin}/?world=lisbon&qa=1&profile=1&hour=15&gfx=${preset}`);
      await page.waitForFunction(
        () => document.querySelector("#game")?.dataset.state === "ready",
        null,
        { timeout: 300000 },
      );
      for (const [name, x, z, heading, weather, hour, points, offset] of drive
        ? await stations(page)
        : views) {
        const start = await page.evaluate(
          async ([x, z, heading, weather, hour, points, offset]) => {
            const qa = window.__lisboaQA;
            qa.setWeather(weather);
            qa.setHour(hour);
            qa.autopilot(null);
            await qa.teleport(x, z, heading, true);
            if (points) qa.autopilot(points, 16, offset);
            qa.resetProfile();
            return { x: qa.car.x, z: qa.car.z };
          },
          [x, z, heading, weather, hour, points, offset],
        );
        await page.waitForTimeout(Number(seconds) * 1000);
        const row = await page.evaluate((start) => {
          const qa = window.__lisboaQA;
          const { programs, profile } = qa.rendererInfo();
          const metres = Math.hypot(qa.car.x - start.x, qa.car.z - start.z);
          return { cars: qa.trafficVehicles.length, programs, metres, ...profile.peakDraws };
        }, start);
        if (!row.draws) errors.push(name + ": no draws sampled");
        if (drive && !(row.metres > 1)) errors.push(name + ": autopilot did not move a metre");
        rows.push({ name, ...row });
        const top = Object.entries(row.owners).sort((a, b) => b[1] - a[1]);
        console.log(name, row.draws, "draws", row.cars, "cars", row.programs, "programs");
        console.log(
          "  ",
          top
            .slice(0, 14)
            .map(([owner, n]) => owner + " " + n)
            .join(", "),
        );
      }
      late = await page.evaluate(() => window.__lisboaQA.rendererInfo().programRegistry);
      console.log(late);
    } finally {
      await browser.close();
    }
    const name = preset + (hardware ? "-hardware" : "") + (drive ? "-drive" : "");
    await writeFile(
      `.cache/perf/draws-${name}.json`,
      JSON.stringify({ preset, hardware, limit, rows, late, errors }, null, 2) + "\n",
    );
    const over = rows.filter((row) => row.draws > limit);
    for (const row of over) console.error(`${row.name}: ${row.draws} draws exceed ${limit}`);
    for (const error of errors) console.error(error);
    if (over.length || errors.length) process.exitCode = 1;
  },
  { dev: drive },
);
