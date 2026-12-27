#!/usr/bin/env node
/**
 * Names what each return to Praça do Comércio left in GPU memory.
 *
 *   LISBOA_PORT=5291 node tools/perf/return-resources.mjs [low|high] [laps=3] [settle=20]
 *
 * Travels a short circuit, waits `settle` seconds at the same spot in Praça and
 * writes the renderer totals and the owner census to
 * `.cache/soak/returns-<preset>.json`. It measures no frame times, so a
 * software renderer is good enough. The gate itself is in soak-metrics.mjs.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { chromium } from "@playwright/test";
import { localGame } from "../play/local-game.mjs";
import { stops } from "../play/travel-stops.mjs";
import { homeReturn } from "../play/soak-route.mjs";
import budgets from "./budgets.json" with { type: "json" };
import { growth, matchedReturns, returnDrift, returnFailures } from "./soak-metrics.mjs";

const [preset = "low", laps = 3, settle = 20] = process.argv.slice(2);
const output = ".cache/soak";
await mkdir(output, { recursive: true });
await localGame(async (origin) => {
  const browser = await chromium.launch({
    args:
      process.platform === "darwin"
        ? ["--use-angle=metal", "--enable-gpu", "--enable-precise-memory-info"]
        : ["--enable-unsafe-swiftshader", "--enable-precise-memory-info"],
  });
  const report = { preset, returns: [], errors: [], programs: [] };
  try {
    const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
    page.on("pageerror", (error) => report.errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") report.errors.push(message.text());
    });
    await page.goto(`${origin}/?world=lisbon&qa=1&profile=1&hour=15&gfx=${preset}`);
    await page.waitForFunction(
      () => document.querySelector("#game")?.dataset.state === "ready",
      null,
      { timeout: 180000 },
    );
    for (let lap = 0; lap <= Number(laps); lap++) {
      if (lap)
        for (const [, x, z] of stops) {
          await page.evaluate(([x, z]) => window.__lisboaQA.teleport(x, z), [x, z]);
          await page.waitForTimeout(6000);
        }
      await page.evaluate(() => window.__lisboaQA.teleport(-11, 34));
      const row = await homeReturn(page, Number(settle) * 1000);
      if (lap) report.returns.push(row);
      else report.arrival = row;
      report.programs = await page.evaluate(
        () => window.__lisboaQA.rendererInfo().programRegistry.late,
      );
      const { resources, ...totals } = row;
      console.log(lap, totals, {
        detached: resources.detachedGeometries,
        detachedTextures: resources.detachedTextures,
      });
    }
  } finally {
    await browser.close();
  }
  report.matchedGeometries = matchedReturns(report.returns).map((row) => row.geometries);
  report.rawGeometryGrowth = growth(report.returns, "geometries");
  console.log(returnDrift(report.returns));
  report.failures = [
    ...report.errors,
    ...returnFailures(report.arrival, report.returns, budgets.soak),
  ];
  await writeFile(`${output}/returns-${preset}.json`, JSON.stringify(report, null, 2) + "\n");
  for (const failure of report.failures) console.error(failure);
  if (report.failures.length) process.exitCode = 1;
});
