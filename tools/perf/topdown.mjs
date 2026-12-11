#!/usr/bin/env node
/**
 * Compare a HUD-free LISBOA capture with a local north-up OSM reference in
 * the same UTM frame. The synthetic self-test runs without a map source.
 */
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { ORIGIN_UTM } from "../../src/contracts/coordinates.ts";
import { gameBoundsToGeoBounds } from "./geo.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const VITE_BIN = join(ROOT, "node_modules/vite/bin/vite.js");
const OSM_ATTRIBUTION = "© OpenStreetMap contributors, ODbL 1.0";
const PROVISIONAL_EDGE_IOU = 0.3;

function parseArgs(argv) {
  const options = {
    bounds: { minX: -600, minZ: -800, maxX: 600, maxZ: 200 },
    reference: undefined,
    streamed: false,
    lisbonRoads: false,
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
    } else if (arg === "--reference") {
      options.reference = argv[++index];
      if (!options.reference || options.reference.startsWith("--")) {
        throw new Error("--reference needs a local PNG path");
      }
    } else if (arg === "--streamed") options.streamed = true;
    else if (arg === "--lisbon-roads") options.lisbonRoads = true;
    else if (arg === "--size") options.size = Number(argv[++index]);
    else if (arg === "--port") options.port = Number(argv[++index]);
    else if (arg === "--out") options.out = argv[++index] ?? options.out;
    else if (arg === "--mode") options.mode = argv[++index] ?? options.mode;
    else if (arg === "--require-capture") options.requireCapture = true;
    else if (arg === "--self-test") options.selfTest = true;
    else if (arg === "--help" || arg === "-h") {
      console.log(
        "Usage: node tools/perf/topdown.mjs [--bounds minX,minZ,maxX,maxZ]\n" +
          "       [--reference <utm-osm.png>] [--size 1024] [--streamed|--lisbon-roads]\n" +
          "       [--mode dev|preview] [--require-capture] [--self-test] [--out <dir>]",
      );
      process.exit(0);
    } else throw new Error(`Unknown argument: ${arg}`);
  }
  if (options.bounds.minX >= options.bounds.maxX || options.bounds.minZ >= options.bounds.maxZ) {
    throw new Error("--bounds must have minX < maxX and minZ < maxZ");
  }
  if (options.mode !== "dev" && options.mode !== "preview") {
    throw new Error("--mode must be dev or preview");
  }
  if (!Number.isInteger(options.port) || options.port < 1 || options.port > 65535) {
    throw new Error("--port must be a valid TCP port");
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

async function createSelfTestImages(page, size) {
  return page.evaluate((size) => {
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("No 2D context for self-test");
    context.scale(size / 256, size / 256);
    context.fillStyle = "#b8c7a6";
    context.fillRect(0, 0, 256, 256);
    context.fillStyle = "#7aafc4";
    context.fillRect(0, 208, 256, 48);
    context.strokeStyle = "#f8f6e8";
    context.lineWidth = 6;
    context.beginPath();
    context.moveTo(20, 0);
    context.lineTo(112, 78);
    context.lineTo(242, 84);
    context.moveTo(112, 78);
    context.lineTo(78, 208);
    context.stroke();
    context.fillStyle = "#715e58";
    context.fillRect(116, 100, 26, 34);
    context.fillRect(158, 101, 19, 22);
    const reference = canvas.toDataURL("image/png");
    context.fillStyle = "#987851";
    context.fillRect(116, 100, 26, 34);
    return { reference, capture: canvas.toDataURL("image/png") };
  }, size);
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
        if (image.naturalWidth !== size || image.naturalHeight !== size) {
          throw new Error(`Comparison images must be exactly ${size}×${size} pixels`);
        }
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
  lines.push(`- Image size: ${report.size}×${report.size} px`);
  if (report.reference.attribution) lines.push(`- Attribution: ${report.reference.attribution}`);
  if (report.game.kind) lines.push(`- Capture: ${report.game.kind}`);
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
      `| Edge coverage (game / reference) | ${report.metrics.edgeCoverageFirst.toFixed(3)} / ${report.metrics.edgeCoverageSecond.toFixed(3)} |`,
    );
    lines.push("");
    if (report.game.kind === "streamed road surface mask") {
      lines.push(
        "A previous road mask can serve as the reference for a road geometry regression check.",
      );
    } else {
      lines.push(
        `Provisional target: edge IoU ≥ ${PROVISIONAL_EDGE_IOU} (exploratory only; not enforced while the map is stylized and pre-integration).`,
      );
    }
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
    reference: {
      source: options.selfTest ? "synthetic" : (options.reference ?? null),
      attribution: options.selfTest ? null : OSM_ATTRIBUTION,
    },
    game: { status: "unavailable" },
    metrics: null,
    reason: null,
    artifacts: [],
    limitations: [
      "Use an OSM reference rendered in EPSG:32629 to the exact game bounds and image dimensions.",
      "Cartographic styling changes edge and luma scores even for aligned geometry.",
    ],
  };

  let browser;
  let server;
  try {
    if (options.selfTest || options.reference || options.lisbonRoads) {
      browser = await chromium.launch({
        args:
          options.lisbonRoads && process.platform === "darwin"
            ? ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"]
            : ["--enable-unsafe-swiftshader"],
      });
      const page = await browser.newPage({
        viewport: { width: options.size, height: options.size },
      });

      if (options.selfTest) {
        const { reference, capture } = await createSelfTestImages(page, options.size);
        const compared = await compareImages(page, capture, reference, options.size);
        const referencePath = join(outDir, "self-test-reference.png");
        const capturePath = join(outDir, "self-test-capture.png");
        const diffPath = join(outDir, "self-test-diff.png");
        writeDataUrl(referencePath, reference);
        writeDataUrl(capturePath, capture);
        writeDataUrl(diffPath, compared.diffDataUrl);
        report.artifacts.push(referencePath, capturePath, diffPath);
        report.metrics = compared.metrics;
        report.status = "self-test";
        report.game.status = "self-test";
        report.reason = "Synthetic images exercise the comparison pipeline.";
      } else {
        const reference = options.reference
          ? `data:image/png;base64,${readFileSync(resolve(ROOT, options.reference)).toString("base64")}`
          : undefined;
        report.serverMode = options.mode;
        if (options.mode === "preview" && !existsSync(join(ROOT, "dist/index.html"))) {
          throw new Error("Preview mode needs a production build; run npm run build first.");
        }
        server = startServer();
        await waitForServer(server);
        const world = options.lisbonRoads
          ? "lisbon&qa=1"
          : options.streamed
            ? "streamed"
            : "fixture";
        await page.goto(`${origin}/?world=${world}`, {
          waitUntil: "load",
          timeout: 60_000,
        });
        const ready = await page
          .waitForFunction(
            () => document.querySelector("#game")?.dataset.state === "ready",
            undefined,
            {
              timeout: 30_000,
            },
          )
          .then(() => true)
          .catch(() => false);
        const capabilities = ready
          ? await page.evaluate(
              (roads) => ({
                real:
                  document.querySelector("#game")?.dataset.world === "real" ||
                  window.__lisboaQA?.world === "real",
                capture:
                  typeof (roads
                    ? window.__lisboaQA?.captureRoadSurface
                    : window.__lisboaQA?.captureTopDown) === "function",
              }),
              options.lisbonRoads,
            )
          : { real: false, capture: false };

        if (!ready) {
          report.reason = "The game did not reach #game[data-state=ready].";
        } else if (!capabilities.real || !capabilities.capture) {
          report.game.status = "integration-pending";
          report.reason = "Comparison needs the real-world marker and the requested capture hook.";
        } else {
          const image = await page.evaluate(
            ({ bounds, size, roads }) =>
              roads
                ? window.__lisboaQA.captureRoadSurface(bounds, size)
                : window.__lisboaQA.captureTopDown(bounds, { size }),
            { bounds: options.bounds, size: options.size, roads: options.lisbonRoads },
          );
          if (typeof image !== "string" || !image.startsWith("data:image/png;base64,")) {
            throw new Error("captureTopDown did not return a PNG data URL");
          }
          const gamePath = join(outDir, "game-topdown.png");
          writeDataUrl(gamePath, image);
          report.artifacts.push(gamePath);
          report.status = "captured";
          report.game.status = "captured";
          if (options.lisbonRoads) report.game.kind = "streamed road surface mask";
          if (reference) {
            const compared = await compareImages(page, image, reference, options.size);
            const referencePath = join(outDir, "reference.png");
            const diffPath = join(outDir, "diff.png");
            writeDataUrl(referencePath, reference);
            writeDataUrl(diffPath, compared.diffDataUrl);
            report.artifacts.push(referencePath, diffPath);
            report.metrics = compared.metrics;
            report.status = "compared";
          }
        }
      }
    } else {
      report.reason = "Supply a local OSM render with --reference or run the offline --self-test.";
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
