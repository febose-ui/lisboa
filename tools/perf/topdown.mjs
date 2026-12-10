#!/usr/bin/env node
/**
 * LISBOA W15 top-down OSM comparison harness.
 *
 * Captures the game's top-down view over a game-space box, stitches the
 * matching OpenStreetMap raster tiles, and reports exploratory agreement
 * metrics (edge IoU and luma correlation). The game capture is gated on the
 * integration hook below; until W13/W02 expose it the harness records a
 * blocked report and still produces the OSM reference image.
 *
 *   node tools/perf/topdown.mjs
 *   node tools/perf/topdown.mjs --bounds -300,-500,300,100 --zoom 17 --size 1024
 *
 * Requested hook (lead-owned entry point):
 *   window.__lisboaQA = {
 *     version: 1,
 *     world: "real",
 *     captureTopDown(bounds, { size }) => Promise<"data:image/png;base64,...">
 *   }
 * The capture must be north-up, axis-aligned to `bounds`, HUD-free and exactly
 * `size` x `size` pixels.
 *
 * OSM tiles are data (c) OpenStreetMap contributors, ODbL 1.0. They are cached
 * under .cache/osm-tiles and never committed.
 */
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { ORIGIN_UTM } from "../../src/contracts/coordinates.ts";
import { gameBoundsToGeoBounds, tileRange } from "./geo.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const VITE_BIN = join(ROOT, "node_modules/vite/bin/vite.js");
const TILE_CACHE = join(ROOT, ".cache/osm-tiles");
const OSM_TILE_URL = "https://tile.openstreetmap.org";
const OSM_ATTRIBUTION = "© OpenStreetMap contributors, ODbL 1.0";
const PROVISIONAL_EDGE_IOU = 0.3;

function parseArgs(argv) {
  const options = {
    bounds: { minX: -600, minZ: -800, maxX: 600, maxZ: 200 },
    zoom: 16,
    size: 1024,
    port: 4183,
    out: "test-results/perf/topdown",
    mode: "dev",
    requireCapture: false,
    selfTest: false,
  };
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === "--bounds") {
      const parts = (argv[++index] ?? "").split(",").map(Number);
      if (parts.length !== 4 || parts.some((value) => !Number.isFinite(value))) {
        throw new Error("--bounds must be minX,minZ,maxX,maxZ");
      }
      options.bounds = { minX: parts[0], minZ: parts[1], maxX: parts[2], maxZ: parts[3] };
    } else if (arg === "--zoom") options.zoom = Number(argv[++index]);
    else if (arg === "--size") options.size = Number(argv[++index]);
    else if (arg === "--port") options.port = Number(argv[++index]);
    else if (arg === "--out") options.out = argv[++index] ?? options.out;
    else if (arg === "--mode") options.mode = argv[++index] ?? options.mode;
    else if (arg === "--require-capture") options.requireCapture = true;
    else if (arg === "--self-test") options.selfTest = true;
    else if (arg === "--help" || arg === "-h") {
      console.log(
        "Usage: node tools/perf/topdown.mjs [--bounds minX,minZ,maxX,maxZ]\n" +
          "       [--zoom 16] [--size 1024] [--port 4183] [--out test-results/perf/topdown]\n" +
          "       [--mode dev|preview] [--require-capture] [--self-test]",
      );
      process.exit(0);
    } else throw new Error(`Unknown argument: ${arg}`);
  }
  if (options.bounds.minX >= options.bounds.maxX || options.bounds.minZ >= options.bounds.maxZ) {
    throw new Error("--bounds must have minX < maxX and minZ < maxZ");
  }
  if (!Number.isInteger(options.zoom) || options.zoom < 12 || options.zoom > 19) {
    throw new Error("--zoom must be an integer between 12 and 19");
  }
  if (!Number.isInteger(options.size) || options.size < 256 || options.size > 2048) {
    throw new Error("--size must be an integer between 256 and 2048");
  }
  return options;
}

