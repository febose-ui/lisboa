#!/usr/bin/env node
// Temporal shimmer of one fixed view under several anti-aliasing modes (R12.1).
//   LISBOA_PORT=5291 node tools/visual/shimmer.mjs docs/perf/r12-shimmer.json \
//     --preset=high --aa=smaa,taa --view=tram-wires-chiado
// For each mode the view is measured still and during a slow yaw pan, one pan
// step per presented frame, with the final image read back every frame. The
// metric (src/rendering/temporal-stability.ts) is the mean absolute second
// temporal difference of luma on edge pixels; lower is steadier.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { availableParallelism, cpus, loadavg } from "node:os";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { chromium } from "@playwright/test";
import { localGame } from "../play/local-game.mjs";

const positional = process.argv.slice(2).filter((arg) => !arg.startsWith("--"));
const flag = (name, fallback) =>
  process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const output = positional[0] ?? ".cache/shimmer.json";
const preset = flag("preset", "high");
const modes = flag("aa", "smaa,taa").split(",").filter(Boolean);
const viewName = flag("view", "tram-wires-chiado");
const frames = Number(flag("frames", "300"));
const panDegrees = Number(flag("pan-deg", "4"));
// Frames rendered under the pinned camera before sampling starts. Two seconds
// at 60 Hz: long enough for a temporal resolve to reach its settled state, the
// state a player sees once the camera has stopped.
const warmup = Number(flag("warmup", "120"));
// QA-only resolve overrides for tuning, e.g. --taa=stillBlend:0.05,clipGamma:1.4
const taaTuning = Object.fromEntries(
  flag("taa", "")
    .split(",")
    .filter(Boolean)
    .map((pair) => pair.split(":"))
    .map(([key, value]) => [key, Number(value)]),
);
const budgets = JSON.parse(await readFile("tools/perf/budgets.json", "utf8"));
const [width, height] = flag("size", budgets.visualCapture.presets[preset].viewport)
  .split("x")
  .map(Number);
const views = JSON.parse(await readFile("tools/visual/views.json", "utf8"));
const view = views.find((candidate) => candidate.name === viewName);
assert(view?.eye && view.look && view.kind === "scene", `Unsupported view ${viewName}`);

const gpuArgs =
  process.platform === "darwin"
    ? ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"]
    : ["--enable-unsafe-swiftshader"];

