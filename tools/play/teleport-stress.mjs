// Stress streaming and shader/texture warm-up with repeated cross-city teleports.
//   node tools/play/teleport-stress.mjs .cache/play/teleport-stress
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { previewOrigin } from "../local-preview.mjs";
import budgets from "../perf/budgets.json" with { type: "json" };
import { summarizeFrameSamples, travelFailures } from "../perf/frame-metrics.mjs";

const output = process.argv[2] ?? ".cache/play/teleport-stress";
const origin = process.env.LISBOA_ORIGIN ?? previewOrigin();
const gpuArgs =
  process.platform === "darwin"
    ? ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"]
    : ["--enable-unsafe-swiftshader"];
const stops = [
  ["praca", -11, 34, false],
  ["alfama", 446, -403, false],
  ["baixa", -128, -296, false],
  ["graca", 600, -610, false],
  ["chiado", -470, -330, false],
  ["bairro-alto", -760, -560, false],
  ["cais", -801, 269, true],
  ["belem", -6845, 1686, true],
  ["bica", -974, -210, true],
  ["alcantara", -3070, 940, true],
  ["estrela", -2038, -664, true],
  ["restelo", -6353, 494, true],
  ["santos", -1693, 125, true],
  ["monsanto", -4633, -2076, true],
  ["praca-drive", -11, 34, true],
  ["alfama-drive", 446, -403, true],
  ["belem-drive", -6845, 1686, true],
];
const trace = process.env.TELEPORT_TRACE === "1";
const repeat = Number(process.env.TELEPORT_REPEATS ?? 2);
if (!Number.isSafeInteger(repeat) || repeat < 1) throw Error("Positive repeat count required");
const browser = await chromium.launch({ args: gpuArgs });
const errors = [];
const runs = [];
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`error: ${message.text()}`);
  });
  await page.goto(`${origin}/?world=lisbon&qa=1&gfx=high&traffic=0${trace ? "&profile=1" : ""}`);
  await page.waitForFunction(
    () => document.querySelector("#game")?.dataset.state === "ready" && window.__lisboaQA,
    null,
    { timeout: 180_000 },
  );
  await mkdir(output, { recursive: true });
  // One warm-up teleport outside the measured set: first use legitimately includes
  // shader and texture upload work that the loading warm-up cannot fully predict.
  await page.evaluate(() => window.__lisboaQA.teleport(-801, 269, 0, false));
  await page.waitForTimeout(900);
  for (let round = 0; round < repeat; round++) {
    // QA preserves an occupied car across jumps. Start each round on foot.
    if (round) {
      await page.reload();
      await page.waitForFunction(
        () => document.querySelector("#game")?.dataset.state === "ready" && window.__lisboaQA,
      );
    }
    for (const [name, x, z, drive] of stops) {
      const result = await page.evaluate(
        async ({ name, x, z, drive, trace }) => {
          const qa = window.__lisboaQA;
          const game = document.querySelector("#game");
          const started = performance.now();
          const samples = [];
          const canvas = game.querySelector("canvas[aria-label='Lisbon in 3D']");
          const sceneWidth = () => Number(canvas.dataset.sceneWidth) || canvas.width;
          const sceneHeight = () => Number(canvas.dataset.sceneHeight) || canvas.height;
          let width = sceneWidth(),
            height = sceneHeight();
          let sinceResize = null;
          let previousWork;
          let last = started;
          let lastFrame = game.dataset.frame;
          let active = true;
          function tick(now) {
            if (!active) return;
            if (lastFrame === game.dataset.frame) {
              requestAnimationFrame(tick);
              return;
            }
            lastFrame = game.dataset.frame;
            if (width !== sceneWidth() || height !== sceneHeight()) {
              width = sceneWidth();
              height = sceneHeight();
              sinceResize = 0;
            } else if (sinceResize !== null) sinceResize++;
            const work = trace ? qa.frameWork() : undefined;
            samples.push({
              ...(trace && now - last > 33 ? { previousWork, work } : {}),
              atMs: +(now - started).toFixed(1),
              frameMs: +(now - last).toFixed(2),
              width,
              height,
              sinceResize,
              outputWidth: canvas.width,
              outputHeight: canvas.height,
            });
            previousWork = work;
            last = now;
            requestAnimationFrame(tick);
          }
          requestAnimationFrame(tick);
          const teleportStarted = performance.now();
          await qa.teleport(x, z, 0, drive);
          const teleportResolvedMs = +(performance.now() - teleportStarted).toFixed(1);
          const reveal = game.dataset.travelReveal;
          // Use the animation timeline clock for both endpoints. performance.now()
          // in the reveal callback may already be several ms into this frame.
          const revealedAt = document.timeline.currentTime ?? performance.now();
          const warmup = samples.splice(0);
          last = revealedAt;
          lastFrame = game.dataset.frame;
          while (performance.now() - revealedAt < 2100)
            await new Promise((resolve) => setTimeout(resolve, 25));
          active = false;
          return {
            name,
            x,
            z,
            drive,
            teleportResolvedMs,
            mode: game.dataset.mode,
            reveal,
            warmup,
            samples: samples.map((s) => ({
              ...s,
              atMs: +(s.atMs - (revealedAt - started)).toFixed(1),
            })),
            renderer: qa.rendererInfo(),
            streaming: qa.streaming,
            heapMB: performance.memory
              ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(2)
              : null,
            frame: Number(game?.dataset.frame ?? 0),
          };
        },
        { name, x, z, drive, trace },
      );
      const summary = summarizeFrameSamples(result.samples);
      const failures = travelFailures(name, result.reveal, summary, budgets.teleport);
      if (result.mode !== (drive ? "vehicle" : "on-foot"))
        failures.push(name + " unexpected mode " + result.mode);
      errors.push(...failures);
      runs.push({
        ...result,
        samples: undefined,
        events: result.samples.filter((s) => s.frameMs > 33 || s.sinceResize === 0),
        warmupResizes: result.warmup.filter((s) => s.sinceResize === 0),
        warmup: summarizeFrameSamples(result.warmup),
        summary,
        failures,
      });
      console.log(
        `${round + 1}/${name}: worst ${summary.worstMs} ms, 1% low ${summary.onePercentLowFps} fps, stable ${summary.timeToStableMs ?? "never"} ms`,
      );
    }
  }
  await writeFile(
    join(output, "teleport-stress.json"),
    JSON.stringify(
      {
        origin,
        trace,
        viewport: { width: 1920, height: 1080 },
        preset: "high",
        runs,
        errors,
        worstMs: Math.max(...runs.map((run) => run.summary.worstMs)),
        worstOnePercentLowFps: Math.min(...runs.map((run) => run.summary.onePercentLowFps)),
      },
      null,
      2,
    ) + "\n",
  );
} finally {
  await browser.close();
}
if (errors.length) {
  console.error([...new Set(errors)].join("\n"));
  process.exit(1);
}
const worst = Math.max(...runs.map((run) => run.summary.worstMs));
console.log(`teleport stress passed: worst frame ${worst} ms across ${runs.length} jumps`);
