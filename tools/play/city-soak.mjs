// LISBOA_PORT=5291 npm run soak:city -- high
import { chromium } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { cpus } from "node:os";
import { localGame } from "./local-game.mjs";
import { planCoastalDrive } from "./coastal-route.mjs";
import { monitorCity } from "./soak-monitor.mjs";
import { cityLoop } from "./soak-route.mjs";
import budgets from "../perf/budgets.json" with { type: "json" };
import { growth, matchedReturns, returnDrift, soakFailures } from "../perf/soak-metrics.mjs";
import { summarizeFrameSamples } from "../perf/frame-metrics.mjs";
import { gpuFailures } from "../perf/capture-budgets.mjs";

const preset = process.argv[2];
if (!["low", "high"].includes(preset)) throw Error("Choose low or high");
const limits = budgets.visualCapture.presets[preset];
const [width, height] = limits.viewport.split("x").map(Number);
const minutes = Number(process.argv[3] ?? budgets.soak.minutes);
if (!Number.isInteger(minutes) || minutes < 1 || minutes > budgets.soak.minutes)
  throw Error("Invalid duration");
const duration = minutes * 60000;
const output = ".cache/soak";
await mkdir(output, { recursive: true });
function summary(values) {
  let atMs = 0;
  return summarizeFrameSamples(values.map((frameMs) => ({ atMs: (atMs += frameMs), frameMs })));
}
await localGame(
  async (origin) => {
    const browser = await chromium.launch({
      args: [
        "--use-angle=metal",
        "--enable-gpu",
        "--ignore-gpu-blocklist",
        "--enable-precise-memory-info",
      ],
    });
    const report = {
      preset,
      width,
      height,
      commit: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
      cpu: cpus()[0].model,
      browser: browser.version(),
      errors: [],
      minutes: [],
      completed: [],
      teleports: 0,
      returns: [],
    };
    const page = await browser.newPage({ viewport: { width, height } });
    page.on("pageerror", (error) => report.errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") report.errors.push(message.text());
    });
    let expired = false;
    try {
      const start = performance.now();
      await page.goto(
        origin +
          "/?world=lisbon&qa=1&profile=1&gfx=" +
          preset +
          "&daySeconds=" +
          Math.max(40, minutes * 48),
      );
      await page.waitForFunction(
        () => document.querySelector("#game")?.dataset.state === "ready",
        null,
        { timeout: 180000 },
      );
      report.coldStartMs = performance.now() - start;
      report.renderer = await page.evaluate(() => {
        const gl = document.querySelector("#game canvas").getContext("webgl2");
        const debug = gl.getExtension("WEBGL_debug_renderer_info");
        return gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
      });
      if (/swiftshader|llvmpipe/i.test(report.renderer)) report.errors.push("Software rendering");
      const route = await planCoastalDrive(page);
      await page.waitForTimeout(3000);
      await page.evaluate(monitorCity, duration);
      const loop = cityLoop(page, route, report, () => expired).catch((error) => {
        if (!expired) report.errors.push(error.message);
      });
      await page.waitForFunction((count) => window.soakMinutes.length === count, minutes, {
        polling: 1000,
        timeout: duration + 30000,
      });
      expired = true;
      const rows = await page.evaluate(() => window.soakMinutes);
      for (const row of rows) {
        if (row.quality !== preset) report.errors.push("Unexpected preset " + row.quality);
        report.minutes.push({
          ...row,
          visible: summary(row.visible),
          covered: summary(row.covered),
        });
      }
      if (rows.at(-1).dayHours >= 24 && new Set(rows.map((row) => row.front)).size >= 5)
        report.completed.push("day-night");
      report.registry = await page.evaluate(() => window.__lisboaQA.rendererInfo().programRegistry);
      if (rows.some((row) => row.profile.gpu.exclusive === false)) {
        report.fenced = await page.evaluate(async () => {
          const qa = window.__lisboaQA;
          await qa.measureGpuFenced(60);
          return qa.rendererInfo().profile.gpuFenced;
        });
        report.errors.push(...gpuFailures("post-soak", limits, report.fenced));
      }
      await page.close();
      await loop;
    } catch (error) {
      report.errors.push(error.message);
    } finally {
      expired = true;
      await browser.close();
    }
    const matched = matchedReturns(report.returns);
    report.matchedGeometries = matched.map((row) => row.geometries);
    report.rawGeometryGrowth = growth(report.returns, "geometries");
    console.log(returnDrift(report.returns));
    report.growth = Object.fromEntries(
      ["heapMiB", "geometries", "textures"].map((key) => [key, growth(matched, key)]),
    );
    report.failures = soakFailures(report, budgets);
    const path = output + "/" + preset + "-" + minutes + ".json";
    await writeFile(path, JSON.stringify(report, null, 2) + "\n");
    console.log(
      path,
      report.minutes.length,
      "minutes",
      report.completed,
      report.failures.length,
      "failures",
    );
    if (report.failures.length) {
      console.error(report.failures.slice(0, 10));
      process.exitCode = 1;
    }
  },
  { dev: true },
);
