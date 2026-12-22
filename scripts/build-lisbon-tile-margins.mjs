#!/usr/bin/env node
/**
 * Writes what stands just outside each 250 m tile, so its ground is coloured
 * the same on both sides of a tile line.
 *
 *   node scripts/build-lisbon-tile-margins.mjs [public/lisbon]
 *
 * Ground is paved near buildings and streets. A tile that knew only its own
 * would turn to grass where a neighbour's yard begins. Run it whenever the
 * tiles change. Derived from OpenStreetMap (ODbL).
 */
import { readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createServer } from "vite";

const [world = "public/lisbon"] = process.argv.slice(2);
const TILE = 250;

const server = await createServer({
  configFile: false,
  logLevel: "error",
  server: { middlewareMode: true, ws: false },
  appType: "custom",
});
try {
  const { decodeWorldChunk } = await server.ssrLoadModule("/src/world/streaming/binary.ts");
  const { BUILDING_REACH_M, roadHalfWidth, roadSidewalkWidth } = await server.ssrLoadModule(
    "/src/world/terrain/index.ts",
  );
  const manifest = JSON.parse(await readFile(join(world, "manifest.json"), "utf8"));
  const known = new Set(manifest.chunks.map(({ id }) => id));
  const tiles = {};
  /** Adds an item to every other tile whose edge is within reach of its box. */
  function share(home, box, reach, kind, write) {
    const [west, east] = [box.minX - reach, box.maxX + reach].map((v) => Math.floor(v / TILE));
    const [north, south] = [box.minZ - reach, box.maxZ + reach].map((v) => Math.floor(v / TILE));
    for (let column = west; column <= east; column++)
      for (let row = north; row <= south; row++) {
        const id = `${column},${row}`;
        if (id === home || !known.has(id)) continue;
        // Decimetres from the tile's own corner keep the numbers short.
        const local = (value, index) =>
          Math.round((value - (index % 2 ? row : column) * TILE) * 10);
        (tiles[id] ??= [[], []])[kind].push(write(local));
      }
  }
  const boxOf = (points) => {
    const xs = points.map(({ x }) => x);
    const zs = points.map(({ z }) => z);
    return {
      minX: Math.min(...xs),
      minZ: Math.min(...zs),
      maxX: Math.max(...xs),
      maxZ: Math.max(...zs),
    };
  };
  for (const { id } of manifest.chunks) {
    const bytes = await readFile(join(world, "chunks", `${id.replace(",", "_")}.l0.bin`));
    const { buildings, roads } = decodeWorldChunk(new Uint8Array(bytes));
    for (const { footprint } of buildings) {
      if (footprint.outer.length < 3) continue;
      const box = boxOf(footprint.outer);
      share(id, box, BUILDING_REACH_M, 0, (local) =>
        [box.minX, box.minZ, box.maxX, box.maxZ].map(local),
      );
    }
    for (const road of roads) {
      if (road.bridge || road.tunnel || road.points.length < 2) continue;
      const reach = roadHalfWidth(road.class) + roadSidewalkWidth(road.class) + 1;
      share(id, boxOf(road.points), reach, 1, (local) => [
        road.class,
        ...road.points.flatMap(({ x, z }) => [x, z]).map(local),
      ]);
    }
  }
  const output = join(world, "tile-margins.json");
  await writeFile(`${output}.tmp`, `${JSON.stringify({ version: 1, tiles })}\n`);
  await rename(`${output}.tmp`, output);
  const all = Object.values(tiles);
  const count = (kind) => all.reduce((total, tile) => total + tile[kind].length, 0);
  console.log(
    `${output}: ${count(0)} buildings and ${count(1)} streets around ${all.length} tiles`,
  );
} finally {
  await server.close();
}
