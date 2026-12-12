// Cinematic photo-mode verification and district captures:
// node tools/play/photo-mode.mjs <outDir> [--size=1280x720] [--metrics-only]
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import preview from "../local-preview.json" with { type: "json" };

const origin = process.env.LISBOA_ORIGIN ?? `http://${preview.host}:${preview.port}`;
const output =
  process.argv.slice(2).find((arg) => !arg.startsWith("--")) ?? ".cache/play/photo-mode";
const sizeArg = process.argv.find((arg) => arg.startsWith("--size="))?.slice(7) ?? "1280x720";
const [width, height] = sizeArg.split("x").map(Number);
const metricsOnly = process.argv.includes("--metrics-only");
await mkdir(output, { recursive: true });

const views = [
  {
    name: "praca-overview",
    eye: [38, 8.5, 108],
    look: [-10, 4.2, 5],
    focus: 58,
  },
  {
    name: "augusta-street",
    eye: [-107, 1.85, -352],
    look: [-100, 2.45, -341],
    focus: 14,
  },
  {
    name: "alfama-lane",
    eye: [446, 1.8, -403],
    look: [457, 2.45, -414],
    focus: 16,
  },
  {
    name: "bica-steep",
    eye: [-812, 2.2, -342],
    look: [-850, 6, -225],
    focus: 44,
  },
  {
    name: "belem-waterfront",
    eye: [-6852, 2.4, 1688],
    look: [-6910, 8, 1764],
    focus: 52,
  },
];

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
  await page.goto(`${origin}/?world=lisbon&qa=1&gfx=cinematic&hour=15`);
  await page.waitForFunction(
    () => document.querySelector("#game")?.dataset.state === "ready",
    null,
    { timeout: 180_000 },
  );
  await page.waitForFunction(
    () => Number(document.querySelector("#game")?.dataset.frame ?? 0) > 5,
    null,
    { timeout: 15_000 },
  );
  await page.addScriptTag({ path: "tools/perf/overlay.js" });
  await page.evaluate(() => window.LisboaPerf.start());
  await page.addStyleTag({ content: "#lisboa-perf-overlay{display:none!important}" });

  await page.keyboard.press("KeyO");
  await page.waitForTimeout(350);
  let state = await page.evaluate(() => window.__lisboaQA.photo.state);
  assert.equal(state.active, true);
  assert.equal(state.interfaceVisible, true);
  assert.equal(await page.locator(".photo-mode-panel").isVisible(), true);
  const hudVisibility = await page
    .locator(".hud")
    .evaluate((el) => getComputedStyle(el).visibility);
  assert.equal(hudVisibility, "hidden");

  const start = state.position;
  await page.keyboard.down("KeyW");
  await page.waitForTimeout(450);
  await page.keyboard.up("KeyW");
  state = await page.evaluate(() => window.__lisboaQA.photo.state);
  const moved = Math.hypot(state.position.x - start.x, state.position.z - start.z);
  assert(moved > 0.8, `free camera moved only ${moved}m`);

  const yawBefore = state.yaw;
  await page.mouse.move(Math.round(width * 0.45), Math.round(height * 0.5));
  await page.mouse.down();
  await page.mouse.move(Math.round(width * 0.45) + 120, Math.round(height * 0.5), {
    steps: 8,
  });
  await page.mouse.up();
  await page.waitForTimeout(180);
  state = await page.evaluate(() => window.__lisboaQA.photo.state);
  assert(Math.abs(state.yaw - yawBefore) > 0.05, "drag look did not turn the photo camera");

  const setRange = async (name, value) =>
    page.locator(`[data-control="${name}"]`).evaluate((el, next) => {
      el.value = next;
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }, value);
  await setRange("time", "20.5");
  await page.selectOption('[data-control="weather"]', "rain");
  await setRange("focus", "22");
  await setRange("aperture", "0.65");
  await setRange("fov", "42");
  await page.waitForTimeout(350);
  state = await page.evaluate(() => window.__lisboaQA.photo.state);
  assert.equal(Math.round(state.hour * 4) / 4, 20.5);
  assert.equal(state.weather, "rain");
  assert.equal(state.focus, 22);
  assert.equal(state.aperture, 0.65);
  assert.equal(state.fov, 42);
  if (!metricsOnly)
    await page.screenshot({ path: join(output, "photo-mode-interface.png"), fullPage: false });

  await page.keyboard.press("KeyH");
  await page.waitForTimeout(150);
  state = await page.evaluate(() => window.__lisboaQA.photo.state);
  assert.equal(state.interfaceVisible, false);
  assert.equal(await page.locator(".photo-mode-panel").isHidden(), true);

  await page.evaluate(() => {
    const photo = window.__lisboaQA.photo;
    photo.setHour(15);
    photo.setWeather("clear");
    photo.setFov(50);
    photo.setDepthOfField({ focus: 35, aperture: 0.32 });
    photo.setInterfaceVisible(false);
  });

  const canvas = page.locator("#game canvas[aria-label='Lisbon in 3D']");
  const rows = [];
  for (const view of views) {
    await page.evaluate(async (spec) => {
      const qa = window.__lisboaQA;
      qa.photo.setHour(15);
      qa.photo.setWeather("clear");
      qa.photo.setDepthOfField({ focus: spec.focus, aperture: 0.32 });
      const point = ([x, lift, z]) => [x, (qa.height(x, z) ?? 0) + lift, z];
      await qa.photo.view(point(spec.eye), point(spec.look));
    }, view);
    await page.waitForTimeout(2600);
    await page.evaluate(() => window.LisboaPerf.reset?.());
    await page.waitForTimeout(1600);
    const stats = await page.evaluate(() => {
      const snap = window.LisboaPerf.snapshot();
      const game = document.querySelector("#game");
      return {
        fps: +snap.fps.toFixed(1),
        averageFps: +(1000 / snap.frameTimeMs.average).toFixed(2),
        p95Ms: +snap.frameTimeMs.p95.toFixed(2),
        draws: Math.round(snap.drawCallsPerFrame),
        triangles: Math.round(snap.trianglesPerFrame),
        renderer: snap.renderer,
        quality: game.dataset.graphics,
        buffer: [game.querySelector("canvas").width, game.querySelector("canvas").height],
        photo: window.__lisboaQA.photo.state,
      };
    });
    assert.equal(stats.quality, "cinematic");
    assert.equal(stats.photo.active, true);
    if (!metricsOnly) await canvas.screenshot({ path: join(output, `${view.name}.png`) });
    rows.push({ name: view.name, ...stats });
    console.log(view.name, JSON.stringify(stats));
  }

  if (!metricsOnly) {
    const showcase = [
      { ...views[0], name: "showcase-golden-praca", hour: 20.5, weather: "clear" },
      { ...views[1], name: "showcase-night-rain-augusta", hour: 23, weather: "rain" },
      { ...views[4], name: "showcase-haze-belem", hour: 8, weather: "haze" },
    ];
    for (const view of showcase) {
      await page.evaluate(async (spec) => {
        const qa = window.__lisboaQA;
        qa.photo.setHour(spec.hour);
        qa.photo.setWeather(spec.weather);
        qa.photo.setDepthOfField({ focus: spec.focus, aperture: 0.38 });
        const point = ([x, lift, z]) => [x, (qa.height(x, z) ?? 0) + lift, z];
        await qa.photo.view(point(spec.eye), point(spec.look));
      }, view);
      await page.waitForTimeout(2800);
      await canvas.screenshot({ path: join(output, `${view.name}.png`) });
      console.log(view.name);
    }
  }

  await writeFile(
    join(output, "photo-mode.json"),
    JSON.stringify({ size: { width, height }, views, rows, errors, warnings }, null, 2) + "\n",
  );
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
console.log("errors:", errors.length ? errors.join("\n") : "none");
if (warnings.length) console.log("warnings:", warnings.join("\n"));
