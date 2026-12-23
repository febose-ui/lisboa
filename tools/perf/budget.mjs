#!/usr/bin/env node
/**
 * LISBOA W15 cold-start and route budget report.
 *
 * Boots the game in headless Chromium, records the initial transfer, the time
 * until `#game[data-state=ready]`, and a short drive segment with the W15
 * overlay (fps, draw calls, triangles, JS heap).
 *
 *   node tools/perf/budget.mjs                 # production preview build (fixture)
 *   node tools/perf/budget.mjs --mode dev      # Vite dev server
 *   node tools/perf/budget.mjs --world lisbon  # real Lisbon world (needs public/lisbon)
 *   node tools/perf/budget.mjs --strict        # non-zero exit if a scaffold budget fails
 *
 * It writes test-results/perf/budget.json and budget.md (ignored outputs) and
 * never edits the application or the lead's smoke harness.
 */
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { availableParallelism, platform, release, totalmem } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const OVERLAY = join(ROOT, "tools/perf/overlay.js");
const BUDGETS = JSON.parse(readFileSync(join(ROOT, "tools/perf/budgets.json"), "utf8"));
const VITE_BIN = join(ROOT, "node_modules/vite/bin/vite.js");

function parseArgs(argv) {
  const options = {
    mode: "preview",
    port: 4182,
    seconds: 20,
    out: "test-results/perf",
    strict: false,
    skipBuild: false,
    headed: false,
    world: "fixture",
    spot: undefined,
    label: null,
    drive: false,
  };
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === "--mode") options.mode = argv[++index] ?? options.mode;
    else if (arg === "--port") options.port = Number(argv[++index] ?? options.port);
    else if (arg === "--seconds") options.seconds = Number(argv[++index] ?? options.seconds);
    else if (arg === "--out") options.out = argv[++index] ?? options.out;
    else if (arg === "--world") options.world = argv[++index] ?? options.world;
    else if (arg === "--spot") options.spot = argv[++index] ?? options.spot;
    else if (arg === "--label") options.label = argv[++index] ?? options.label;
    else if (arg === "--strict") options.strict = true;
    else if (arg === "--skip-build") options.skipBuild = true;
    else if (arg === "--headed") options.headed = true;
    else if (arg === "--drive") options.drive = true;
    else if (arg === "--help" || arg === "-h") {
      console.log(
        "Usage: node tools/perf/budget.mjs [--mode preview|dev] [--port 4182]\n" +
          "       [--world fixture|lisbon|streamed] [--spot <name>] [--seconds 20]\n" +
          "       [--out test-results/perf] [--label <name>] [--skip-build] [--strict] [--headed] [--drive]",
      );
      process.exit(0);
    } else throw new Error(`Unknown argument: ${arg}`);
  }
  if (!["preview", "dev"].includes(options.mode)) throw new Error("--mode must be preview or dev");
  if (!["fixture", "lisbon", "streamed"].includes(options.world)) {
    throw new Error("--world must be fixture, lisbon or streamed");
  }
  if (!Number.isFinite(options.port) || options.port <= 0)
    throw new Error("--port must be a number");
  if (!Number.isInteger(options.seconds) || options.seconds < 5)
    throw new Error("--seconds must be an integer of at least 5");
  if (options.world === "lisbon" && options.spot && options.spot !== "praca" && !options.drive)
    throw new Error(
      "The fixed Lisbon reference uses Praça do Comércio; pass --drive for other spots",
    );
  return options;
}

const options = parseArgs(process.argv.slice(2));
const origin = `http://127.0.0.1:${options.port}`;

function run(command, args, spawnOptions = {}) {
  return spawn(command, args, {
    cwd: ROOT,
    stdio: "inherit",
    shell: platform() === "win32",
    ...spawnOptions,
  });
}

async function build() {
  process.stdout.write("Building production bundle...\n");
  const child = run("npm", ["run", "build"]);
  const [code] = await once(child, "exit");
  if (code !== 0) throw new Error(`npm run build failed with exit code ${code}`);
}

