// Stress streaming and shader/texture warm-up with repeated cross-city teleports.
//   node tools/play/teleport-stress.mjs .cache/play/teleport-stress
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { previewOrigin } from "../local-preview.mjs";
import { summarizeFrameSamples } from "../perf/frame-metrics.mjs";

const output = process.argv[2] ?? ".cache/play/teleport-stress";
const origin = process.env.LISBOA_ORIGIN ?? previewOrigin();
const gpuArgs =
  process.platform === "darwin"
    ? ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"]
    : ["--enable-unsafe-swiftshader"];
const stops = [
  ["praca", -11, 34, false],
  ["alfama", 446, -403, false],
  ["belem", -6845, 1686, true],
  ["baixa", -128, -296, false],
  ["cais", -801, 269, true],
  ["graca", 600, -610, false],
  ["chiado", -470, -330, false],
  ["praca-drive", -11, 34, true],
  ["alfama-drive", 446, -403, true],
  ["belem-drive", -6845, 1686, true],
];
const repeat = Number(process.env.TELEPORT_REPEATS ?? 2);
const browser = await chromium.launch({ args: gpuArgs });
const errors = [];
const runs = [];
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`error: ${message.text()}`);
  });
  await page.goto(`${origin}/?world=lisbon&qa=1&gfx=cinematic&traffic=0`);
  await page.waitForFunction(
    () => document.querySelector("#game")?.dataset.state === "ready" && window.__lisboaQA,
    null,
    { timeout: 180_000 },
  );
  await mkdir(output, { recursive: true });
  // One warm-up teleport outside the measured set: first use legitimately includes
  // shader and texture upload work that the loading warm-up cannot fully predict.
  await page.evaluate(() => window.__lisboaQA.teleport(-801, 269, 0, true));
  await page.waitForTimeout(900);
  for (let round = 0; round < repeat; round++) {
    for (const [name, x, z, drive] of stops) {
      const result = await page.evaluate(
        async ({ name, x, z, drive }) => {
          const qa = window.__lisboaQA;
          const game = document.querySelector("#game");
          const started = performance.now();
          const samples = [];
          let last = started;
          let active = true;
          function tick(now) {
            if (!active) return;
            samples.push({ atMs: +(now - started).toFixed(1), frameMs: +(now - last).toFixed(2) });
            last = now;
            requestAnimationFrame(tick);
          }
          requestAnimationFrame(tick);
          const teleportStarted = performance.now();
          await qa.teleport(x, z, 0, drive);
          const teleportResolvedMs = +(performance.now() - teleportStarted).toFixed(1);
          while (performance.now() - started < 2100)
            await new Promise((resolve) => setTimeout(resolve, 25));
          active = false;
          return {
            name,
            x,
            z,
            drive,
            teleportResolvedMs,
            samples,
            renderer: qa.rendererInfo(),
            streaming: qa.streaming,
            heapMB: performance.memory
              ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(2)
              : null,
            frame: Number(game?.dataset.frame ?? 0),
          };
        },
        { name, x, z, drive },
      );
      const summary = summarizeFrameSamples(result.samples);
      runs.push({ ...result, samples: undefined, summary });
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
        viewport: { width: 1920, height: 1080 },
        preset: "cinematic",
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
if (worst > 33) {
  console.error(`teleport stress failed: worst frame ${worst} ms > 33 ms`);
  process.exit(1);
}
console.log(`teleport stress passed: worst frame ${worst} ms across ${runs.length} jumps`);
