// Deterministic fixed-view visual capture:
//   node tools/visual/capture.mjs docs/screenshots/v0/baseline --preset=cinematic --size=1920x1080
// Requires a running LISBOA server (LISBOA_ORIGIN or LISBOA_HOST/LISBOA_PORT).
import { availableParallelism, loadavg } from "node:os";
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { previewOrigin } from "../local-preview.mjs";

const root = new URL(".", import.meta.url);
const positional = process.argv.slice(2).filter((arg) => !arg.startsWith("--"));
const output = positional[0] ?? ".cache/visual/capture";
const flag = (name, fallback) =>
  process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const views = JSON.parse(await readFile(flag("views", new URL("views.json", root)), "utf8"));
const preset = flag("preset", "high");
const budgets = JSON.parse(await readFile(new URL("../perf/budgets.json", root), "utf8"));
const config = budgets.visualCapture.presets[preset];
assert(config, "Unknown preset " + preset);
const [width, height] = flag("size", config.viewport).split("x").map(Number);
const only = flag("only", "")
  .split(",")
  .map((name) => name.trim())
  .filter(Boolean);
const metricMs = Number(flag("metrics-ms", "5000"));
const settleMs = Number(flag("settle-ms", "3000"));
const fencedFrames = Number(flag("fenced-frames", "60"));
// Opt-in JS sampling profile per scene view, after the frame-time window:
//   --cpu-profile=3000   writes <out>/<view>.cpuprofile (summarise with tools/perf/cpu-hotspots.mjs)
const cpuProfileMs = Number(flag("cpu-profile", "0"));
// Opt-in WebGL call trace during the fenced window: --gl-trace lists the
// uploads and shader work in the slowest fenced frames.
const glTrace = process.argv.includes("--gl-trace");
// Throughput probe: --uncapped disables vsync and the game's frame pacing and
// pins the preset scene scale. The mean frame interval is then the real cost
// of a frame (CPU or GPU, whichever is slower) with no timer-query stalls.
// Frame budgets do not apply to these rows; see tools/perf/throughput.mjs.
const uncapped = process.argv.includes("--uncapped");
const selected = views.filter((view) => !only.length || only.includes(view.name));
assert(selected.length, "No views selected");
assert(Number.isFinite(width) && Number.isFinite(height) && width > 320 && height > 240);
assert(settleMs >= 3000 && metricMs >= 5000 && metricMs <= 10000);

const origin = process.env.LISBOA_ORIGIN ?? previewOrigin();
const gpuArgs =
  process.platform === "darwin"
    ? ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"]
    : ["--enable-unsafe-swiftshader"];
if (uncapped) gpuArgs.push("--disable-gpu-vsync", "--disable-frame-rate-limit");

// Evaluation overrides appended to every game URL, for example
// --query=tone=agx to compare tone mapping operators on the same views.
const query = flag("query", "")
  .split("&")
  .filter((pair) => /^[a-z][a-z0-9]*=[-a-z0-9.,]*$/i.test(pair))
  .map((pair) => "&" + pair)
  .join("");

function gameUrl(presetName, extra = "") {
  return `${origin}/?world=lisbon&qa=1&${uncapped ? "uncapped=1" : "profile=1"}&gfx=${presetName}&daySeconds=86400&traffic=0${query}${extra}`;
}

async function hidePerfOverlay(page) {
  await page.addStyleTag({
    content: [
      "#lisboa-perf-overlay{display:none!important}",
      // QA mode exposes developer controls for smoke tests. Visual evidence must
      // show the player-facing HUD instead; QA state is driven through the API.
      "#view-mode,#time-mode,#weather-mode,#graphics-mode,#mission-panel,#sound-controls,#credits{display:none!important}",
    ].join("\n"),
  });
}

async function waitFrames(page, count = 8) {
  const first = await page.evaluate(() => Number(document.querySelector("#game")?.dataset.frame));
  await page.waitForFunction(
    ([start, needed]) => Number(document.querySelector("#game")?.dataset.frame) >= start + needed,
    [first, count],
    { timeout: 20_000 },
  );
}