const options = parseArgs(process.argv.slice(2));
const origin = `http://127.0.0.1:${options.port}`;

function startServer() {
  if (!existsSync(VITE_BIN)) throw new Error("Vite is not installed; run npm ci");
  const args =
    options.mode === "preview"
      ? [VITE_BIN, "preview", "--host", "127.0.0.1", "--port", String(options.port), "--strictPort"]
      : [VITE_BIN, "--host", "127.0.0.1", "--port", String(options.port), "--strictPort"];
  return spawn(process.execPath, args, {
    cwd: ROOT,
    detached: process.platform !== "win32",
    stdio: ["ignore", "inherit", "inherit"],
  });
}

async function stopServer(server) {
  if (!server || server.exitCode !== null || server.pid === undefined) return;
  process.kill(process.platform === "win32" ? server.pid : -server.pid, "SIGTERM");
  await Promise.race([once(server, "exit"), delay(5000)]);
}

async function waitForServer(server) {
  for (let attempt = 0; attempt < 120 && server.exitCode === null; attempt++) {
    try {
      if ((await fetch(origin, { redirect: "manual" })).ok) return;
    } catch {
      // still starting
    }
    await delay(250);
  }
  throw new Error(`The ${options.mode} server did not start at ${origin}`);
}

async function fetchTile(tile, zoom) {
  const path = join(TILE_CACHE, String(zoom), String(tile.x), `${tile.y}.png`);
  if (existsSync(path)) return readFileSync(path);
  const url = `${OSM_TILE_URL}/${zoom}/${tile.x}/${tile.y}.png`;
  const response = await fetch(url, {
    headers: { "User-Agent": "LISBOA-QA/0.1 (local Playwright map comparison harness)" },
  });
  if (!response.ok)
    throw new Error(`OSM tile ${tile.x},${tile.y} returned HTTP ${response.status}`);
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length < 8 || buffer[0] !== 0x89 || buffer[1] !== 0x50) {
    throw new Error(`OSM tile ${tile.x},${tile.y} was not a PNG (${buffer.length} bytes)`);
  }
  mkdirSync(join(TILE_CACHE, String(zoom), String(tile.x)), { recursive: true });
  writeFileSync(path, buffer);
  await delay(250);
  return buffer;
}

async function collectTiles(geoBounds, zoom) {
  const range = tileRange(geoBounds, zoom);
  const tiles = [];
  for (let y = range.minY; y <= range.maxY; y++) {
    for (let x = range.minX; x <= range.maxX; x++) {
      const bytes = await fetchTile({ x, y }, zoom);
      tiles.push({ x, y, dataUrl: `data:image/png;base64,${bytes.toString("base64")}` });
    }
  }
  return { range, tiles };
}

async function stitchTiles(page, geoBounds, zoom, tiles, size) {
  return page.evaluate(
    async ({ geoBounds, zoom, tiles, size }) => {
      const scale = 2 ** zoom;
      const lonToX = (longitude) => ((longitude + 180) / 360) * scale;
      const latToY = (latitude) => {
        const radians = (Math.max(-85.05112878, Math.min(85.05112878, latitude)) * Math.PI) / 180;
        return ((1 - Math.log(Math.tan(radians) + 1 / Math.cos(radians)) / Math.PI) / 2) * scale;
      };
      const x0 = lonToX(geoBounds.west) * 256;
      const x1 = lonToX(geoBounds.east) * 256;
      const y0 = latToY(geoBounds.north) * 256;
      const y1 = latToY(geoBounds.south) * 256;
      const width = Math.max(1, Math.round(x1 - x0));
      const height = Math.max(1, Math.round(y1 - y0));
      const sheet = document.createElement("canvas");
      sheet.width = width;
      sheet.height = height;
      const sheetContext = sheet.getContext("2d");
      if (!sheetContext) throw new Error("No 2D context for tile stitching");
      const images = await Promise.all(
        tiles.map(
          (tile) =>
            new Promise((resolve, reject) => {
              const image = new Image();
              image.onload = () => resolve({ tile, image });
              image.onerror = () => reject(new Error(`Could not decode tile ${tile.x},${tile.y}`));
              image.src = tile.dataUrl;
            }),
        ),
      );
      for (const { tile, image } of images) {
        sheetContext.drawImage(image, Math.round(tile.x * 256 - x0), Math.round(tile.y * 256 - y0));
      }
      const out = document.createElement("canvas");
      out.width = size;
      out.height = size;
      const outContext = out.getContext("2d");
      if (!outContext) throw new Error("No 2D context for output");
      outContext.imageSmoothingEnabled = true;
      outContext.drawImage(sheet, 0, 0, width, height, 0, 0, size, size);
      return {
        dataUrl: out.toDataURL("image/png"),
        width,
        height,
        sheetWidth: width,
        sheetHeight: height,
      };
    },
    { geoBounds, zoom, tiles, size },
  );
}

