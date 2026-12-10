#!/usr/bin/env node
/**
 * Copernicus GLO-30 is a surface model: each ~30 m cell averages ground,
 * roofs and canopy. In Baixa that lifts every street to roughly two-thirds of
 * the block height. This pass estimates bare earth by subtracting the OSM
 * building mass, blurred to the DSM's footprint, from the published heights.
 *
 * The original chunks are copied once to `--backup` and always read from
 * there, so the pass is idempotent and reversible:
 *
 *   node scripts/build-lisbon-bare-earth.mjs            # write public/lisbon
 *   node scripts/build-lisbon-bare-earth.mjs --dry-run  # report only
 *   node scripts/build-lisbon-bare-earth.mjs --restore  # put the DSM back
 */
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { createServer } from "vite";

const { values: args } = parseArgs({
  options: {
    world: { type: "string", default: "public/lisbon" },
    backup: { type: "string", default: ".cache/lisbon/dsm-chunks" },
    strength: { type: "string", default: "1.1" },
    "blur-m": { type: "string", default: "25" },
    "smooth-m": { type: "string", default: "30" },
    "dry-run": { type: "boolean", default: false },
    restore: { type: "boolean", default: false },
  },
});

const chunksDir = join(args.world, "chunks");
if (!existsSync(args.backup)) {
  mkdirSync(args.backup, { recursive: true });
  for (const name of readdirSync(chunksDir))
    copyFileSync(join(chunksDir, name), join(args.backup, name));
  console.log(`Backed up ${readdirSync(args.backup).length} DSM chunk files to ${args.backup}`);
}
if (args.restore) {
  for (const name of readdirSync(args.backup))
    copyFileSync(join(args.backup, name), join(chunksDir, name));
  console.log(`Restored ${readdirSync(args.backup).length} DSM chunk files`);
  process.exit(0);
}