async function measureMode(browser, origin, mode) {
  const page = await browser.newPage({ viewport: { width, height } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(
    `${origin}/?world=lisbon&qa=1&gfx=${preset}&aa=${mode}&daySeconds=86400&traffic=0`,
  );
  await page.waitForFunction(
    () => document.querySelector("#game")?.dataset.state === "ready" && window.__lisboaQA,
    null,
    { timeout: 180_000 },
  );
  const placed = await page.evaluate(async (spec) => {
    const qa = window.__lisboaQA;
    qa.freeze(true);
    if (spec.weather) qa.setWeather(spec.weather);
    if (spec.hour !== undefined) qa.setHour(spec.hour);
    await qa.teleport(spec.x, spec.z, spec.heading ?? 0, false);
    const point = ([x, lift, z]) => [x, (qa.height(x, z) ?? 0) + lift, z];
    const eye = point(spec.eye),
      look = point(spec.look);
    await qa.view(eye, look);
    return { eye, look };
  }, view);
  if (Object.keys(taaTuning).length)
    await page.evaluate((tuning) => globalThis.__lisboaTAA?.tune(tuning), taaTuning);
  // Let streaming, shadows and exposure settle before measuring.
  await page.waitForTimeout(4000);
  const turn = (look, degrees) => {
    const [ex, , ez] = placed.eye;
    const angle = (degrees * Math.PI) / 180;
    const dx = look[0] - ex,
      dz = look[2] - ez;
    return [
      ex + dx * Math.cos(angle) - dz * Math.sin(angle),
      look[1],
      ez + dx * Math.sin(angle) + dz * Math.cos(angle),
    ];
  };
  const run = (lookTo) =>
    page.evaluate(
      async (options) => {
        const result = await window.__lisboaQA.measureTemporalStability(options);
        // Frames the temporal resolve had seen a motionless camera when the
        // run ended: shows whether a still run reached its settled weight.
        return { ...result, taaStillFrames: globalThis.__lisboaTAA?.stillFrames };
      },
      { eye: placed.eye, lookFrom: placed.look, lookTo, frames, warmup, box: 2 },
    );
  // A frozen world has nothing moving, so a still camera only measures the
  // resolve's own jitter residue. The live still run lets wind, water, crowds
  // and traffic animate under a pinned camera, as a player standing still sees.
  const still = await run(placed.look);
  await page.evaluate(() => window.__lisboaQA.freeze(false));
  const stillLive = await run(placed.look);
  await page.evaluate(() => window.__lisboaQA.freeze(true));
  const pan = await run(turn(placed.look, panDegrees));
  const scene = await page.evaluate(() => {
    const canvas = document.querySelector("#game canvas[aria-label='Lisbon in 3D']");
    return {
      graphics: document.querySelector("#game")?.dataset.graphics,
      sceneBuffer: [Number(canvas?.dataset.sceneWidth), Number(canvas?.dataset.sceneHeight)],
    };
  });
  await page.close();
  return {
    mode,
    ...scene,
    still,
    stillLive,
    pan,
    errors,
    hostLoad: { loadavg1: +loadavg()[0].toFixed(2), cpus: availableParallelism() },
  };
}

const results = await localGame(async (origin) => {
  const browser = await chromium.launch({ args: gpuArgs });
  try {
    const rows = [];
    for (const mode of modes) {
      const row = await measureMode(browser, origin, mode);
      console.log(
        `${mode}: still ${row.still.edgeShimmer.toFixed(3)} live ${row.stillLive.edgeShimmer.toFixed(3)} pan ${row.pan.edgeShimmer.toFixed(3)} ` +
          `| std-dev still ${row.still.edgeStdDev.toFixed(3)} live ${row.stillLive.edgeStdDev.toFixed(3)} pan ${row.pan.edgeStdDev.toFixed(3)} ` +
          `(edge px ${row.pan.edgePixels}, load ${row.hostLoad.loadavg1})`,
      );
      rows.push(row);
    }
    return { browser: browser.version(), rows };
  } finally {
    await browser.close();
  }
});

const [reference, ...others] = results.rows;
const reductions = others.map((row) => ({
  mode: row.mode,
  against: reference.mode,
  stillReduction: 1 - row.still.edgeShimmer / Math.max(1e-9, reference.still.edgeShimmer),
  liveReduction: 1 - row.stillLive.edgeShimmer / Math.max(1e-9, reference.stillLive.edgeShimmer),
  panReduction: 1 - row.pan.edgeShimmer / Math.max(1e-9, reference.pan.edgeShimmer),
  stillStdDevReduction: 1 - row.still.edgeStdDev / Math.max(1e-9, reference.still.edgeStdDev),
  liveStdDevReduction:
    1 - row.stillLive.edgeStdDev / Math.max(1e-9, reference.stillLive.edgeStdDev),
  panStdDevReduction: 1 - row.pan.edgeStdDev / Math.max(1e-9, reference.pan.edgeStdDev),
}));
for (const row of reductions)
  console.log(
    `${row.mode} vs ${row.against}: still ${(100 * row.stillReduction).toFixed(1)}% ` +
      `live ${(100 * row.liveReduction).toFixed(1)}% ` +
      `pan ${(100 * row.panReduction).toFixed(1)}% less shimmer; std-dev still ` +
      `${(100 * row.stillStdDevReduction).toFixed(1)}% live ${(100 * row.liveStdDevReduction).toFixed(1)}% ` +
      `pan ${(100 * row.panStdDevReduction).toFixed(1)}%`,
  );
function git(...args) {
  try {
    return execFileSync("git", args, { encoding: "utf8" }).trim();
  } catch {
    return "unknown";
  }
}
await mkdir(dirname(output), { recursive: true });
await writeFile(
  output,
  JSON.stringify(
    {
      command: process.argv.slice(1).join(" "),
      commit: git("rev-parse", "--short", "HEAD"),
      worktreeClean: git("status", "--porcelain", "--untracked-files=no") === "",
      hardware: `${cpus()[0]?.model ?? "unknown"}, ${availableParallelism()} cores, ${process.platform}`,
      preset,
      viewport: [width, height],
      view: viewName,
      frames,
      panDegrees,
      warmup,
      taaTuning,
      ...results,
      reductions,
    },
    null,
    2,
  ) + "\n",
);
if (results.rows.some((row) => row.errors.length)) process.exit(1);