async function settle(page) {
  await page.waitForFunction(
    () => {
      const streaming = window.__lisboaQA?.streaming;
      return streaming && streaming.inFlight === 0 && streaming.queued === 0;
    },
    null,
    { timeout: 45_000 },
  );
  await waitFrames(page, 8);
  await page.waitForTimeout(settleMs);
}

async function resetMeasurements(page) {
  await page.evaluate(() => {
    window.__lisboaQA.resetProfile?.();
    window.LisboaPerf.reset();
  });
  await page.waitForFunction((ms) => window.LisboaPerf.snapshot().elapsedMs >= ms, metricMs, {
    polling: 100,
    timeout: 30000,
  });
}

async function measure(page, presetName) {
  return page.evaluate((expectedQuality) => {
    const snap = window.LisboaPerf?.snapshot?.() ?? {};
    const game = document.querySelector("#game");
    const canvas = game?.querySelector("canvas");
    const renderer = window.__lisboaQA?.rendererInfo?.() ?? {};
    return {
      frameSource: snap.frameSource,
      bufferChanges: snap.bufferChanges,
      fps: snap.fps,
      frames: snap.frames,
      elapsedMs: snap.elapsedMs,
      frameTimeMs: {
        p50: +snap.frameTimeMs.p50.toFixed(2),
        over33: snap.frameTimeMs.over33,
        over50: snap.frameTimeMs.over50,
        average: +(snap.frameTimeMs?.average ?? 0).toFixed(2),
        p95: +(snap.frameTimeMs?.p95 ?? 0).toFixed(2),
        p99: +(snap.frameTimeMs?.p99 ?? 0).toFixed(2),
        max: +(snap.frameTimeMs?.max ?? 0).toFixed(2),
      },
      draws: Math.round(snap.drawCallsPerFrame ?? 0),
      triangles: Math.round(snap.trianglesPerFrame ?? 0),
      jsHeapMB: snap.jsHeapMB === null ? null : +(snap.jsHeapMB ?? 0).toFixed(2),
      rendererMemory: renderer.memory ?? {},
      rendererPrograms: renderer.programs ?? 0,
      programRegistry: renderer.programRegistry,
      texturePolicyIssues: window.__lisboaQA.texturePolicyIssues(),
      textures: window.__lisboaQA.textureInventory?.(),
      rendererFrame: renderer.render ?? {},
      passes: renderer.passes,
      profile: renderer.profile,
      cpuWorkMs: window.__lisboaQA.cpuSummary?.(),
      wetness: renderer.wetness,
      quality: game?.dataset.graphics,
      expectedQuality,
      renderScale: game?.dataset.renderScale ?? "1",
      outputBuffer: canvas ? [canvas.width, canvas.height] : null,
      buffer: canvas
        ? [
            Number(canvas.dataset.sceneWidth) || canvas.width,
            Number(canvas.dataset.sceneHeight) || canvas.height,
          ]
        : null,
      chunks: Number(game?.dataset.chunks ?? 0),
      weather: game?.dataset.weather,
      front: game?.dataset.front,
      hour: window.__lisboaQA?.hour,
      mode: game.dataset.mode,
      position: window.__lisboaQA?.player?.position,
      car: window.__lisboaQA.car,
      softwareRendering: Boolean(snap.softwareRendering),
      gpu: snap.renderer ?? null,
    };
  }, presetName);
}