async function compareImages(page, firstDataUrl, secondDataUrl, size) {
  await page.addScriptTag({ path: join(ROOT, "tools/perf/compare.mjs"), type: "module" });
  await page.waitForFunction(() => Boolean(window.LisboaCompare), undefined, { timeout: 15_000 });
  return page.evaluate(
    async ({ firstDataUrl, secondDataUrl, size }) => {
      const first = await new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error("First image failed to decode"));
        image.src = firstDataUrl;
      });
      const second = await new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error("Second image failed to decode"));
        image.src = secondDataUrl;
      });
      const draw = (image) => {
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("No 2D context for comparison");
        context.drawImage(image, 0, 0, size, size);
        return context.getImageData(0, 0, size, size);
      };
      const firstPixels = draw(first);
      const secondPixels = draw(second);
      const metrics = window.LisboaCompare.compare(firstPixels, secondPixels);
      const diff = window.LisboaCompare.diffImage(firstPixels, secondPixels);
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("No 2D context for diff");
      context.putImageData(new ImageData(diff.data, size, size), 0, 0);
      return { metrics, diffDataUrl: canvas.toDataURL("image/png") };
    },
    { firstDataUrl, secondDataUrl, size },
  );
}

function writeDataUrl(path, dataUrl) {
  const base64 = dataUrl.split(",", 2)[1] ?? "";
  writeFileSync(path, Buffer.from(base64, "base64"));
}

function reportMarkdown(report) {
  const lines = [];
  lines.push("# LISBOA top-down OSM comparison", "");
  lines.push(`- Generated: ${report.generatedAt}`);
  lines.push(`- Status: **${report.status}**`);
  lines.push(
    `- Game bounds: X ${report.gameBounds.minX}..${report.gameBounds.maxX}, Z ${report.gameBounds.minZ}..${report.gameBounds.maxZ}`,
  );
  lines.push(
    `- Geographic bounds: S ${report.geoBounds.south.toFixed(6)}, W ${report.geoBounds.west.toFixed(6)}, N ${report.geoBounds.north.toFixed(6)}, E ${report.geoBounds.east.toFixed(6)}`,
  );
  lines.push(
    `- Zoom ${report.osm.zoom} · ${report.osm.tileCount} tile(s) · ${report.size}×${report.size} px`,
  );
  lines.push(`- OSM: ${report.osm.attribution}`);
  lines.push("");
  if (report.reason) {
    lines.push("## Why this run did not compare", "");
    lines.push(report.reason, "");
  }
  if (report.metrics) {
    lines.push("## Exploratory metrics", "");
    lines.push("| Metric | Value |");
    lines.push("| --- | --- |");
    lines.push(`| Edge IoU | ${report.metrics.edgeIou.toFixed(3)} |`);
    lines.push(`| Luma correlation | ${report.metrics.lumaCorrelation.toFixed(3)} |`);
    lines.push(
      `| Mean absolute luma difference | ${report.metrics.lumaMeanAbsDifference.toFixed(1)} / 255 |`,
    );
    lines.push(
      `| Edge coverage (game / OSM) | ${report.metrics.edgeCoverageFirst.toFixed(3)} / ${report.metrics.edgeCoverageSecond.toFixed(3)} |`,
    );
    lines.push("");
    lines.push(
      `Provisional target: edge IoU ≥ ${PROVISIONAL_EDGE_IOU} (exploratory only; not enforced while the map is stylized and pre-integration).`,
    );
    lines.push("");
  }
  lines.push("## Artifacts", "");
  for (const artifact of report.artifacts) lines.push(`- ${artifact}`);
  lines.push("");
  lines.push("## Limitations", "");
  for (const limitation of report.limitations) lines.push(`- ${limitation}`);
  lines.push("");
  return lines.join("\n");
}

