// Fixed-camera art review: node tools/play/realism-review.mjs <outDir> [--size=1920x1080]
// Positions use game X/Z plus a lift above sampled terrain, so the same views can be
// re-shot after visual work even when the bare-earth surface changes slightly.
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import preview from "../local-preview.json" with { type: "json" };

const origin = process.env.LISBOA_ORIGIN ?? `http://${preview.host}:${preview.port}`;
const output = process.argv.slice(2).find((arg) => !arg.startsWith("--")) ?? ".cache/play/realism";
const quality = process.argv.find((arg) => arg.startsWith("--gfx="))?.slice(6) ?? "cinematic";
assert(["cinematic", "balanced", "fast"].includes(quality));
const benchmark = process.argv.includes("--districts");
const sizeArg = process.argv.find((arg) => arg.startsWith("--size="))?.slice(7) ?? "1920x1080";
const [width, height] = sizeArg.split("x").map(Number);
await mkdir(output, { recursive: true });

const cameras = [
  {
    name: "player-portrait",
    x: -8,
    z: -33,
    heading: 0,
    eye: [-8.44, 1.65, -34.15],
    look: [-8, 1.45, -33],
  },
  {
    name: "praca-overview",
    x: -11,
    z: 34,
    heading: 0.135,
    eye: [38, 8.5, 108],
    look: [-10, 4.2, 5],
  },
  {
    name: "augusta-street",
    x: -107,
    z: -352,
    heading: -0.6,
    eye: [-107, 1.85, -352],
    look: [-100, 2.45, -341],
  },
  {
    name: "baixa-cross",
    x: -128,
    z: -296,
    heading: -2.85,
    eye: [-128, 1.9, -296],
    look: [-116, 2.2, -285],
  },
  {
    name: "alfama-lane",
    x: 446,
    z: -403,
    heading: 1.27,
    eye: [446, 1.8, -403],
    look: [457, 2.45, -414],
  },
  {
    name: "bica-steep",
    x: -835,
    z: -270,
    heading: 0.4,
    eye: [-812, 2.2, -342],
    look: [-850, 6.0, -225],
  },
  {
    name: "belem-waterfront",
    x: -6845,
    z: 1686,
    heading: 2.45,
    eye: [-6852, 2.4, 1688],
    look: [-6910, 8.0, 1764],
  },
  {
    name: "tagus-cais",
    x: -801,
    z: 269,
    heading: 0,
    eye: [-760, 12.0, 340],
    look: [-812, 2.0, 260],
  },
  {
    name: "crowd-close",
    x: -5,
    z: 20,
    heading: 0.2,
    eye: [-18, 1.75, -4],
    look: [8, 1.4, 24],
  },
  {
    name: "player-close",
    x: -8,
    z: -33,
    heading: 0,
    eye: [-8, 1.65, -36.5],
    look: [-8, 1.2, -33],
  },
  {
    name: "golden-hour-praca",
    x: -11,
    z: 34,
    heading: 0.135,
    hour: 20.5,
    eye: [38, 8.5, 108],
    look: [-10, 4.2, 5],
  },
  {
    name: "night-augusta",
    x: -107,
    z: -352,
    heading: -0.6,
    hour: 23,
    eye: [-107, 1.85, -352],
    look: [-100, 2.45, -341],
  },
  {
    name: "vehicle-front",
    x: -8,
    z: 33,
    heading: 0.135,
    drive: true,
    eye: [-11.4, 1.25, 28.9],
    look: [-8.3, 0.78, 33.0],
  },
  {
    name: "vehicle-close",
    x: -8,
    z: 33,
    heading: 0.135,
    drive: true,
    eye: [-4.6, 1.45, 37.2],
    look: [-8.3, 0.85, 33.0],
  },
  {
    name: "storm-baixa",
    x: -128,
    z: -296,
    heading: -2.85,
    drive: true,
    hour: 15,
    weather: "storm",
    eye: [-128, 1.9, -296],
    look: [-116, 2.2, -285],
  },
];

