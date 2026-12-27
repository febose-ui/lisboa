// Exposure flicker check (R3). Drives the hero car down Rua Augusta by day
// and samples the presented frame after every rendered frame. The mean
// linear luminance of the adapted output must change by no more than 8 %
// from one frame to the next.
//
//   LISBOA_PORT=5291 node tools/visual/exposure-flicker.mjs [distDir] [out.json]
//
// distDir defaults to dist (run `npm run build` first).
import { preview } from "vite";
import { chromium } from "@playwright/test";
import { writeFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { findFreePort, previewOrigin, previewServerOptions } from "../local-preview.mjs";
import { frameSteps } from "./flicker-math.mjs";

const [distDir = "dist", out = ".cache/flicker/exposure.json"] = process.argv.slice(2);
const LIMIT = 0.08;
process.env.LISBOA_PORT = String(await findFreePort(Number(process.env.LISBOA_PORT || 5291)));
const server = await preview({
  build: { outDir: distDir },
  preview: previewServerOptions(),
  logLevel: "error",
});
const browser = await chromium.launch({
  args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"],
});
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  page.on("pageerror", (error) => errors.push(String(error)));
  // Sample right after the callback that rendered a new frame, while the
  // drawing buffer still holds it.
  await page.addInitScript(() => {
    const original = window.requestAnimationFrame.bind(window);
    const small = document.createElement("canvas");
    small.width = 96;
    small.height = 54;
    let last = -1;
    const decode = (v) => {
      const c = v / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    window.requestAnimationFrame = (callback) =>
      original((time) => {
        callback(time);
        const record = window.__lisboaFlicker;
        const game = document.querySelector("#game");
        const frame = Number(game?.dataset.frame ?? -1);
        if (!record || frame === last) return;
        last = frame;
        const canvas = document.querySelector("canvas[aria-label='Lisbon in 3D']");
        if (!canvas) return;
        const context = small.getContext("2d", { willReadFrequently: true });
        context.drawImage(canvas, 0, 0, small.width, small.height);
        const { data } = context.getImageData(0, 0, small.width, small.height);
        let sum = 0;
        for (let i = 0; i < data.length; i += 4)
          sum +=
            0.2126 * decode(data[i]) + 0.7152 * decode(data[i + 1]) + 0.0722 * decode(data[i + 2]);
        record.push({ t: time, frame, luminance: sum / (data.length / 4) });
      });
  });
  await page.goto(`${previewOrigin()}/?world=lisbon&qa=1&gfx=high&daySeconds=86400&traffic=0`);
  await page.waitForFunction(
    () => document.querySelector("#game")?.dataset.state === "ready" && window.__lisboaQA,
    null,
    { timeout: 180_000 },
  );
  // Rua Augusta, Rossio end to the arch, on the mapped centreline.
  const [x, z, endX, endZ] = [-161, -527, -55, -183];
  const dx = endX - x;
  const dz = endZ - z;
  const n = Math.ceil(Math.hypot(dx, dz));
  const path = Array.from({ length: n + 1 }, (_, i) => ({
    x: x + (dx * i) / n,
    z: z + (dz * i) / n,
  }));
  await page.evaluate(
    async ([x, z, heading]) => {
      const qa = window.__lisboaQA;
      qa.setWeather("clear");
      qa.setHour(13);
      await qa.teleport(x, z, heading, true);
    },
    [x, z, Math.atan2(-dx, -dz)],
  );
  await page.waitForFunction(
    () => {
      const s = window.__lisboaQA.streaming;
      return s.inFlight === 0 && s.queued === 0;
    },
    null,
    { timeout: 60_000 },
  );
  // Let eye adaptation settle on the start frame before recording.
  await page.waitForTimeout(4000);
  const samples = await page.evaluate(async (path) => {
    const qa = window.__lisboaQA;
    window.__lisboaFlicker = [];
    qa.autopilot(path, 16);
    const start = performance.now();
    while (performance.now() - start < 20_000)
      await new Promise((resolve) => setTimeout(resolve, 250));
    qa.autopilot(null);
    const record = window.__lisboaFlicker;
    window.__lisboaFlicker = undefined;
    return { record, metres: qa.autopilotIndex };
  }, path);
  const steps = frameSteps(samples.record.map((s) => s.luminance));
  const result = {
    command: `LISBOA_PORT=${process.env.LISBOA_PORT} node tools/visual/exposure-flicker.mjs ${distDir} ${out}`,
    route: "Rua Augusta, (-161,-527) to (-55,-183) at 16 m/s, 13:00 clear, High 1920x1080",
    metres: samples.metres,
    frames: samples.record.length,
    seconds: samples.record.length ? (samples.record.at(-1).t - samples.record[0].t) / 1000 : 0,
    limit: LIMIT,
    ...steps,
    pass: samples.record.length > 300 && steps.maxStep <= LIMIT && errors.length === 0,
    errors,
    series: samples.record.map((s) => Number(s.luminance.toFixed(5))),
  };
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, JSON.stringify(result, null, 2) + "\n");
  console.log(JSON.stringify({ ...result, series: `${result.series.length} samples` }, null, 2));
  if (!result.pass) process.exitCode = 1;
} finally {
  await browser.close();
  await server.close();
}