const server = await createServer({
  configFile: false,
  logLevel: "error",
  server: { middlewareMode: true },
  appType: "custom",
});
try {
  const { decodeWorldChunk, encodeWorldChunk } = await server.ssrLoadModule(
    "/src/world/streaming/binary.ts",
  );
  const { resolveBuildingHeight } = await server.ssrLoadModule("/src/world/buildings/height.ts");
  const manifest = JSON.parse(readFileSync(join(args.world, "manifest.json"), "utf8"));
  const step = 5;
  const tile = manifest.tileSize;
  let minX = Infinity,
    minZ = Infinity,
    maxX = -Infinity,
    maxZ = -Infinity;
  for (const { bounds } of manifest.chunks) {
    minX = Math.min(minX, bounds.minX);
    minZ = Math.min(minZ, bounds.minZ);
    maxX = Math.max(maxX, bounds.maxX);
    maxZ = Math.max(maxZ, bounds.maxZ);
  }
  const columns = Math.round((maxX - minX) / step) + 1;
  const rows = Math.round((maxZ - minZ) / step) + 1;
  const surface = new Float32Array(columns * rows).fill(NaN);
  const mass = new Float32Array(columns * rows);
  const index = (x, z) => Math.round((z - minZ) / step) * columns + Math.round((x - minX) / step);

  const decoded = new Map();
  let roundTripChecked = 0;
  for (const entry of manifest.chunks) {
    const url = entry.lods[0]?.url;
    if (!url) continue;
    const bytes = new Uint8Array(readFileSync(join(args.backup, url.replace(/^chunks\//, ""))));
    const chunk = decodeWorldChunk(bytes);
    if (roundTripChecked < 8) {
      const again = encodeWorldChunk(chunk);
      if (again.length !== bytes.length || !again.every((value, i) => value === bytes[i])) {
        throw new Error(`Tile codec does not round-trip ${entry.id}; refusing to rewrite`);
      }
      roundTripChecked++;
    }
    decoded.set(entry.id, chunk);
    const grid = chunk.terrain.heightmap;
    for (let row = 0; row < grid.rows; row++) {
      for (let column = 0; column < grid.columns; column++) {
        const value = grid.samples[row * grid.columns + column];
        if (value === null) continue;
        const x =
          grid.bounds.minX + (column * (grid.bounds.maxX - grid.bounds.minX)) / (grid.columns - 1);
        const z =
          grid.bounds.minZ + (row * (grid.bounds.maxZ - grid.bounds.minZ)) / (grid.rows - 1);
        surface[index(x, z)] = value;
      }
    }
    for (const building of chunk.buildings) {
      const outer = building.footprint.outer;
      if (outer.length < 3) continue;
      const height = resolveBuildingHeight({
        footprint: building.footprint,
        tags: building.tags,
      }).height;
      let bx0 = Infinity,
        bz0 = Infinity,
        bx1 = -Infinity,
        bz1 = -Infinity;
      for (const { x, z } of outer) {
        bx0 = Math.min(bx0, x);
        bz0 = Math.min(bz0, z);
        bx1 = Math.max(bx1, x);
        bz1 = Math.max(bz1, z);
      }
      // Rasterise at 2.5 m sub-samples and accumulate coverage, so blocks
      // narrower than one lattice cell still contribute their mass.
      for (let z = Math.floor(bz0 / 2.5) * 2.5 + 1.25; z <= bz1; z += 2.5) {
        for (let x = Math.floor(bx0 / 2.5) * 2.5 + 1.25; x <= bx1; x += 2.5) {
          if (!inside(outer, x, z) || building.footprint.holes.some((hole) => inside(hole, x, z)))
            continue;
          const i = index(Math.round(x / step) * step, Math.round(z / step) * step);
          if (i >= 0 && i < mass.length) mass[i] += height * 0.25;
        }
      }
    }
  }
  for (let i = 0; i < mass.length; i++) mass[i] = Math.min(mass[i], 120);

  const radius = Math.max(1, Math.round(Number(args["blur-m"]) / step));
  const blurred = boxBlur(boxBlur(mass, columns, rows, radius), columns, rows, radius);
  const strength = Number(args.strength);
  const lowered = new Float32Array(surface.length);
  for (let i = 0; i < surface.length; i++) {
    const value = surface[i];
    lowered[i] = Number.isNaN(value) ? 0 : value - strength * blurred[i];
  }
  // The street floor between blocks is smooth; the residual is block-scale
  // noise from imperfect heights. Smooth only where buildings contributed.
  const smoothRadius = Math.max(1, Math.round(Number(args["smooth-m"]) / step));
  const smooth = boxBlur(
    boxBlur(lowered, columns, rows, smoothRadius),
    columns,
    rows,
    smoothRadius,
  );
  const corrected = new Float32Array(surface.length);
  let changed = 0,
    maxDrop = 0;
  for (let i = 0; i < surface.length; i++) {
    const value = surface[i];
    if (Number.isNaN(value)) {
      corrected[i] = NaN;
      continue;
    }
    const urban = Math.min(1, blurred[i] / 3);
    let next = lowered[i] + (smooth[i] - lowered[i]) * urban;
    // Dry land stays above the river; nothing rises above the source surface.
    if (value >= 1.5) next = Math.max(1, next);
    next = Math.min(value, next);
    corrected[i] = next;
    const drop = value - next;
    if (drop > 0.25) changed++;
    if (drop > maxDrop) maxDrop = drop;
  }
  const sample = (grid, x, z) => grid[index(x, z)];
  const probe = (name, points) =>
    console.log(
      name.padEnd(34),
      points
        .map(
          ([x, z]) => `${sample(surface, x, z).toFixed(0)}→${sample(corrected, x, z).toFixed(0)}`,
        )
        .join(" "),
    );
  probe(
    "Rua Augusta, Praça → Rossio",
    [0, -100, -200, -300, -400, -500, -600, -700].map((z) => [-30, z]),
  );
  probe(
    "Across Baixa at z=-400",
    [-250, -150, -50, 0, 50, 150, 250].map((x) => [x, -400]),
  );
  probe("Praça do Comércio", [
    [-60, -20],
    [0, 0],
    [60, -20],
  ]);
  probe("Montes Claros, Monsanto", [
    [-5690, -1090],
    [-5600, -1000],
  ]);
  // Named OSM places, rounded to the 5 m lattice. Reference ground levels are
  // approximate and only for eyeballing the pass.
  for (const [name, x, z] of [
    ["Praça do Município (~5)", -264, -28],
    ["Cais do Sodré (~3)", -804, 180],
    ["Rossio (~12)", -131, -711],
    ["Praça da Figueira (~12)", -153, -670],
    ["Martim Moniz (~20)", 41, -840],
    ["Praça Luís de Camões (~45)", -635, -328],
    ["São Pedro de Alcântara (~80)", -655, -871],
    ["Portas do Sol (~65)", 533, -524],
    ["Castelo de São Jorge (~105)", 263, -697],
    ["Senhora do Monte (~105)", 313, -1271],
  ])
    probe(name, [[Math.round(x / step) * step, Math.round(z / step) * step]]);
  console.log(
    `Lowered ${changed} of ${surface.length} samples; largest drop ${maxDrop.toFixed(1)} m`,
  );

  if (args["dry-run"]) process.exit(0);
  let written = 0;
  for (const entry of manifest.chunks) {
    for (const lod of entry.lods) {
      if (!lod) continue;
      const name = lod.url.replace(/^chunks\//, "");
      const chunk =
        lod === entry.lods[0]
          ? decoded.get(entry.id)
          : decodeWorldChunk(new Uint8Array(readFileSync(join(args.backup, name))));
      const grid = chunk.terrain.heightmap;
      const samples = grid.samples.map((value, i) => {
        if (value === null) return null;
        const column = i % grid.columns;
        const row = Math.floor(i / grid.columns);
        const x =
          grid.bounds.minX + (column * (grid.bounds.maxX - grid.bounds.minX)) / (grid.columns - 1);
        const z =
          grid.bounds.minZ + (row * (grid.bounds.maxZ - grid.bounds.minZ)) / (grid.rows - 1);
        const next = corrected[index(x, z)];
        return Number.isNaN(next) ? value : Math.round(next * 100) / 100;
      });
      const updated = { ...chunk, terrain: { ...chunk.terrain, heightmap: { ...grid, samples } } };
      writeFileSync(join(chunksDir, name), encodeWorldChunk(updated));
      written++;
    }
  }
  console.log(`Wrote ${written} chunk files (${tile} m tiles, ${step} m lattice)`);
} finally {
  await server.close();
}

function inside(ring, x, z) {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i],
      b = ring[j];
    if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) hit = !hit;
  }
  return hit;
}

function boxBlur(source, columns, rows, radius) {
  const horizontal = new Float32Array(source.length);
  const out = new Float32Array(source.length);
  const width = radius * 2 + 1;
  for (let row = 0; row < rows; row++) {
    let sum = 0;
    for (let k = -radius; k <= radius; k++)
      sum += source[row * columns + Math.min(columns - 1, Math.max(0, k))];
    for (let column = 0; column < columns; column++) {
      horizontal[row * columns + column] = sum / width;
      const add = Math.min(columns - 1, column + radius + 1);
      const remove = Math.max(0, column - radius);
      sum += source[row * columns + add] - source[row * columns + remove];
    }
  }
  for (let column = 0; column < columns; column++) {
    let sum = 0;
    for (let k = -radius; k <= radius; k++)
      sum += horizontal[Math.min(rows - 1, Math.max(0, k)) * columns + column];
    for (let row = 0; row < rows; row++) {
      out[row * columns + column] = sum / width;
      const add = Math.min(rows - 1, row + radius + 1);
      const remove = Math.max(0, row - radius);
      sum += horizontal[add * columns + column] - horizontal[remove * columns + column];
    }
  }
  return out;
}