function startServer() {
  if (!existsSync(VITE_BIN)) throw new Error("Vite is not installed; run npm ci");
  const args =
    options.mode === "preview"
      ? [VITE_BIN, "preview", "--host", "127.0.0.1", "--port", String(options.port), "--strictPort"]
      : [VITE_BIN, "--host", "127.0.0.1", "--port", String(options.port), "--strictPort"];
  const child = run(process.execPath, args, {
    detached: platform() !== "win32",
    stdio: ["ignore", "inherit", "inherit"],
  });
  return child;
}

async function stopServer(server) {
  if (!server || server.exitCode !== null || server.pid === undefined) return;
  process.kill(platform() === "win32" ? server.pid : -server.pid, "SIGTERM");
  await Promise.race([once(server, "exit"), delay(5000)]);
}

async function waitForServer(server) {
  for (let attempt = 0; attempt < 120 && server.exitCode === null; attempt++) {
    try {
      const response = await fetch(origin, { redirect: "manual" });
      if (response.ok || response.status === 304) return;
    } catch {
      // Server is still starting.
    }
    await delay(250);
  }
  throw new Error(`The ${options.mode} server did not start at ${origin}`);
}

function git(command) {
  try {
    return execFileSync("git", command, { cwd: ROOT, encoding: "utf8" }).trim();
  } catch {
    return null;
  }
}