async function placeSceneView(page, view) {
  const camera = await page.evaluate(async (spec) => {
    const qa = window.__lisboaQA;
    qa.freeze(true);
    await qa.view(null);
    if (spec.weather) qa.setWeather(spec.weather);
    if (spec.hour !== undefined) qa.setHour(spec.hour);
    const landing =
      spec.x !== undefined && spec.z !== undefined
        ? await qa.teleport(spec.x, spec.z, spec.heading ?? 0, Boolean(spec.drive))
        : undefined;
    if (spec.carRelative) {
      if (!landing || !spec.drive) throw Error("Car framing needs a driving landing");
      // A blocked requested position can snap to either side of the street.
      // Anchor both camera points to that same safe road surface.
      const ground = qa.height(landing.x, landing.z);
      if (!Number.isFinite(ground)) throw Error("Missing road elevation for car framing");
      const relative = ([x, y, z]) => [landing.x + x, ground + y, landing.z + z];
      const from = relative(spec.eye),
        to = relative(spec.look);
      await qa.view(from, to);
      return { from, to, landing };
    }
    const point = ([x, lift, z]) => [x, (qa.height(...(spec.groundAt ?? [x, z])) ?? 0) + lift, z];
    let eye = spec.eye,
      look = spec.look;
    if (spec.crowdDistance) {
      const people = qa.praca?.people ?? [];
      const target = people
        .filter((p) => p.role !== "sit")
        .sort(
          (a, b) =>
            Math.hypot(a.x - spec.look[0], a.z - spec.look[2]) -
            Math.hypot(b.x - spec.look[0], b.z - spec.look[2]),
        )[0];
      if (!target) throw new Error("Missing Praça crowd");
      eye = [target.x - spec.crowdDistance * 0.8, 1.52, target.z - spec.crowdDistance * 0.6];
      look = [target.x, 1.08, target.z];
    }
    if (spec.tramStop) {
      const car = await qa.advanceTransit("tram-28e", spec.tramStop);
      if (!car) throw new Error("Missing tram stop " + spec.tramStop);
      const { x, z } = car.position;
      const dx = -Math.sin(car.heading),
        dz = -Math.cos(car.heading);
      eye = [x + 7 * dx - 3 * dz, 1.7, z + 7 * dz + 3 * dx];
      look = [x, 1.8, z];
    }
    const from = point(eye),
      to = point(look);
    await qa.view(from, to);
    return { from, to };
  }, view);
  await settle(page);
  return camera;
}

async function closeVisible(page, selector) {
  const control = page.locator(selector).first();
  if (await control.isVisible().catch(() => false)) {
    await control.click({ timeout: 1500 }).catch(() => {});
    await page.waitForTimeout(180);
  }
}

async function clearUi(page) {
  await page.evaluate(() => {
    window.__lisboaQA?.photo?.exit?.();
    window.__lisboaQA?.view?.(null);
    window.__lisboaQA?.clearWanted?.();
  });
  await closeVisible(page, '[data-action="close-map"]');
  await closeVisible(page, '[data-action="close-phone"]');
  for (let index = 0; index < 4; index++) {
    const screen = await page.evaluate(() => document.querySelector("#game")?.dataset.screen);
    if (!screen || screen === "play") break;
    await page.keyboard.press("Escape");
    await page.waitForTimeout(180);
  }
}

async function applyWorldState(page, view) {
  await page.evaluate(async (spec) => {
    const qa = window.__lisboaQA;
    // Pin requested chase velocity before the warm-up runs physics.
    qa.freeze(Boolean(spec.speedKmh));
    if (spec.weather) qa.setWeather(spec.weather);
    if (spec.hour !== undefined) qa.setHour(spec.hour);
    if (spec.x !== undefined && spec.z !== undefined)
      await qa.teleport(
        spec.x,
        spec.z,
        spec.heading ?? 0,
        spec.action === "hud-driving",
        (spec.speedKmh ?? 0) / 3.6,
      );
    await qa.view(null);
  }, view);
  await settle(page);
}

async function prepareUi(page, view) {
  await clearUi(page);
  await applyWorldState(page, view);
  switch (view.action) {
    case "hud-onfoot":
      if ((await page.evaluate(() => document.querySelector("#game")?.dataset.mode)) === "vehicle")
        await page.keyboard.press("KeyE");
      break;
    case "hud-driving":
      await page.waitForFunction(() => document.querySelector("#game")?.dataset.mode === "vehicle");
      break;
    case "map":
      await page.locator("#road-map").click();
      await page.waitForSelector(".lisboa-map-overlay:not([hidden])", { timeout: 90_000 });
      break;
    case "pause":
      await page.keyboard.press("Escape");
      await page.waitForFunction(() => document.querySelector("#game")?.dataset.screen === "pause");
      break;
    case "settings":
      await page.keyboard.press("Escape");
      await page.waitForFunction(() => document.querySelector("#game")?.dataset.screen === "pause");
      await page.locator('[data-action="settings"]').last().click();
      await page.waitForFunction(
        () => document.querySelector("#game")?.dataset.screen === "settings",
      );
      await page.locator(`[data-tab="${view.tab ?? "general"}"]`).click();
      break;
    case "missions":
      await page.evaluate(() => {
        window.__lisboaQA.freeze(false);
        window.__lisboaQA.startMission("dispatch-at-dawn");
      });
      await page.waitForSelector("#mission-current:not([hidden])", { timeout: 20_000 });
      await page.evaluate(() => window.__lisboaQA.freeze(true));
      break;
    case "wanted":
      await page.evaluate(() => {
        window.__lisboaQA.crime(0.34);
        window.__lisboaQA.crime(0.34);
      });
      await page.waitForFunction(() => Number(document.querySelector("#game")?.dataset.wanted) > 0);
      break;
    case "phone":
      await page.keyboard.press("KeyP");
      await page.waitForSelector(".lisboa-modal:not([hidden])", { timeout: 20_000 });
      break;
    case "photo":
      await page.keyboard.press("KeyO");
      await page.waitForSelector(".photo-mode", { timeout: 10_000 });
      break;
    default:
      break;
  }
  await page.waitForTimeout(450);
}

