#!/usr/bin/env node
/**
 * Writes the street pieces each 250 m tile needs from the tiles beside it.
 *
 *   node scripts/build-lisbon-cut-streets.mjs [public/lisbon]
 *
 * Streets are cut where they cross a tile line. When that line runs close to a
 * junction, one tile holds the junction and its neighbour holds the street
 * that enters it, so neither could shape the junction on its own. This lists,
 * for both, the pieces on the other side. Run it after the roadworks are final.
 * Derived from OpenStreetMap (ODbL).
 */
import { readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createServer } from "vite";

const [world = "public/lisbon"] = process.argv.slice(2);
const TILE = 250;
/** Far enough along each street to work out its bends and the room it has. */
const REACH = 60;

const server = await createServer({
  configFile: false,
  logLevel: "error",
  server: { middlewareMode: true, ws: false },
  appType: "custom",
});
try {
  const { decodeWorldChunk } = await server.ssrLoadModule("/src/world/streaming/binary.ts");
  const { applyRoadworks, isRoadworksDeck, parseRoadworks } = await server.ssrLoadModule(
    "/src/world/terrain/index.ts",
  );
  const { buildStreetNetwork, isElevated, sourceWayOf } = await server.ssrLoadModule(
    "/src/world/roads/network.ts",
  );
  const { roadProfile } = await server.ssrLoadModule("/src/world/roads/profile.ts");
  const manifest = JSON.parse(await readFile(join(world, "manifest.json"), "utf8"));
  const metadata = JSON.parse(await readFile(join(world, "road-metadata.json"), "utf8"));
  const widths = new Map(metadata.mappedWidths);
  const unmarked = new Set(metadata.noLaneMarkings);
  const roadworks = await parseRoadworks(
    new Uint8Array(await readFile(join(world, "roadworks.bin"))),
  );

  const tileOf = new Map();
  const edges = [];
  for (const { id } of manifest.chunks) {
    const bytes = await readFile(join(world, "chunks", `${id.replace(",", "_")}.l0.bin`));
    const chunk = applyRoadworks(decodeWorldChunk(new Uint8Array(bytes)), roadworks);
    for (const edge of chunk.roads) {
      if (edge.tunnel) continue;
      tileOf.set(edge, id);
      edges.push(edge);
    }
  }
  const network = buildStreetNetwork(
    edges,
    (edge) => roadProfile(edge, widths.get(sourceWayOf(edge))),
    (edge) => String(unmarked.has(sourceWayOf(edge))),
  );
  const incident = new Map();
  for (const edge of edges)
    for (const node of [edge.from, edge.to]) {
      if (!incident.has(node)) incident.set(node, []);
      incident.get(node).push(edge);
    }
  const lengthOf = ({ points }) => {
    let total = 0;
    for (let i = 1; i < points.length; i++)
      total += Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z);
    return total;
  };

  const needs = new Map();
  let junctions = 0;
  for (const { arms, position } of network.junctions) {
    // Decks carry surveyed heights per tile, so they keep their own ends.
    if (arms.some(({ street }) => street.members.some((e) => isElevated(e) || isRoadworksDeck(e))))
      continue;
    const home = `${Math.floor(position.x / TILE)},${Math.floor(position.z / TILE)}`;
    const touched = new Set([home]);
    const pieces = new Set();
    for (const { street, end, trim } of arms) {
      const members = end === "start" ? street.members : [...street.members].reverse();
      let along = 0;
      for (const edge of members) {
        if (along > REACH) break;
        pieces.add(edge);
        if (along <= trim) touched.add(tileOf.get(edge));
        along += lengthOf(edge);
      }
    }
    if (touched.size < 2) continue;
    junctions++;
    // Without a street's side turnings, a tile would take it to run straight on.
    for (const edge of [...pieces])
      for (const node of [edge.from, edge.to])
        for (const other of incident.get(node)) pieces.add(other);
    for (const id of touched) {
      if (!needs.has(id)) needs.set(id, new Set());
      for (const edge of pieces) if (tileOf.get(edge) !== id) needs.get(id).add(edge);
    }
  }

  let widthSeams = 0;
  for (const seam of network.seams) {
    if (seam.width === undefined) continue;
    const position = seam.end === "start" ? seam.street.points[0] : seam.street.points.at(-1);
    if (!position) continue;
    const home = `${Math.floor(position.x / TILE)},${Math.floor(position.z / TILE)}`;
    const pieces = new Set();
    const touched = new Set();
    for (const street of [seam.street, seam.other]) {
      const first = street.points[0];
      const atStart =
        first !== undefined && Math.hypot(first.x - position.x, first.z - position.z) < 1e-3;
      const members = atStart ? street.members : [...street.members].reverse();
      let along = 0;
      for (const edge of members) {
        if (along > REACH) break;
        pieces.add(edge);
        if (along === 0) touched.add(tileOf.get(edge));
        along += lengthOf(edge);
      }
    }
    const tilesAtSeam = new Set([...touched].filter(Boolean));
    if (!tilesAtSeam.has(home)) tilesAtSeam.add(home);
    if (tilesAtSeam.size < 2) continue;
    widthSeams++;
    for (const id of tilesAtSeam) {
      if (!needs.has(id)) needs.set(id, new Set());
      for (const edge of pieces) if (tileOf.get(edge) !== id) needs.get(id).add(edge);
    }
  }

  const index = new Map();
  const list = [];
  const tiles = {};
  for (const [id, pieces] of [...needs].sort(([a], [b]) => (a < b ? -1 : 1))) {
    tiles[id] = [...pieces].map((edge) => {
      if (!index.has(edge)) {
        index.set(edge, list.length);
        const { id, from, to, class: kind, lanes, oneway, speedKph, layer, points } = edge;
        const flat = points.flatMap(({ x, y, z }) =>
          [x, y, z].map((value) => Math.round(value * 100) / 100),
        );
        const form = edge.bridge ? 1 : isRoadworksDeck(edge) ? 2 : 0;
        list.push([id, from, to, kind, lanes, oneway, speedKph, layer, form, flat]);
      }
      return index.get(edge);
    });
  }
  const output = join(world, "cut-streets.json");
  await writeFile(`${output}.tmp`, `${JSON.stringify({ version: 1, edges: list, tiles })}\n`);
  await rename(`${output}.tmp`, output);
  console.log(
    `${output}: ${junctions} junctions, ${widthSeams} width seams, ${list.length} pieces for ${Object.keys(tiles).length} tiles`,
  );
} finally {
  await server.close();
}