function bytes(value) {
  if (value === null || value === undefined) return "unavailable";
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / (1024 * 1024)).toFixed(2)} MB`;
}

function ms(value) {
  return value === null || value === undefined ? "unavailable" : `${Math.round(value)} ms`;
}

function num(value, digits = 1) {
  return value === null || value === undefined ? "unavailable" : Number(value).toFixed(digits);
}

async function collectResourceTiming(page) {
  return page.evaluate(() => {
    const navigationEntry = performance.getEntriesByType("navigation")[0] ?? null;
    const resources = performance.getEntriesByType("resource").map((entry) => ({
      name: entry.name,
      initiatorType: entry.initiatorType,
      transferSize: entry.transferSize,
      encodedBodySize: entry.encodedBodySize,
      decodedBodySize: entry.decodedBodySize,
      duration: entry.duration,
    }));
    return {
      navigation: navigationEntry
        ? {
            domContentLoadedMs: navigationEntry.domContentLoadedEventEnd,
            loadMs: navigationEntry.loadEventEnd,
            responseStartMs: navigationEntry.responseStart,
            domInteractiveMs: navigationEntry.domInteractive,
            transferSize: navigationEntry.transferSize,
            decodedBodySize: navigationEntry.decodedBodySize,
            type: navigationEntry.type,
          }
        : null,
      resources,
    };
  });
}

async function sampleRoute(page, seconds) {
  return page.evaluate(
    (durationMs) =>
      new Promise((resolve) => {
        const game = document.querySelector("#game");
        const samples = [];
        let started;
        let nextSampleMs = 0;
        function tick(now) {
          started ??= now;
          const elapsedMs = now - started;
          if (elapsedMs >= nextSampleMs || elapsedMs >= durationMs) {
            const [x, z] = game.dataset.position.split(",").map(Number);
            samples.push({ x, z, frame: Number(game.dataset.frame), elapsedMs });
            nextSampleMs = (Math.floor(elapsedMs / 1000) + 1) * 1000;
          }
          if (elapsedMs >= durationMs) resolve(samples);
          else requestAnimationFrame(tick);
        }
        requestAnimationFrame(tick);
      }),
    seconds * 1000,
  );
}

async function cpuMetrics(cdp) {
  const { metrics } = await cdp.send("Performance.getMetrics");
  return new Map(metrics.map(({ name, value }) => [name, value]));
}

function durationDelta(start, end, name) {
  return start.has(name) && end.has(name) ? (end.get(name) - start.get(name)) * 1000 : null;
}

function evaluateBudgets(report) {
  const scaffold = BUDGETS.scaffold;
  const checks = [
    {
      id: "cold-start",
      measured: report.coldStart.pageReadyMs,
      budget: scaffold.coldStartMs,
      unit: "ms",
      pass: report.coldStart.pageReadyMs <= scaffold.coldStartMs,
    },
    {
      id: "initial-transfer",
      measured: report.transfer.bytes,
      budget: scaffold.initialTransferBytes,
      unit: "bytes",
      pass: report.transfer.bytes <= scaffold.initialTransferBytes,
    },
    {
      id: "fps-floor",
      measured: report.render.fps.average,
      budget: scaffold.minFps,
      unit: "fps",
      pass: report.render.fps.average >= scaffold.minFps,
    },
    {
      id: "draw-calls",
      measured: report.render.drawCallsPerFrame,
      budget: scaffold.maxDrawCallsPerFrame,
      unit: "calls/frame",
      pass: report.render.drawCallsPerFrame <= scaffold.maxDrawCallsPerFrame,
    },
    {
      id: "triangles",
      measured: report.render.trianglesPerFrame,
      budget: scaffold.maxTrianglesPerFrame,
      unit: "triangles/frame",
      pass: report.render.trianglesPerFrame <= scaffold.maxTrianglesPerFrame,
    },
  ];
  if (report.render.jsHeapMB !== null) {
    checks.push({
      id: "js-heap",
      measured: report.render.jsHeapMB,
      budget: scaffold.maxJsHeapMB,
      unit: "MB",
      pass: report.render.jsHeapMB <= scaffold.maxJsHeapMB,
    });
  }
  return checks;
}

function markdown(report) {
  const lines = [];
  lines.push("# LISBOA W15 budget report", "");
  lines.push(`- Generated: ${report.generatedAt}`);
  if (report.label) lines.push(`- Label: ${report.label}`);
  lines.push(`- Commit: \`${report.git.commit ?? "unknown"}\` (${report.git.branch ?? "unknown"})`);
  lines.push(`- Mode: ${report.environment.serverMode} · ${report.environment.viewport}`);
  lines.push(`- Browser: ${report.environment.browser}`);
  lines.push(`- World: **${report.world.kind}** (real geodata: ${report.world.realGeodata})`);
  lines.push("");
  lines.push("## Headline", "");
  lines.push("| Metric | Value |");
  lines.push("| --- | --- |");
  lines.push(`| Cold start to \`data-state=ready\` | ${ms(report.coldStart.pageReadyMs)} |`);
  lines.push(`| Initial transfer | ${bytes(report.transfer.bytes)} |`);
  lines.push(`| FPS (average, sampled) | ${num(report.render.fps.average)} |`);
  lines.push(`| Draw calls per frame | ${num(report.render.drawCallsPerFrame, 0)} |`);
  lines.push(`| Triangles per frame | ${num(report.render.trianglesPerFrame, 0)} |`);
  lines.push(
    `| JS heap | ${report.render.jsHeapMB === null ? "unavailable" : `${num(report.render.jsHeapMB, 0)} MB`} |`,
  );
  lines.push(
    `| Map unpack (first open) | ${report.map?.unpackMs === null || report.map?.unpackMs === undefined ? "unavailable" : ms(report.map.unpackMs)} |`,
  );
  lines.push("");
  lines.push("## Hardware and comparison validity", "");
  lines.push(`- GPU renderer: \`${report.hardware.gpuRenderer ?? "unavailable"}\``);
  lines.push(
    `- Host: ${report.hardware.cpuCount ?? "unknown"} vCPU · ${report.hardware.totalMemGB ?? "unknown"} GB RAM · ${report.hardware.platform ?? "unknown"}`,
  );
  lines.push(`- Software rasterizer: **${report.hardware.softwareRendering}**`);
  lines.push(
    `- Comparable to a 2020 laptop GPU benchmark: **${report.hardware.comparableTo2020LaptopGpu}**`,
  );
  lines.push(`- ${report.hardware.note}`);
  lines.push(
    `- M5 reference target (${BUDGETS.target.viewport}, ${BUDGETS.target.fps} fps): **NOT MEASURED**.`,
  );
  lines.push("");
  lines.push("## Cold start and transfer", "");
  lines.push("| Measurement | Value |");
  lines.push("| --- | --- |");
  lines.push(`| Page-reported ready | ${ms(report.coldStart.pageReadyMs)} |`);
  lines.push(`| Wall clock (navigation + Playwright) | ${ms(report.coldStart.wallClockMs)} |`);
  lines.push(`| DOMContentLoaded | ${ms(report.coldStart.domContentLoadedMs)} |`);
  lines.push(`| Load event | ${ms(report.coldStart.loadMs)} |`);
  lines.push(`| Transfer (Resource Timing) | ${bytes(report.transfer.bytes)} |`);
  lines.push(`| Transfer (CDP cross-check) | ${bytes(report.transfer.cdpEncodedBytes)} |`);
  lines.push(`| Decoded body size | ${bytes(report.transfer.decodedBytes)} |`);
  lines.push("");
  lines.push("### Largest initial resources", "");
  lines.push("| Resource | Transfer | Decoded |");
  lines.push("| --- | --- | --- |");
  for (const resource of report.transfer.largest.slice(0, 10)) {
    lines.push(
      `| \`${resource.name.replace(origin, "")}\` | ${bytes(resource.transferSize)} | ${bytes(resource.decodedBodySize)} |`,
    );
  }
  lines.push("");
  lines.push("## Route segment", "");
  lines.push(
    `- Route: ${report.route.name} (requested ${report.route.requestedSeconds} s, measured ${report.route.seconds} s)`,
  );
  lines.push(
    report.route.pathM === null
      ? "- Fixed camera; vehicle path length is not applicable."
      : `- Vehicle path: ${num(report.route.pathM)} m (${num(report.route.metresPerSecond)} m/s); compare driving FPS only across similar paths.`,
  );
  lines.push(`- Frames: ${report.route.frames}`);
  lines.push(`- FPS: average ${num(report.route.fps.average)}, min ${num(report.route.fps.min)}`);
  lines.push(`- Main-thread script time (CDP): ${ms(report.render.cpu.scriptMs)}`);
  lines.push(`- Main-thread task time (CDP): ${ms(report.render.cpu.taskMs)}`);
  lines.push(
    `- Long tasks: ${report.render.longTasks.count} / ${ms(report.render.longTasks.totalMs)}`,
  );
  lines.push("");
  lines.push("## Map unpack", "");
  if (report.map?.skipped) {
    lines.push(`- Skipped: ${report.map.reason ?? "not applicable to this world"}.`);
  } else if (report.map?.error) {
    lines.push(`- Map did not become ready: ${report.map.error}`);
  } else if (report.map?.alreadyReady) {
    lines.push("- Map was already ready at boot; no lazy road-graph unpack to time.");
  } else {
    lines.push(`- First map open to \`#game[data-map=ready]\`: ${ms(report.map?.unpackMs)}`);
    lines.push(`- Road graph nodes: ${report.map?.roadCount ?? "unavailable"}`);
  }
  if (report.map?.resources?.length) {
    lines.push("");
    lines.push("| Map resource | Transfer | Decoded | Duration |");
    lines.push("| --- | --- | --- | --- |");
    for (const resource of report.map.resources) {
      lines.push(
        `| \`${resource.name.replace(origin, "")}\` | ${bytes(resource.transferSize)} | ${bytes(resource.decodedBodySize)} | ${ms(resource.duration)} |`,
      );
    }
  }
  lines.push("");
  lines.push("## Scaffold budgets", "");
  lines.push("| Check | Measured | Budget | Status |");
  lines.push("| --- | --- | --- | --- |");
  for (const check of report.budgets.scaffold) {
    lines.push(
      `| ${check.id} | ${check.unit === "bytes" ? bytes(check.measured) : `${num(check.measured)} ${check.unit}`} | ${check.unit === "bytes" ? bytes(check.budget) : `${check.budget} ${check.unit}`} | ${check.pass ? "PASS" : "FAIL"} |`,
    );
  }
  lines.push("");
  lines.push(`Scaffold budget status: **${report.budgets.status.toUpperCase()}**`);
  if (report.budgets.status === "informational") {
    lines.push("");
    lines.push(
      "The scaffold floors are Phase 0 fixture liveness floors; a real-world run reports them for reference only and does not pass or fail on them.",
    );
  }
  lines.push("");
  lines.push("## Hotspots", "");
  if (report.hotspots.length === 0) lines.push("- None detected by the automated rules.");
  for (const hotspot of report.hotspots) lines.push(`- **${hotspot.area}**: ${hotspot.detail}`);
  lines.push("");
  lines.push("## Unavailable measurements", "");
  for (const item of report.unavailable) lines.push(`- ${item.measurement}: ${item.reason}`);
  lines.push("");
  lines.push("## Notes", "");
  for (const note of report.notes) lines.push(`- ${note}`);
  lines.push("");
  return lines.join("\n");
}