async function captureTitle(browser, presetName, out) {
  const page = await browser.newPage({ viewport: { width, height } });
  await page.goto(`${origin}/?qa=1&gfx=${presetName}&daySeconds=86400&traffic=0`);
  await page.waitForFunction(
    () => document.querySelector("#game")?.dataset.state === "ready",
    null,
    {
      timeout: 180_000,
    },
  );
  await page.waitForFunction(() => document.querySelector("#game")?.dataset.screen === "title");
  await page.waitForTimeout(700);
  await page.screenshot({ path: join(out, "title-screen.png") });
  await page.close();
  return { captured: true, target: "page" };
}

async function captureLoading(browser, presetName, out) {
  const page = await browser.newPage({ viewport: { width, height } });
  await page.goto(gameUrl(presetName), { waitUntil: "domcontentloaded", timeout: 30_000 });
  await page.waitForSelector("#loading-shell:not([hidden])", { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(180);
  await page.screenshot({ path: join(out, "loading-screen.png") });
  await page.close();
  return { captured: true, target: "page", transitional: true };
}

const browser = await chromium.launch({ args: gpuArgs });
const errors = [];
const warnings = [];
const rows = [];
try {
  await mkdir(output, { recursive: true });
  if (selected.some((view) => view.action === "title"))
    rows.push({ name: "title-screen", ...(await captureTitle(browser, preset, output)) });
  if (selected.some((view) => view.action === "loading"))
    rows.push({ name: "loading-screen", ...(await captureLoading(browser, preset, output)) });

  const page = await browser.newPage({ viewport: { width, height } });
  page.setDefaultTimeout(60_000);
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`error: ${message.text()}`);
    else if (message.type() === "warning") {
      if (
        /GL_INVALID_|framebuffer is incomplete|context lost|too many errors/i.test(message.text())
      ) {
        const failure = "WebGL: " + message.text();
        if (!errors.includes(failure)) errors.push(failure);
      } else warnings.push(`warning: ${message.text()}`);
    }
  });
  if (glTrace) await page.addInitScript({ path: "tools/perf/gl-trace.js" });
  async function boot(vehicle) {
    await page.goto(gameUrl(preset, "&vehicle=" + encodeURIComponent(vehicle)));
    await page.waitForFunction(
      () => document.querySelector("#game")?.dataset.state === "ready" && window.__lisboaQA,
      null,
      { timeout: 180_000 },
    );
    await page.addScriptTag({ path: "tools/perf/overlay.js" });
    await page.evaluate(() => window.LisboaPerf.start({ panel: false }));
    await hidePerfOverlay(page);
  }
  let activeVehicle;
  let driving = false;

  const canvas = page.locator("#game canvas[aria-label='Lisbon in 3D']");

  for (const view of selected) {
    if (view.action === "title" || view.action === "loading") continue;
    const vehicle = view.vehicle ?? "hatchback";
    // QA teleport deliberately preserves an occupied car. Restart before a
    // walking shot so the previous driver's pose cannot replace the subject.
    const needsDriver = Boolean(view.drive || view.action === "hud-driving");
    if (activeVehicle !== vehicle || (driving && !needsDriver)) {
      await boot(vehicle);
      activeVehicle = vehicle;
    }
    driving = needsDriver;
    const camera =
      view.kind === "ui" ? await prepareUi(page, view) : await placeSceneView(page, view);
    await resetMeasurements(page);
    const stats = await measure(page, preset);
    // Inclusive query backends (ANGLE Metal) need a separate serialised window.
    // It follows the frame-time sample so its stalls never enter p95/p99/max.
    if (stats.profile?.gpu?.exclusive === false && stats.draws > 0 && fencedFrames > 0) {
      if (glTrace)
        await page.evaluate(() => {
          window.__glTrace.frames = [];
          window.__glTrace.on = true;
        });
      stats.profile.gpuFenced = await page.evaluate(
        (frames) =>
          Promise.race([
            window.__lisboaQA.measureGpuFenced?.(frames) ?? null,
            new Promise((resolve) => setTimeout(() => resolve(null), 8000)),
          ]),
        fencedFrames,
      );
      if (glTrace) {
        const frames = await page.evaluate(() => {
          window.__glTrace.on = false;
          return window.__glTrace.frames;
        });
        const series = stats.profile.gpuFenced?.series ?? [];
        // The fenced window ends on the last traced frame; align from the end.
        const offset = frames.length - series.length;
        stats.glTrace = series
          .map((ms, index) => ({ ms, calls: frames[index + offset] ?? null }))
          .sort((a, b) => b.ms - a.ms)
          .slice(0, 6);
        stats.glTraceFrames = frames.length;
      }
    }
    if (cpuProfileMs > 0 && stats.draws > 0) {
      const session = await page.context().newCDPSession(page);
      await session.send("Profiler.enable");
      await session.send("Profiler.setSamplingInterval", { interval: 200 });
      await session.send("Profiler.start");
      await page.waitForTimeout(cpuProfileMs);
      const { profile } = await session.send("Profiler.stop");
      await writeFile(join(output, `${view.name}.cpuprofile`), JSON.stringify(profile));
      await session.detach();
    }
    assert.equal(stats.quality, preset);
    if (view.kind === "scene")
      assert.equal(stats.mode, needsDriver ? "vehicle" : "on-foot", view.name);
    if (view.vehicle) assert.equal(stats.car?.type, view.vehicle);
    if (view.speedKmh) assert(Math.abs(stats.car.speed * 3.6 - view.speedKmh) < 0.1);
    for (const issue of stats.texturePolicyIssues)
      errors.push(`${view.name}: texture policy ${JSON.stringify(issue)}`);
    const target = view.target === "page" ? page : canvas;
    // Locator screenshots include DOM painted over the WebGL canvas. Suppress
    // siblings only during scene readback and preserve the layout and clock.
    await target.screenshot({
      path: join(output, `${view.name}.png`),
      style:
        view.kind === "scene"
          ? "#game > :not(canvas[aria-label='Lisbon in 3D']), .lisboa-ui, .drive-hud { transition:none!important; animation:none!important; opacity:0 !important }"
          : undefined,
    });
    // Frame timings on a shared machine are only comparable at similar load.
    // Record the one-minute load and core count beside every sample.
    const hostLoad = { loadavg1: +loadavg()[0].toFixed(2), cpus: availableParallelism() };
    rows.push({ name: view.name, target: view.target ?? "canvas", camera, hostLoad, ...stats });
    console.log(view.name, JSON.stringify(stats));
  }
  if (activeVehicle) await page.evaluate(() => window.__lisboaQA?.freeze?.(false));
  await page.close();
} catch (error) {
  errors.push(`capture: ${error instanceof Error ? error.message : String(error)}`);
} finally {
  await browser.close();
}
const report = {
  version: rows.some((row) => row.profile) ? 3 : 2,
  browser: browser.version(),
  origin,
  preset,
  uncapped,
  query: query.slice(1),
  size: { width, height },
  metricMs,
  settleMs,
  views: selected,
  rows,
  errors,
  warnings,
};
await writeFile(join(output, "capture.json"), JSON.stringify(report, null, 2) + "\n");
console.log("browser errors:", errors.length ? [...new Set(errors)].join("\n") : "none");
if (warnings.length) console.log("warnings:", [...new Set(warnings)].join("\n"));
if (errors.length) process.exit(1);
