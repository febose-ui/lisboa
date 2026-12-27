#!/usr/bin/env node
/**
 * Render a local north-up OSM reference PNG from the normalized world export
 * (OpenStreetMap geometry, ODbL) in the same game-metre frame the top-down
 * capture uses. No tile server is contacted; the output carries visible
 * attribution so `tools/perf/topdown.mjs --reference` can compare against it.
 *
 *   node tools/perf/osm-reference.mjs --out test-results/perf/osm-reference.png
 *   node tools/perf/osm-reference.mjs --style roads --out test-results/perf/osm-roads.png
 */
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const OSM_ATTRIBUTION = "© OpenStreetMap contributors, ODbL 1.0";

function parseArgs(argv) {
  const options = {
    world: ".cache/lisbon/normalized-world.json",
    bounds: undefined,
    size: 1024,
    out: "test-results/perf/osm-reference.png",
    style: "full",
    attribution: OSM_ATTRIBUTION,
  };
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === "--world") options.world = argv[++index] ?? options.world;
    else if (arg === "--bounds") {
      const parts = (argv[++index] ?? "").split(",").map(Number);
      if (parts.length !== 4 || parts.some((value) => !Number.isFinite(value))) {
        throw new Error("--bounds must be minX,minZ,maxX,maxZ");
      }
      options.bounds = { minX: parts[0], minZ: parts[1], maxX: parts[2], maxZ: parts[3] };
    } else if (arg === "--size") options.size = Number(argv[++index]);
    else if (arg === "--out") options.out = argv[++index] ?? options.out;
    else if (arg === "--style") options.style = argv[++index] ?? options.style;
    else if (arg === "--attribution") options.attribution = argv[++index] ?? options.attribution;
    else if (arg === "--help" || arg === "-h") {
      console.log(
        "Usage: node tools/perf/osm-reference.mjs [--world <normalized-world.json>]\n" +
          "       [--bounds minX,minZ,maxX,maxZ] [--size 1024] [--style full|roads]\n" +
          "       [--out <png>] [--attribution <text>]",
      );
      process.exit(0);
    } else throw new Error(`Unknown argument: ${arg}`);
  }
  if (!Number.isInteger(options.size) || options.size < 256 || options.size > 4096) {
    throw new Error("--size must be an integer between 256 and 4096");
  }
  if (options.style !== "full" && options.style !== "roads") {
    throw new Error("--style must be full or roads");
  }
  return options;
}

const options = parseArgs(process.argv.slice(2));
const worldPath = resolve(ROOT, options.world);
if (!existsSync(worldPath)) {
  throw new Error(`Normalized world not found: ${worldPath} (build public/lisbon first)`);
}
const worldText = readFileSync(worldPath, "utf8");
const worldBounds = JSON.parse(worldText).bounds;
const bounds = options.bounds ?? worldBounds;
if (!bounds) throw new Error("The world export has no bounds; pass --bounds");

