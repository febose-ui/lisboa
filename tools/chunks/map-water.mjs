#!/usr/bin/env node
/**
 * Writes the river, docks and larger ponds for the road map from built tiles.
 *
 *   node tools/chunks/map-water.mjs public/lisbon src/assets/map-water.json
 *
 * Rings are flat [x, z, x, z, …] lists in whole metres; each area is its outer
 * ring followed by its islands. Derived from OpenStreetMap, credited in game.
 */
import { existsSync } from "node:fs";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import prettier from "prettier";
import { createServer } from "vite";

const [world = "public/lisbon", output = "src/assets/map-water.json"] = process.argv.slice(2);
const TOLERANCE_M = 2.5;
const MIN_AREA_M2 = 1200;

/** Douglas–Peucker that never moves a point lying on a 250 m tile edge. */
function simplify(points) {
  const onSeam = ({ x, z }) => Math.abs(x % 250) < 0.01 || Math.abs(z % 250) < 0.01;
  const keep = new Set([0, points.length - 1]);
  points.forEach((point, index) => onSeam(point) && keep.add(index));
  const anchors = [...keep].sort((a, b) => a - b);
  const split = (from, to) => {
    const a = points[from];
    const b = points[to];
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    let worst = 0;
    let at = -1;
    for (let i = from + 1; i < to; i++) {
      const p = points[i];
      const off = length
        ? Math.abs((b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x)) / length
        : Math.hypot(p.x - a.x, p.z - a.z);
      if (off > worst) [worst, at] = [off, i];
    }
    if (worst <= TOLERANCE_M) return;
    keep.add(at);
    split(from, at);
    split(at, to);
  };
  for (let i = 1; i < anchors.length; i++) split(anchors[i - 1], anchors[i]);
  return [...keep].sort((a, b) => a - b).map((index) => points[index]);
}

const area = (ring) =>
  Math.abs(
    ring.reduce((sum, p, i) => {
      const q = ring[(i + 1) % ring.length];
      return sum + p.x * q.z - q.x * p.z;
    }, 0) / 2,
  );
const flat = (ring) => simplify(ring).flatMap(({ x, z }) => [Math.round(x), Math.round(z)]);

const server = await createServer({
  configFile: false,
  logLevel: "error",
  server: { middlewareMode: true },
  appType: "custom",
});
try {
  const { decodeWorldChunk } = await server.ssrLoadModule("/src/world/streaming/binary.ts");
  const { encodeCutBuildings, encodeCutStreets, encodeTileMargins } = await server.ssrLoadModule(
    "/src/stubs/lisbon-supplements.ts",
  );
  const { bounds } = JSON.parse(await readFile(join(world, "manifest.json"), "utf8"));
  // The river carries on past the last tile; without this it ends in a wall.
  const beyond = (ring) =>
    ring.map((value, index) => {
      const edge = index % 2 ? bounds.maxZ : bounds.maxX;
      return value >= edge ? edge + 9000 : value;
    });
  const files = (await readdir(join(world, "chunks"))).filter((name) => name.endsWith(".l1.bin"));
  const whole = new Map();
  const pieces = [];
  for (const name of files.sort()) {
    const chunk = decodeWorldChunk(new Uint8Array(await readFile(join(world, "chunks", name))));
    for (const { id, footprint } of chunk.water) {
      whole.set(id, (whole.get(id) ?? 0) + area(footprint.outer));
      pieces.push({ id, footprint });
    }
  }
  const largest = Math.max(0, ...whole.values());
  if (largest < 1_000_000) {
    throw new Error(
      `Largest water body is only ${Math.round(largest)} m²; the Tagus outline is missing. Check that OSM water relations and their member ways were fetched.`,
    );
  }
  const water = pieces
    // Judge size on the whole water body, so its slivers at tile edges stay.
    .filter(({ id }) => whole.get(id) >= MIN_AREA_M2)
    .map(({ footprint }) =>
      [footprint.outer, ...footprint.holes.filter((hole) => area(hole) >= MIN_AREA_M2)].map(
        (ring) => beyond(flat(ring)),
      ),
    )
    .filter(([outer]) => outer.length >= 6);
  const text = await prettier.format(`${JSON.stringify(water)}\n`, {
    parser: "json",
    printWidth: 100,
  });
  await writeFile(output, text);
  console.log(`${water.length} water areas from ${files.length} tiles`);
  // The world supplements are fetched on every boot; gzip siblings keep the
  // initial transfer small on hosts that do not compress static responses.
  const supplements = [
    "cut-buildings.json",
    "cut-streets.json",
    "tile-margins.json",
    "street-inventory/index.json",
  ];
  let saved = 0;
  for (const name of supplements) {
    const path = join(world, name);
    if (!existsSync(path)) continue;
    const raw = await readFile(path);
    const packed = gzipSync(raw, { level: 9 });
    await writeFile(`${path}.gz`, packed);
    saved += raw.length - packed.length;
  }
  for (const [name, encode] of [
    ["cut-buildings", encodeCutBuildings],
    ["cut-streets", encodeCutStreets],
    ["tile-margins", encodeTileMargins],
  ]) {
    const path = join(world, `${name}.json`);
    if (!existsSync(path)) continue;
    const raw = await readFile(path);
    const packed = gzipSync(encode(JSON.parse(raw.toString("utf8"))), { level: 9 });
    await writeFile(join(world, `${name}.bin.gz`), packed);
    saved += raw.length - packed.length;
  }
  console.log(`Compressed world supplements (${Math.round(saved / 1024)} KiB saved)`);
} finally {
  await server.close();
}