async function main() {
  const outDir = join(ROOT, options.out);
  mkdirSync(outDir, { recursive: true });
  const geoBounds = gameBoundsToGeoBounds(options.bounds, {
    easting: ORIGIN_UTM.easting,
    northing: ORIGIN_UTM.northing,
  });
  const report = {
    tool: "lisboa-w15-topdown-osm",
    version: 1,
    generatedAt: new Date().toISOString(),
    status: "blocked",
    gameBounds: options.bounds,
    geoBounds,
    size: options.size,
    osm: {
      zoom: options.zoom,
      attribution: OSM_ATTRIBUTION,
      urlTemplate: `${OSM_TILE_URL}/{z}/{x}/{y}.png`,
      tileCount: 0,
      status: "unavailable",
      error: null,
    },
    game: { status: "unavailable", error: null },
    metrics: null,
    reason: null,
    artifacts: [],
    limitations: [
      "OSM raster tiles are Web Mercator; the game frame is UTM 29N. The boxes match but per-pixel projection differences remain at this scale.",
      "OSM colours and the game's stylized map/materials differ by design, so photo-like similarity is not expected; edge IoU and luma correlation are exploratory.",
      "The harness requires a north-up, HUD-free, exact-bounds capture from window.__lisboaQA.captureTopDown.",
      "OSM tiles are cached locally and must not be committed.",
    ],
  };

  let browser;
  let server;
  try {
    report.serverMode = options.mode;
    if (options.mode === "preview" && !existsSync(join(ROOT, "dist/index.html"))) {
      throw new Error("Preview mode needs a production build; run npm run build first.");
    }
    server = startServer();
    await waitForServer(server);

    browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] });
    const context = await browser.newContext({
      viewport: { width: options.size, height: options.size },
    });
    const page = await context.newPage();

    let tiles = null;
    try {
      const collected = await collectTiles(geoBounds, options.zoom);
      tiles = collected.tiles;
      report.osm.status = "ok";
      report.osm.tileCount = tiles.length;
      report.osm.range = collected.range;
      const stitched = await stitchTiles(page, geoBounds, options.zoom, tiles, options.size);
      const osmPath = join(outDir, "osm.png");
      writeDataUrl(osmPath, stitched.dataUrl);
      report.artifacts.push(osmPath);
    } catch (error) {
      report.osm.status = "unavailable";
      report.osm.error = error.message;
    }

    await page.goto(origin, { waitUntil: "load", timeout: 60_000 });
    const ready = await page
      .waitForFunction(
        () => document.querySelector("#game")?.dataset.state === "ready",
        undefined,
        {
          timeout: 30_000,
          polling: 100,
        },
      )
      .then(() => true)
      .catch(() => false);

    if (!ready) {
      report.game.status = "unavailable";
      report.game.error = "The game did not reach #game[data-state=ready]";
      report.status = "blocked";
      report.reason =
        "The game never reported ready. Check `npm run dev` and the browser console before running the comparison.";
    } else {
      const capture = await page.evaluate(
        () => typeof window.__lisboaQA?.captureTopDown === "function",
      );
      if (!capture && options.selfTest && tiles) {
        // Synthetic capture: a filtered copy of the OSM sheet. This exercises
        // the full capture/compare/diff pipeline before the real hook lands,
        // and is labelled self-test in the report so it can never be mistaken
        // for a real map comparison.
        const stitched = await stitchTiles(page, geoBounds, options.zoom, tiles, options.size);
        const synthetic = await page.evaluate(
          async ({ dataUrl, size }) => {
            const image = await new Promise((resolve, reject) => {
              const element = new Image();
              element.onload = () => resolve(element);
              element.onerror = () =>
                reject(new Error("Synthetic capture source failed to decode"));
              element.src = dataUrl;
            });
            const canvas = document.createElement("canvas");
            canvas.width = size;
            canvas.height = size;
            const context = canvas.getContext("2d");
            if (!context) throw new Error("No 2D context for synthetic capture");
            context.filter = "grayscale(0.55) brightness(1.08) contrast(0.9)";
            context.drawImage(image, 0, 0, size, size);
            return canvas.toDataURL("image/png");
          },
          { dataUrl: stitched.dataUrl, size: options.size },
        );
        const gamePath = join(outDir, "self-test-capture.png");
        writeDataUrl(gamePath, synthetic);
        report.artifacts.push(gamePath);
        report.game.status = "self-test";
        const compared = await compareImages(page, synthetic, stitched.dataUrl, options.size);
        const diffPath = join(outDir, "self-test-diff.png");
        writeDataUrl(diffPath, compared.diffDataUrl);
        report.artifacts.push(diffPath);
        report.metrics = compared.metrics;
        report.status = "self-test";
        report.reason =
          "Self-test only: no capture hook is present, so the comparison ran against a filtered copy of the OSM sheet. Metrics exercise the pipeline; they are not a game-vs-OSM result.";
      } else if (!capture) {
        report.game.status = "hook-missing";
        report.status = "blocked";
        report.reason =
          "Pending integration: the page exposes no window.__lisboaQA.captureTopDown(bounds, { size }). " +
          "The OSM reference image was captured for later comparison. Use --self-test to exercise the comparison pipeline. " +
          "See tools/perf/README.md for the exact requested hook.";
      } else {
        const dataUrl = await page.evaluate(
          async ({ bounds, size }) => {
            const captureTopDown = window.__lisboaQA?.captureTopDown;
            if (!captureTopDown) throw new Error("captureTopDown vanished");
            return await captureTopDown(bounds, { size });
          },
          { bounds: options.bounds, size: options.size },
        );
        if (typeof dataUrl !== "string" || !dataUrl.startsWith("data:image/png;base64,")) {
          throw new Error("captureTopDown did not return a PNG data URL");
        }
        const gamePath = join(outDir, "game-topdown.png");
        writeDataUrl(gamePath, dataUrl);
        report.artifacts.push(gamePath);
        report.game.status = "captured";

        if (tiles) {
          const stitched = await stitchTiles(page, geoBounds, options.zoom, tiles, options.size);
          const compared = await compareImages(page, dataUrl, stitched.dataUrl, options.size);
          const diffPath = join(outDir, "diff.png");
          writeDataUrl(diffPath, compared.diffDataUrl);
          report.artifacts.push(diffPath);
          report.metrics = compared.metrics;
          report.status = "compared";
          report.reason = null;
        } else {
          report.status = "captured-no-osm";
          report.reason = "The game capture succeeded but OSM tiles were unavailable.";
        }
      }
    }
  } catch (error) {
    report.status = "error";
    report.reason = error.message;
    report.error = error.stack ?? error.message;
  } finally {
    await browser?.close().catch(() => {});
    await stopServer(server);
  }

  writeFileSync(join(outDir, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  writeFileSync(join(outDir, "report.md"), reportMarkdown(report));
  console.log(reportMarkdown(report));
  console.log(`Report: ${join(outDir, "report.md")}`);
  if (report.status === "error" || (options.requireCapture && report.status !== "compared")) {
    process.exitCode = 1;
  }
}

await main();