const PAGE = `<!doctype html>
<html><head><meta charset="utf-8"><title>OSM reference</title></head>
<body style="margin:0;background:#fff">
<canvas id="c" width="${options.size}" height="${options.size}"></canvas>
<script>
const ROAD_STYLE = {
  motorway: { fill: "#e892a2", casing: "#dc2a67", width: 6 },
  trunk: { fill: "#f9b29c", casing: "#c84e2f", width: 5.4 },
  primary: { fill: "#fcd6a4", casing: "#a06b00", width: 4.6 },
  secondary: { fill: "#f7fabf", casing: "#707d05", width: 3.8 },
  tertiary: { fill: "#ffffff", casing: "#8f8f8f", width: 3.2 },
  residential: { fill: "#ffffff", casing: "#b0b0b0", width: 2.6 },
  unclassified: { fill: "#ffffff", casing: "#b0b0b0", width: 2.4 },
  living_street: { fill: "#ffffff", casing: "#b0b0b0", width: 2.2 },
  service: { fill: "#ffffff", casing: "#c0c0c0", width: 1.8 },
  pedestrian: { fill: "#d6d6d6", casing: "#c0c0c0", width: 1.6 },
  path: { fill: "#d6d6d6", casing: "#c0c0c0", width: 1.1 },
};
const DRAW_ORDER = ["path","pedestrian","service","living_street","residential","unclassified","tertiary","secondary","primary","trunk","motorway"];
window.__render = async (config) => {
  const world = await (await fetch("/data.json")).json();
  const { bounds, size, style, attribution } = config;
  const canvas = document.getElementById("c");
  const context = canvas.getContext("2d");
  const spanX = Math.max(1e-6, bounds.maxX - bounds.minX);
  const spanZ = Math.max(1e-6, bounds.maxZ - bounds.minZ);
  const px = (x) => ((x - bounds.minX) / spanX) * size;
  const py = (z) => ((z - bounds.minZ) / spanZ) * size;
  const scale = size / Math.max(spanX, spanZ);
  const traceRing = (ring) => {
    if (!ring || ring.length < 3) return;
    context.moveTo(px(ring[0].x), py(ring[0].z));
    for (let i = 1; i < ring.length; i++) context.lineTo(px(ring[i].x), py(ring[i].z));
    context.closePath();
  };
  const traceLine = (points) => {
    if (!points || points.length < 2) return;
    context.moveTo(px(points[0].x), py(points[0].z));
    for (let i = 1; i < points.length; i++) context.lineTo(px(points[i].x), py(points[i].z));
  };
  context.fillStyle = "#f2efe9";
  context.fillRect(0, 0, size, size);
  if (style === "full") {
    context.fillStyle = "#cdebb0";
    for (const area of world.landuse ?? []) {
      const tags = area.tags ?? {};
      const green = tags.landuse === "forest" || tags.landuse === "grass" || tags.landuse === "meadow" ||
        tags.leisure === "park" || tags.leisure === "garden" || tags.natural === "wood" ||
        tags.natural === "scrub" || tags.natural === "grass";
      if (!green) continue;
      context.beginPath();
      traceRing(area.footprint?.outer);
      for (const hole of area.footprint?.holes ?? []) traceRing(hole);
      context.fill("evenodd");
    }
    context.fillStyle = "#aad3df";
    for (const area of world.water ?? []) {
      context.beginPath();
      traceRing(area.footprint?.outer);
      for (const hole of area.footprint?.holes ?? []) traceRing(hole);
      context.fill("evenodd");
    }
    context.fillStyle = "#d9d0c9";
    context.strokeStyle = "#c9beb6";
    context.lineWidth = Math.max(0.4, 0.5 * scale);
    for (const building of world.buildings ?? []) {
      context.beginPath();
      traceRing(building.footprint?.outer);
      for (const hole of building.footprint?.holes ?? []) traceRing(hole);
      context.fill("evenodd");
      context.stroke();
    }
  }
  context.strokeStyle = "#7d7d7d";
  context.lineWidth = Math.max(0.8, 1.1 * scale);
  context.setLineDash([4 * scale, 3 * scale]);
  context.beginPath();
  for (const line of world.rail ?? []) traceLine(line.points);
  context.stroke();
  context.setLineDash([]);
  const roads = world.roads ?? [];
  for (const roadClass of DRAW_ORDER) {
    const styleFor = ROAD_STYLE[roadClass];
    if (!styleFor) continue;
    const width = Math.max(0.7, styleFor.width * scale);
    context.lineJoin = "round";
    context.lineCap = "round";
    context.strokeStyle = styleFor.casing;
    context.lineWidth = width + Math.max(0.8, 1.4 * scale);
    context.beginPath();
    for (const road of roads) if (road.class === roadClass) traceLine(road.points);
    context.stroke();
    context.strokeStyle = styleFor.fill;
    context.lineWidth = width;
    context.beginPath();
    for (const road of roads) if (road.class === roadClass) traceLine(road.points);
    context.stroke();
  }
  const fontSize = Math.max(10, Math.round(size / 64));
  context.font = "600 " + fontSize + "px system-ui, sans-serif";
  context.textAlign = "right";
  context.textBaseline = "bottom";
  context.lineWidth = 3;
  context.strokeStyle = "rgba(255,255,255,0.9)";
  context.strokeText(attribution, size - 8, size - 8);
  context.fillStyle = "#1b1b1b";
  context.fillText(attribution, size - 8, size - 8);
  return canvas.toDataURL("image/png");
};
</script></body></html>`;

const server = createServer((request, response) => {
  if (request.url === "/data.json") {
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(worldText);
  } else {
    response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    response.end(PAGE);
  }
});
await new Promise((resolveListen) => server.listen(0, "127.0.0.1", resolveListen));
const port = server.address().port;
const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] });
try {
  const page = await browser.newPage({ viewport: { width: options.size, height: options.size } });
  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: "load" });
  const dataUrl = await page.evaluate((config) => window.__render(config), {
    bounds,
    size: options.size,
    style: options.style,
    attribution: options.attribution,
  });
  const outPath = resolve(ROOT, options.out);
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, Buffer.from(dataUrl.split(",", 2)[1] ?? "", "base64"));
  console.log(
    `OSM reference (${options.style}, ${options.size}×${options.size}) → ${outPath}\n` +
      `bounds X ${bounds.minX}..${bounds.maxX}, Z ${bounds.minZ}..${bounds.maxZ}`,
  );
} finally {
  await browser.close();
  server.close();
}
