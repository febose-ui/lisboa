#!/usr/bin/env node
/**
 * Writes the whole outline of every building that crosses a 250 m tile line.
 *
 *   node scripts/build-lisbon-cut-buildings.mjs [normalized-world.json] [public/lisbon]
 *
 * Tiles hold only their own part of such a building, so on its own each tile
 * would guess a different height, colour and roof. With the whole outline, one
 * shared ground range and one storey count the parts meet. Run it after the terrain is final.
 * Rings are flat [x, z, x, z, …] lists. Derived from OpenStreetMap (ODbL).
 */
import { readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createServer } from "vite";

const [input = ".cache/lisbon/normalized-world.json", world = "public/lisbon"] =
  process.argv.slice(2);
const TILE = 250;
const { buildings } = JSON.parse(await readFile(input, "utf8"));

const server = await createServer({
  configFile: false,
  logLevel: "error",
  server: { middlewareMode: true },
  appType: "custom",
});
try {
  const { decodeWorldChunk } = await server.ssrLoadModule("/src/world/streaming/binary.ts");
  const { preparedHeightGrid, sampleHeight } = await server.ssrLoadModule(
    "/src/world/terrain/index.ts",
  );
  const { classifyBuilding, footprintSamplePoints, hashId, inferStoreys, mappedStoreys } =
    await server.ssrLoadModule("/src/world/buildings/index.ts");
  const { normalizeCutFootprint } = await server.ssrLoadModule("/src/world/buildings/footprint.ts");
  const chunks = new Map();
  const chunkAt = (column, row) => {
    const name = `${column}_${row}`;
    if (!chunks.has(name))
      chunks.set(
        name,
        readFile(join(world, "chunks", `${name}.l0.bin`)).then(
          (bytes) => decodeWorldChunk(new Uint8Array(bytes)),
          () => undefined,
        ),
      );
    return chunks.get(name);
  };
  // Storeys the map leaves out come from mapped neighbours, on both sides of the cut.
  const NEAR = 75;
  const cells = new Map();
  const cellOf = ({ x, z }) => [Math.floor(x / NEAR), Math.floor(z / NEAR)];
  const kinds = new Map();
  for (const { id, footprint, tags } of buildings) {
    const outline = normalizeCutFootprint(footprint) ?? footprint;
    const building = classifyBuilding(tags, outline, id);
    const mapped = mappedStoreys(tags, building.kind);
    kinds.set(id, { building, mapped });
    if (mapped === undefined) continue;
    const key = cellOf(building.centre).join();
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push({ ...building, mapped });
  }
  const storeysOf = (id) => {
    const { building, mapped } = kinds.get(id);
    if (mapped !== undefined) return mapped;
    const [column, row] = cellOf(building.centre);
    const around = [];
    for (let c = column - 1; c <= column + 1; c++)
      for (let r = row - 1; r <= row + 1; r++) around.push(...(cells.get(`${c},${r}`) ?? []));
    return inferStoreys(building, hashId(id), around);
  };
  const result = {};
  let count = 0;
  for (const { id, footprint: mapped } of buildings) {
    const footprint = normalizeCutFootprint(mapped);
    if (!footprint) continue;
    const xs = footprint.outer.map(({ x }) => Math.floor(x / TILE));
    const zs = footprint.outer.map(({ z }) => Math.floor(z / TILE));
    if (Math.min(...xs) === Math.max(...xs) && Math.min(...zs) === Math.max(...zs)) continue;
    let low = Infinity;
    let high = -Infinity;
    for (const { x, z } of footprintSamplePoints(footprint)) {
      const chunk = await chunkAt(Math.floor(x / TILE), Math.floor(z / TILE));
      const height = chunk && sampleHeight(preparedHeightGrid(chunk.terrain.heightmap), x, z);
      if (!Number.isFinite(height)) continue;
      low = Math.min(low, height);
      high = Math.max(high, height);
    }
    if (low > high) continue;
    const flat = (ring) => ring.flatMap(({ x, z }) => [x, z]);
    result[id] = [
      [...[low, high].map((height) => Math.round(height * 100) / 100), storeysOf(id)],
      flat(footprint.outer),
      ...footprint.holes.map(flat),
    ];
    count++;
  }
  const output = join(world, "cut-buildings.json");
  await writeFile(`${output}.tmp`, `${JSON.stringify({ version: 1, buildings: result })}\n`);
  await rename(`${output}.tmp`, output);
  console.log(`${output}: ${count} buildings`);
} finally {
  await server.close();
}
