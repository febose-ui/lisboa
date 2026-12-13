// Cascade transition check (R4). In a forward drive each cascade boundary
// sweeps over the ground at the car's speed. Here the camera stays put on
// Rua Augusta at driving eye height and the split distances move instead
// (±8 % and ±15 %), so the boundary crosses the same paving with no
// parallax in the way. If transitions are invisible, a render with moved
// splits differs from the shipped render by no visible band.
//
//   LISBOA_PORT=5291 node tools/visual/cascade-seam.mjs [distDir] [out.json]
import { preview } from "vite";
import { chromium } from "@playwright/test";
import { writeFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { findFreePort, previewOrigin, previewServerOptions } from "../local-preview.mjs";
import { bandDifference } from "./swim-math.mjs";

const [distDir = "dist", out = ".cache/swim/cascade-seam.json"] = process.argv.slice(2);
/** Worst row of the ground may change by at most this many 8-bit luma levels
 * on average: about 1 % of a mid-grey, below a just-noticeable step. */
const LIMIT_ROW_LEVELS = 2;
const SCALES = [0.85, 0.92, 1.08, 1.15];
const WIDTH = 1920;
const HEIGHT = 1080;
const ROI = [0, 560, WIDTH, 520];
const START = { x: -107, z: -352 };
const YAW = Math.atan2(7, 11);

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
const shots = [];
let browserVersion = "";
try {
  browserVersion = gpu.version();
  const page = await gpu.newPage({ viewport: { width: WIDTH, height: HEIGHT } });
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.goto(`${previewOrigin()}/?world=lisbon&qa=1&gfx=high&daySeconds=86400&traffic=0`);
  await page.waitForFunction(
    () =>
      document.querySelector("#game")?.dataset.state === "ready" &&
      window.__lisboaQA &&
      window.__lisboaShadows,
    null,
    { timeout: 180000 },
  );
  await page.addStyleTag({
    content:
      "#game > :not(canvas[aria-label='Lisbon in 3D']), .lisboa-ui, .drive-hud { transition:none!important; animation:none!important; opacity:0 !important }",
  });
  await page.evaluate(
    async ({ start, yaw }) => {
      const qa = window.__lisboaQA;
      qa.freeze(true);
      qa.setHour(15);
      qa.setWeather("clear");
      await qa.teleport(start.x - Math.sin(yaw) * 8, start.z - Math.cos(yaw) * 8, yaw);
      const y = (qa.height(start.x, start.z) ?? 0) + 1.3;
      await qa.view(
        [start.x, y, start.z],
        [start.x + Math.sin(yaw) * 120, y - 3, start.z + Math.cos(yaw) * 120],
      );
    },
    { start: START, yaw: YAW },
  );
  await page.waitForFunction(
    () => {
      const s = window.__lisboaQA.streaming;
      return s.inFlight === 0 && s.queued === 0;
    },
    null,
    { timeout: 60000 },
  );
  await page.waitForTimeout(3000);
  for (const scale of [1, 1, ...SCALES]) {
    const splits = await page.evaluate((s) => window.__lisboaShadows.setSplitScale(s), scale);
    await page.waitForTimeout(800);
    const png = await page.screenshot({ type: "png" });
    shots.push({ scale, splits, png: png.toString("base64") });
    if (process.env.SEAM_KEEP) {
      await mkdir(process.env.SEAM_KEEP, { recursive: true });
      await writeFile(`${process.env.SEAM_KEEP}/${shots.length - 1}-${scale}.png`, png);
    }
  }
  await page.evaluate(() => window.__lisboaShadows.setSplitScale(1));
} finally {
  await gpu.close();
  await server.close();
}

const cpu = await chromium.launch({ args: ["--disable-gpu"] });
const results = [];
try {
  const page = await cpu.newPage();
  await page.evaluate((source) => {
    window.bandDifference = new Function("return (" + source + ")")();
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
  }, bandDifference.toString());
  const [base, ...rest] = shots;
  for (const shot of rest) {
    const result = await page.evaluate(
      async ({ a, b, roi }) => {
        const first = await window.luma(a);
        const second = await window.luma(b);
        return window.bandDifference(first.out, second.out, first.width, first.height, roi);
      },
      { a: base.png, b: shot.png, roi: ROI },
    );
    results.push({
      scale: shot.scale,
      splitsM: shot.splits,
      worstRowLevels: +result.worstRow.toFixed(3),
      worstRowY: result.worstRowY,
      p99Levels: +result.p99.toFixed(2),
      meanLevels: +result.mean.toFixed(3),
    });
  }
} finally {
  await cpu.close();
}

const [floor, ...moved] = results;
const report = {
  command: `node tools/visual/cascade-seam.mjs ${distDir}`,
  browser: `Chromium ${browserVersion}, ANGLE Metal`,
  preset: "high",
  resolution: `${WIDTH}x${HEIGHT}`,
  view: { start: START, eyeHeightM: 1.3, hour: 15, weather: "clear" },
  roi: ROI,
  shippedSplitsM: shots[0]?.splits,
  limitRowLevels: LIMIT_ROW_LEVELS,
  noiseFloor: floor,
  moved,
  errors,
  pass:
    errors.length === 0 &&
    floor.worstRowLevels < 0.5 &&
    moved.every((m) => m.worstRowLevels < LIMIT_ROW_LEVELS),
};
await mkdir(dirname(out), { recursive: true });
await writeFile(out, JSON.stringify(report, null, 2) + "\n");
console.log(
  `cascade seam: floor ${floor.worstRowLevels}, worst moved row ${Math.max(...moved.map((m) => m.worstRowLevels))} levels (limit ${LIMIT_ROW_LEVELS}) → ${report.pass ? "PASS" : "FAIL"}`,
);
if (!report.pass) process.exitCode = 1;
