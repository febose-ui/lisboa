// Shadow swimming check (R4.5). Pans the camera 40° across Rua Augusta at
// 1.5 m over 10 s (40 one-degree steps, 250 ms each) with the clock frozen at
// 15:00 clear. Each pair of frames shares the eye, so frame A maps onto frame
// B exactly through the camera matrices; after that warp, any motion left on
// a high-contrast ground edge is the shadow itself moving. Static shadow
// edges must move less than 1 px (p95 of every pair).
//
//   LISBOA_PORT=5291 node tools/visual/shadow-swim.mjs [distDir] [out.json]
//
// distDir defaults to dist (run `npm run build` first).
import { preview } from "vite";
import { chromium } from "@playwright/test";
import { writeFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { findFreePort, previewOrigin, previewServerOptions } from "../local-preview.mjs";
import { edgeMotion, panTransform } from "./swim-math.mjs";

const [distDir = "dist", out = ".cache/swim/shadow-swim.json"] = process.argv.slice(2);
const LIMIT_PX = 1;
const STEPS = 40;
const STEP_MS = 250;
const WIDTH = 1920;
const HEIGHT = 1080;
/** The paving below the horizon, clear of the facades' window grids. */
const ROI = [0, 640, WIDTH, 440];
const START = { x: -107, z: -352 };
const BASE_YAW = Math.atan2(7, 11);

function setupDecoder(source) {
  window.edgeMotion = new Function("return (" + source + ")")();
  window.luma = async (png) => {
    const bitmap = await createImageBitmap(
      await (await fetch("data:image/png;base64," + png)).blob(),
    );
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext("2d");
    ctx.drawImage(bitmap, 0, 0);
    const { data, width, height } = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
    bitmap.close();
    const out = new Float32Array(width * height);
    for (let i = 0, p = 0; i < out.length; i++, p += 4)
      out[i] = 0.2126 * data[p] + 0.7152 * data[p + 1] + 0.0722 * data[p + 2];
    return { out, width, height };
  };
}

async function measurePair({ a, b, transform, roi }) {
  const first = await window.luma(a);
  const second = await window.luma(b);
  if (first.width !== second.width) throw new Error("Frame sizes differ");
  return window.edgeMotion(first.out, second.out, first.width, first.height, transform, roi);
}

let cpu2;
process.env.LISBOA_PORT = String(await findFreePort(Number(process.env.LISBOA_PORT || 5291)));
const server = await preview({
  build: { outDir: distDir },
  preview: previewServerOptions(),
  logLevel: "error",
});
const gpu = await chromium.launch({
  args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"],
});
const errors = [];
const frames = [];
let browserVersion = "";
try {
  browserVersion = gpu.version();
  const page = await gpu.newPage({ viewport: { width: WIDTH, height: HEIGHT } });
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.goto(`${previewOrigin()}/?world=lisbon&qa=1&gfx=high&daySeconds=86400&traffic=0`);
  await page.waitForFunction(
    () => document.querySelector("#game")?.dataset.state === "ready" && window.__lisboaQA,
    null,
    { timeout: 180000 },
  );
  await page.addStyleTag({
    content:
      "#game > :not(canvas[aria-label='Lisbon in 3D']), .lisboa-ui, .drive-hud { transition:none!important; animation:none!important; opacity:0 !important }",
  });
  const eye = await page.evaluate(
    async ({ start, yaw }) => {
      const qa = window.__lisboaQA;
      qa.freeze(true);
      qa.setHour(15);
      qa.setWeather("clear");
      // Stand the player well behind the eye so the body never enters the frame.
      await qa.teleport(start.x - Math.sin(yaw) * 8, start.z - Math.cos(yaw) * 8, yaw);
      return [start.x, (qa.height(start.x, start.z) ?? 0) + 1.5, start.z];
    },
    { start: START, yaw: BASE_YAW },
  );
  for (let step = 0; step <= STEPS; step++) {
    const yaw = BASE_YAW + ((step - STEPS / 2) * Math.PI) / 180;
    const look = [eye[0] + Math.sin(yaw) * 30, eye[1] - 1.2, eye[2] + Math.cos(yaw) * 30];
    await page.evaluate(([e, l]) => window.__lisboaQA.view(e, l), [eye, look]);
    if (step === 0) {
      await page.waitForFunction(
        () => {
          const s = window.__lisboaQA.streaming;
          return s.inFlight === 0 && s.queued === 0;
        },
        null,
        { timeout: 60000 },
      );
      await page.waitForTimeout(3000);
    }
    await page.waitForTimeout(STEP_MS);
    const camera = await page.evaluate(() => window.__lisboaQA.cameraState());
    const png = (await page.screenshot({ type: "png" })).toString("base64");
    frames.push({ yaw, camera, png });
    if (process.env.SWIM_KEEP) {
      await mkdir(process.env.SWIM_KEEP, { recursive: true });
      await writeFile(
        `${process.env.SWIM_KEEP}/${String(step).padStart(2, "0")}.png`,
        Buffer.from(png, "base64"),
      );
      await writeFile(
        `${process.env.SWIM_KEEP}/${String(step).padStart(2, "0")}.json`,
        JSON.stringify(camera),
      );
    }
  }
} finally {
  await gpu.close();
  await server.close();
}

// Decode and measure in a plain page: the comparison never touches the GPU.
const cpu = await chromium.launch({ args: ["--disable-gpu"] });
const pairs = [];
try {
  const page = await cpu.newPage();
  await page.evaluate(setupDecoder, edgeMotion.toString());
  for (let index = 1; index < frames.length; index++) {
    const first = frames[index - 1];
    const second = frames[index];
    const transform = panTransform(first.camera, second.camera);
    const result = await page.evaluate(measurePair, {
      a: first.png,
      b: second.png,
      transform,
      roi: ROI,
    });
    pairs.push({ pair: index, ...result });
  }
} finally {
  await cpu.close();
}

// Drift that could accumulate across the pan: frames 10° apart (informational;
// a larger warp resamples more, so these read higher than the pairs).
const spans = [];
{
  const page = await (cpu2 = await chromium.launch({ args: ["--disable-gpu"] })).newPage();
  await page.evaluate(setupDecoder, edgeMotion.toString());
  for (let index = 0; index + 10 < frames.length; index += 10) {
    const first = frames[index];
    const second = frames[index + 10];
    const result = await page.evaluate(measurePair, {
      a: first.png,
      b: second.png,
      transform: panTransform(first.camera, second.camera),
      roi: ROI,
    });
    spans.push({
      from: index,
      to: index + 10,
      edges: result.edges,
      p50: +result.p50.toFixed(3),
      p95: +result.p95.toFixed(3),
    });
  }
  await cpu2.close();
}

const sortedP95 = pairs.map((p) => p.p95).sort((a, b) => a - b);
const worst = pairs.reduce((a, b) => (b.p95 > a.p95 ? b : a), pairs[0]);
const report = {
  command: `node tools/visual/shadow-swim.mjs ${distDir}`,
  browser: `Chromium ${browserVersion}, ANGLE Metal`,
  preset: "high",
  resolution: `${WIDTH}x${HEIGHT}`,
  view: { start: START, heightM: 1.5, panDeg: STEPS, steps: STEPS, stepMs: STEP_MS, hour: 15 },
  roi: ROI,
  limitPx: LIMIT_PX,
  worstPairP95Px: +worst.p95.toFixed(3),
  medianPairP95Px: +sortedP95[sortedP95.length >> 1].toFixed(3),
  spans,
  pairs: pairs.map((p) => ({
    ...p,
    p50: +p.p50.toFixed(3),
    p95: +p.p95.toFixed(3),
    p99: +p.p99.toFixed(3),
    max: +p.max.toFixed(3),
  })),
  errors,
  pass: errors.length === 0 && pairs.every((p) => p.edges > 200 && p.p95 < LIMIT_PX),
};
await mkdir(dirname(out), { recursive: true });
await writeFile(out, JSON.stringify(report, null, 2) + "\n");
console.log(
  `shadow swim: ${pairs.length} pairs, worst p95 ${report.worstPairP95Px} px, median p95 ${report.medianPairP95Px} px (limit ${LIMIT_PX}) → ${report.pass ? "PASS" : "FAIL"}`,
);
if (!report.pass) process.exitCode = 1;