async function main() {
  if (options.mode === "preview" && !options.skipBuild) await build();

  const server = startServer();
  let browser;
  let failure = null;
  try {
    await waitForServer(server);
    browser = await chromium.launch({
      headless: !options.headed,
      args: ["--enable-unsafe-swiftshader"],
    });
    const context = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(`console: ${message.text()}`);
    });
    const cdp = await context.newCDPSession(page);
    await cdp.send("Network.enable");
    await cdp.send("Performance.enable");
    let cdpEncodedBytes = 0;
    cdp.on("Network.loadingFinished", (event) => {
      cdpEncodedBytes += event.encodedDataLength;
    });

    const navigationStarted = Date.now();
    const worldQuery =
      options.world === "fixture"
        ? "?world=fixture"
        : `?world=${options.world}${options.spot ? `&spot=${options.spot}` : ""}`;
    await page.goto(`${origin}/${worldQuery}`, { waitUntil: "load", timeout: 120_000 });
    const pageReadyMs = await page
      .waitForFunction(
        () => {
          const game = document.querySelector("#game");
          if (game?.dataset.state !== "ready") return false;
          return performance.now();
        },
        undefined,
        { timeout: 60_000, polling: 16 },
      )
      .then((handle) => handle.jsonValue());
    const wallClockMs = Date.now() - navigationStarted;

    const initialCdpBytes = cdpEncodedBytes;
    const timing = await collectResourceTiming(page);
    const resources = timing.resources;
    const transferBytes =
      (timing.navigation?.transferSize ?? 0) +
      resources.reduce((total, resource) => total + (resource.transferSize ?? 0), 0);
    const decodedBytes =
      (timing.navigation?.decodedBodySize ?? 0) +
      resources.reduce((total, resource) => total + (resource.decodedBodySize ?? 0), 0);
    const largest = [...resources].sort((a, b) => b.transferSize - a.transferSize);

    const gotIt = page.getByRole("button", { name: "Got it" });
    if (await gotIt.isVisible().catch(() => false)) await gotIt.click().catch(() => {});
    const fixedView = options.world === "lisbon" && !options.drive;
    const routeName = fixedView
      ? "praca-fixed-v1"
      : options.world === "fixture"
        ? "scaffold-circle"
        : `${options.world}-drive`;
    if (options.world === "lisbon") {
      if ((await page.locator("#game").getAttribute("data-world")) !== "real")
        throw new Error("The Lisbon benchmark requires real geodata; run npm run build:lisbon");
      if (fixedView) {
        const placed = await page.evaluate(async () => {
          const { teleport, view, height } = window.__lisboaQA;
          const spot = await teleport(-20, -80, 3.438, true);
          const y = height(-25, -88);
          if (!Number.isFinite(y)) throw new Error("Reference camera terrain is not loaded");
          await view([-25, y + 4, -88], [-15, y + 2, -35]);
          return spot;
        });
        if (Math.abs(placed.x + 20) > 2 || Math.abs(placed.z + 80) > 2) {
          throw new Error(`Reference spot snapped to ${placed.x},${placed.z}`);
        }
      }
    }
    await page.addScriptTag({ path: OVERLAY });
    await page.evaluate(() => window.LisboaPerf.start({ panel: false }));
    await delay(2000);
    const baseline = await page.evaluate(() => window.LisboaPerf.snapshot());

    if (!fixedView) {
      await page.keyboard.press("KeyE");
      await page.waitForFunction(
        () => document.querySelector("#game")?.dataset.mode === "vehicle",
        undefined,
        { timeout: 10_000 },
      );
      await page.keyboard.down("KeyW");
      if (options.world === "fixture") await page.keyboard.down("KeyD");
    }
    await page.evaluate(() => window.LisboaPerf.reset());
    const cpuStart = await cpuMetrics(cdp);
    let routeSamples;
    try {
      routeSamples = await sampleRoute(page, options.seconds);
    } finally {
      if (!fixedView) {
        if (options.world === "fixture") await page.keyboard.up("KeyD");
        await page.keyboard.up("KeyW");
      }
    }
    const cpuEnd = await cpuMetrics(cdp);
    const finalPerf = await page.evaluate(() => window.LisboaPerf.stop());
    const routeElapsedMs = routeSamples.at(-1).elapsedMs;
    const routeFrames = routeSamples.at(-1).frame - routeSamples[0].frame;
    const routeFps = [];
    let pathM = 0;
    for (let index = 1; index < routeSamples.length; index++) {
      const sample = routeSamples[index];
      const previous = routeSamples[index - 1];
      const elapsed = sample.elapsedMs - previous.elapsedMs;
      if (elapsed >= 500) routeFps.push(((sample.frame - previous.frame) * 1000) / elapsed);
      pathM += Math.hypot(sample.x - previous.x, sample.z - previous.z);
    }
    const routeAverageFps = routeElapsedMs > 0 ? (routeFrames * 1000) / routeElapsedMs : 0;
    const routeMinFps = routeFps.length ? Math.min(...routeFps) : 0;

    // The real city loads and unpacks the road graph lazily when the map is
    // first opened. Measure that wall time separately from the route segment.
    const map = {
      ready: false,
      alreadyReady: false,
      skipped: false,
      reason: null,
      unpackMs: null,
      roadCount: null,
      route: null,
      resources: [],
      error: null,
    };
    try {
      if (options.world !== "lisbon") {
        map.skipped = true;
        map.reason = `the ${options.world} world has no lazy road-graph map`;
      } else {
        const alreadyReady = await page.evaluate(
          () => document.querySelector("#game")?.dataset.map === "ready",
        );
        if (alreadyReady) {
          map.ready = true;
          map.alreadyReady = true;
          map.unpackMs = 0;
        } else {
          const mapStarted = Date.now();
          await page.keyboard.press("KeyM");
          await page.waitForFunction(
            () => document.querySelector("#game")?.dataset.map === "ready",
            undefined,
            { timeout: 90_000, polling: 50 },
          );
          map.unpackMs = Date.now() - mapStarted;
          map.ready = true;
        }
        const mapInfo = await page.evaluate(() => {
          const qaMap = window.__lisboaQA?.map;
          const resources = performance
            .getEntriesByType("resource")
            .filter((entry) => /road-graph|road-metadata|map-water/.test(entry.name))
            .map((entry) => ({
              name: entry.name,
              transferSize: entry.transferSize,
              decodedBodySize: entry.decodedBodySize,
              duration: entry.duration,
            }));
          return {
            roadCount: typeof qaMap?.roadCount === "number" ? qaMap.roadCount : null,
            route: qaMap?.route ?? null,
            resources,
          };
        });
        map.roadCount = mapInfo.roadCount;
        map.route = mapInfo.route;
        map.resources = mapInfo.resources;
        if (!alreadyReady) await page.keyboard.press("KeyM").catch(() => {});
      }
    } catch (error) {
      map.error = error.message;
      await page.keyboard.press("KeyM").catch(() => {});
    }

    const perf = finalPerf;
    const worldText = await page.evaluate(() => {
      const label = document.querySelector("#game .location");
      return label ? label.textContent : null;
    });
    const hardware = {
      gpuRenderer: perf.renderer,
      gpuVendor: perf.vendor,
      softwareRendering: perf.softwareRendering,
      comparableTo2020LaptopGpu: false,
      note: perf.softwareRendering
        ? "Headless Chromium renders through SwiftShader (CPU software rasterizer). FPS, frame time and draw-cost figures are not a GPU benchmark and cannot be compared with the M5 2020 laptop GPU target."
        : "Headless Chromium is using a hardware-backed context, but this environment is not the specified 2020 laptop GPU; treat the numbers as indicative only.",
      cpuCount: availableParallelism(),
      totalMemGB: Math.round((totalmem() / 1024 ** 3) * 10) / 10,
      platform: `${platform()} ${release()}`,
      node: process.version,
    };
    const report = {
      tool: "lisboa-w15-perf-budget",
      version: 2,
      label: options.label,
      generatedAt: new Date().toISOString(),
      git: {
        commit: git(["rev-parse", "HEAD"]),
        branch: git(["rev-parse", "--abbrev-ref", "HEAD"]),
        dirty: Boolean(git(["status", "--porcelain", "--untracked-files=no"])),
      },
      environment: {
        serverMode: options.mode,
        url: origin,
        viewport: "1280x720",
        browser: `Playwright ${chromium.name()} (${options.headed ? "headed" : "headless"} Chromium)`,
        userAgent: await page.evaluate(() => navigator.userAgent),
      },
      world: {
        kind: perf.context,
        realGeodata: perf.context === "integrated-world",
        evidence: worldText,
      },
      hardware,
      coldStart: {
        pageReadyMs,
        wallClockMs,
        domContentLoadedMs: timing.navigation?.domContentLoadedMs ?? null,
        loadMs: timing.navigation?.loadMs ?? null,
      },
      transfer: {
        bytes: transferBytes,
        cdpEncodedBytes: initialCdpBytes,
        decodedBytes,
        resourceCount: resources.length,
        largest: largest.slice(0, 20),
      },
      render: {
        fps: {
          average: baseline.fps,
          sampled: routeFps,
          routeAverage: routeAverageFps,
          min: routeMinFps,
        },
        frameTimeMs: perf.frameTimeMs,
        drawCallsPerFrame: perf.drawCallsPerFrame,
        trianglesPerFrame: perf.trianglesPerFrame,
        pointsPerFrame: perf.pointsPerFrame,
        linesPerFrame: perf.linesPerFrame,
        jsHeapMB: perf.jsHeapMB,
        jsHeapLimitMB: perf.jsHeapLimitMB,
        longTasks: perf.longTasks,
        cpu: {
          scriptMs: durationDelta(cpuStart, cpuEnd, "ScriptDuration"),
          taskMs: durationDelta(cpuStart, cpuEnd, "TaskDuration"),
        },
      },
      route: {
        name: routeName,
        spot:
          options.world === "lisbon"
            ? fixedView
              ? "praca"
              : (options.spot ?? "augusta")
            : (options.spot ?? null),
        requestedSeconds: options.seconds,
        seconds: Number((routeElapsedMs / 1000).toFixed(3)),
        frames: routeFrames,
        pathM: fixedView ? null : pathM,
        metresPerSecond: fixedView ? null : (pathM * 1000) / routeElapsedMs,
        fps: { average: routeAverageFps, min: routeMinFps, samples: routeFps },
        note: fixedView
          ? "Fixed elevated camera over Praça do Comércio, with the player seated in the parked hatchback and no driving input. Live traffic and pedestrians; the camera, player and vehicle path do not change with collisions, and the visible draw set stays constant."
          : options.world === "fixture"
            ? "Phase 0 synthetic fixture: W + D circle on a 250 m tile."
            : "Drive straight from the spawn; traffic and collisions can change the distance and scene.",
      },
      map,
      budgets: { scaffold: [], target: BUDGETS.target, status: "fail" },
      hotspots: [],
      unavailable: [
        {
          measurement: "GPU frame time",
          reason: "No timer query path in the scaffold; WebGL command counts only.",
        },
        { measurement: "VRAM / GPU memory", reason: "Not exposed by WebGL in headless Chromium." },
        {
          measurement: "Physical GPU model and 2020 laptop GPU benchmark",
          reason: "Headless Chromium uses SwiftShader; M5 requires a hardware run at 1080p.",
        },
        ...(options.world === "fixture"
          ? [
              {
                measurement: "Real geodata world",
                reason:
                  "This run measures the Phase 0 synthetic fixture; pass --world lisbon once public/lisbon is built.",
              },
            ]
          : []),
        {
          measurement: "M1 route Alfragide -> A5 -> Monsanto -> Baixa",
          reason:
            options.world === "fixture"
              ? "Requires the integrated world; this report uses a scaffold drive loop."
              : "The benchmark is local to its starting area; see the mission playthrough report.",
        },
      ],
      notes: [
        "Transfer bytes are from Resource Timing in a fresh browser context; HTTP compression and Vite dev-vs-preview module graphs change the figure, so compare like-for-like runs only.",
        "Draw calls and triangles are WebGL command counts wrapped by tools/perf/overlay.js, not renderer.info and not GPU work.",
        "JS heap is Chromium's coarse performance.memory value; it is not total process memory.",
        "Cold start is page-reported performance.now() at #game[data-state=ready]; wall clock adds Playwright navigation overhead.",
        "Map unpack is wall time from the first M key press to #game[data-map=ready]; it includes the lazy road-graph fetch, worker parse and main-thread unpack, and is measured after the route segment so it does not affect fps.",
      ],
      errors,
    };

    report.budgets.scaffold = evaluateBudgets(report);
    report.budgets.status =
      options.world === "fixture"
        ? report.budgets.scaffold.every((check) => check.pass)
          ? "pass"
          : "fail"
        : "informational";

    if (perf.softwareRendering) {
      report.hotspots.push({
        area: "rasterizer",
        detail:
          "SwiftShader software rendering dominates frame time; treat FPS as a liveness signal, not a GPU result.",
      });
    }
    if (report.render.drawCallsPerFrame > BUDGETS.target.drawCallsPerFrame) {
      report.hotspots.push({
        area: "draw calls",
        detail: `${Math.round(report.render.drawCallsPerFrame)} per frame exceeds the M5 target of ${BUDGETS.target.drawCallsPerFrame}; batching or instancing is needed once real chunks land.`,
      });
    }
    if (report.render.trianglesPerFrame > BUDGETS.target.trianglesPerFrame) {
      report.hotspots.push({
        area: "triangles",
        detail: `${Math.round(report.render.trianglesPerFrame)} per frame exceeds the M5 target of ${BUDGETS.target.trianglesPerFrame}.`,
      });
    }
    if (report.render.longTasks.count > 0) {
      report.hotspots.push({
        area: "main thread",
        detail: `${report.render.longTasks.count} long task(s), ${Math.round(report.render.longTasks.totalMs)} ms total during the run.`,
      });
    }
    if (routeMinFps > 0 && routeMinFps < BUDGETS.scaffold.minFps) {
      report.hotspots.push({
        area: "route",
        detail: `Minimum sampled FPS ${routeMinFps} fell below the scaffold floor of ${BUDGETS.scaffold.minFps}.`,
      });
    }

    const outDir = join(ROOT, options.out);
    mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, "budget.json"), `${JSON.stringify(report, null, 2)}\n`);
    writeFileSync(join(outDir, "budget.md"), markdown(report));

    console.log("");
    console.log(
      `World: ${report.world.kind} · software rendering: ${report.hardware.softwareRendering}`,
    );
    console.log(
      `Cold start: ${ms(pageReadyMs)} · transfer: ${bytes(transferBytes)} · fps: ${num(baseline.fps)} · route fps: ${num(routeAverageFps)} · draws: ${num(perf.drawCallsPerFrame, 0)} · tris: ${num(perf.trianglesPerFrame, 0)} · heap: ${perf.jsHeapMB === null ? "unavailable" : `${num(perf.jsHeapMB, 0)} MB`} · map unpack: ${map.unpackMs === null ? "unavailable" : ms(map.unpackMs)}`,
    );
    console.log(`Budget status: ${report.budgets.status.toUpperCase()}`);
    console.log(`Report: ${join(outDir, "budget.md")}`);
    if (errors.length) throw new Error(errors.join("\n"));
    if (options.strict && report.budgets.status === "fail") {
      process.exitCode = 1;
    }
  } catch (error) {
    failure = error;
    throw error;
  } finally {
    await browser?.close().catch(() => {});
    await stopServer(server);
    if (failure) console.error(`Budget run failed: ${failure.message}`);
  }
}

await main();