const districts = new Set([
  "praca-overview",
  "baixa-cross",
  "alfama-lane",
  "bica-steep",
  "belem-waterfront",
]);
const only = process.argv
  .find((arg) => arg.startsWith("--only="))
  ?.slice(7)
  .split(",");
const views = cameras.filter(
  (view) => (!benchmark || districts.has(view.name)) && (!only || only.includes(view.name)),
);
assert(views.length, "No matching camera");
const browser = await chromium.launch({
  args:
    process.platform === "darwin"
      ? ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"]
      : ["--enable-unsafe-swiftshader"],
});
const errors = [];
const warnings = [];
try {
  const page = await browser.newPage({ viewport: { width, height } });
  page.setDefaultTimeout(90_000);
  await page.routeWebSocket(origin.replace(/^http/, "ws") + "/**", () => {});
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`error: ${message.text()}`);
    else if (message.type() === "warning") warnings.push(`warning: ${message.text()}`);
  });
  await page.goto(`${origin}/?world=lisbon&qa=1&gfx=${quality}&hour=15`);
  await page.waitForFunction(
    () => document.querySelector("#game")?.dataset.state === "ready",
    null,
    { timeout: 180_000 },
  );
  await page.addScriptTag({ path: "tools/perf/overlay.js" });
  await page.evaluate(() => window.LisboaPerf.start());
  await page.addStyleTag({ content: "#lisboa-perf-overlay{display:none!important}" });
  const cleanCapture = (on) =>
    page.evaluate((enabled) => {
      document.getElementById("capture-clean")?.remove();
      if (!enabled) return;
      const style = document.createElement("style");
      style.id = "capture-clean";
      style.textContent = "#game>:not(canvas),body>:not(#game){display:none!important}";
      document.head.append(style);
    }, on);
  const canvas = page.locator("#game canvas[aria-label='Lisbon in 3D']");
  const rows = [];
  for (const view of views) {
    await page.evaluate(async (spec) => {
      const qa = window.__lisboaQA;
      if (spec.hour !== undefined) qa.setHour(spec.hour);
      else qa.setHour(15);
      await qa.teleport(spec.x, spec.z, spec.heading, Boolean(spec.drive));
      const point = ([x, lift, z]) => [x, (qa.height(x, z) ?? 0) + lift, z];
      await qa.view(point(spec.eye), point(spec.look));
    }, view);
    if (view.weather) await page.selectOption("#weather-mode", view.weather);
    else await page.selectOption("#weather-mode", "auto").catch(() => {});
    await page.waitForTimeout(benchmark ? 5000 : 2600);
    await page.evaluate(() => window.LisboaPerf.reset?.());
    await page.waitForTimeout(benchmark ? 3200 : 1600);
    const stats = await page.evaluate(() => {
      const snap = window.LisboaPerf.snapshot();
      const game = document.querySelector("#game");
      return {
        fps: +snap.fps.toFixed(1),
        averageFps: +(1000 / snap.frameTimeMs.average).toFixed(2),
        frames: snap.frames,
        quality: game.dataset.graphics,
        buffer: [game.querySelector("canvas").width, game.querySelector("canvas").height],
        p95Ms: +snap.frameTimeMs.p95.toFixed(2),
        draws: Math.round(snap.drawCallsPerFrame),
        triangles: Math.round(snap.trianglesPerFrame),
        renderer: snap.renderer,
        hour: window.__lisboaQA.hour,
        front: game.dataset.front,
        player: window.__lisboaQA.player.position,
        car: window.__lisboaQA.car,
      };
    });
    assert.equal(stats.quality.toLowerCase(), quality);
    if (!process.argv.includes("--metrics-only")) {
      await cleanCapture(true);
      await canvas.screenshot({ path: join(output, `${view.name}.png`) });
      await cleanCapture(false);
    }
    rows.push({ name: view.name, ...stats });
    console.log(view.name, JSON.stringify(stats));
  }
  await writeFile(
    join(output, "realism-review.json"),
    JSON.stringify({ size: { width, height }, views, rows, errors, warnings }, null, 2) + "\n",
  );
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
console.log("errors:", errors.length ? errors.join("\n") : "none");
if (warnings.length) console.log("warnings:", warnings.join("\n"));
