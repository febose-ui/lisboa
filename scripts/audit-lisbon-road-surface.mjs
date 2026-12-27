#!/usr/bin/env node
/**
 * Measures every published tile's ground and road meshes and lists the worst places.
 *
 *   node scripts/audit-lisbon-road-surface.mjs                  # every tile
 *   node scripts/audit-lisbon-road-surface.mjs --every 8        # a sample
 *   node scripts/audit-lisbon-road-surface.mjs --tiles=-22,-7   # named tiles, ";" between
 *   node scripts/audit-lisbon-road-surface.mjs --lod 1 --json out.json
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { createServer } from "vite";

const { values: args } = parseArgs({
  options: {
    world: { type: "string", default: "public/lisbon" },
    /** Lets an older copy of `src` be measured the same way. */
    src: { type: "string", default: "/src" },
    /** Module that settles quays and the arch before a tile is shown. */
    prepare: { type: "string", default: "/src/stubs/lisbon-landmarks.ts" },
    lod: { type: "string", default: "0" },
    every: { type: "string", default: "1" },
    tiles: { type: "string" },
    json: { type: "string" },
    worst: { type: "string", default: "6" },
  },
});
const lod = Number(args.lod);
const DRIVE = new Set(
  "motorway trunk primary secondary tertiary unclassified residential living_street service".split(
    " ",
  ),
);
const FAST = new Set(["motorway", "trunk"]);
const MAIN = new Set(["primary", "secondary", "tertiary"]);
const groupOf = (kind) => (FAST.has(kind) ? "fast" : MAIN.has(kind) ? "main" : "local");
/** Steepest grade and sharpest change of grade over 10 m that count as sound. */
const LIMITS = {
  fast: { grade: 0.09, bend: 0.025, cross: 0.04 },
  main: { grade: 0.16, bend: 0.06, cross: 0.07 },
  local: { grade: 0.3, bend: 0.12, cross: 0.12 },
};

const server = await createServer({
  configFile: false,
  logLevel: "error",
  server: { middlewareMode: true },
  appType: "custom",
});
const load = (path) => server.ssrLoadModule(`${args.src}/${path}`);
const { decodeWorldChunk } = await load("world/streaming/binary.ts");
const { buildRoadMeshes, createRoadMaterials, roadProfile } = await load("world/roads/index.ts");
const sourceWayOf = (edge) => /^(?:ramp:)?(way\/\d+)/u.exec(edge.id)?.[1];
const { buildTerrainGeometry, createTerrainSampler } = await load("world/terrain/index.ts");
const { prepareLisbonLandmarkChunk } = await server.ssrLoadModule(args.prepare);
const works = await load("world/terrain/roadworks.ts").catch(() => undefined);

const manifest = JSON.parse(readFileSync(join(args.world, "manifest.json"), "utf8"));
const metadata = JSON.parse(readFileSync(join(args.world, "road-metadata.json"), "utf8"));
const worksFile = join(args.world, "roadworks.bin");
const roadworks =
  works && existsSync(worksFile)
    ? await works.parseRoadworks(new Uint8Array(readFileSync(worksFile)))
    : undefined;
const mappedWidths = new Map(metadata.mappedWidths);
const options = {
  materials: createRoadMaterials?.(true),
  markings: lod === 0,
  junctionMarkings: false,
  useSerializedBridgeProfile: true,
  gradeCheckedElevatedWays: new Set(metadata.gradeCheckedElevatedWays),
  mappedWidths,
  noLaneMarkings: new Set(metadata.noLaneMarkings),
  kerbs: lod === 0,
  sampleStep: lod === 0 ? 6 : 12,
};

const loaded = new Map();
const applyMs = [];
for (const entry of manifest.chunks) {
  const asset = entry.lods[lod] ?? entry.lods[0];
  const chunk = prepareLisbonLandmarkChunk(
    decodeWorldChunk(new Uint8Array(readFileSync(join(args.world, asset.url)))),
  );
  const started = performance.now();
  loaded.set(entry.id, roadworks ? works.applyRoadworks(chunk, roadworks) : chunk);
  applyMs.push(performance.now() - started);
}
const terrain = createTerrainSampler(loaded);
const ground = (x, z) => terrain.getHeightAt(x, z);
const elevated = (edge) =>
  edge.bridge || edge.id.startsWith("ramp:") || !!works?.isRoadworksDeck?.(edge);
/** Pieces run straight from end to end; points between them only shape the profile. */
const endsOf = ({ points }) => [points[0], points.at(-1)];
function heightAlong({ points }, t) {
  const [from, to] = [points[0], points.at(-1)];
  const share = ({ x, z }) =>
    Math.hypot(x - from.x, z - from.z) / (Math.hypot(to.x - from.x, to.z - from.z) || 1);
  let i = 1;
  while (i < points.length - 1 && share(points[i]) < t) i += 1;
  const [a, b] = [points[i - 1], points[i]];
  const [s, e] = [share(a), share(b)];
  return a.y + ((b.y - a.y) * (t - s)) / (e - s || 1);
}
const halfOf = (edge) => roadProfile(edge, mappedWidths.get(sourceWayOf(edge) ?? "")).width / 2;

/** The mapped street a point lies on, to tell carriageways from footways. */
function streetAt(chunk, x, z, accept = () => true) {
  let best;
  let gap = Infinity;
  for (const edge of chunk.roads) {
    if (edge.tunnel || !accept(edge)) continue;
    const [a, b] = endsOf(edge);
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const t = Math.min(
      1,
      Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)),
    );
    const away = Math.hypot(a.x + dx * t - x, a.z + dz * t - z) - halfOf(edge);
    if (away < gap) [best, gap] = [edge, away];
  }
  return best && { ...best, gap };
}

const faults = {};
function fault(kind, size, x, z, note = "") {
  const list = (faults[kind] ??= { count: 0, worst: [] });
  list.count += 1;
  list.worst.push({
    size: Math.round(size * 1000) / 1000,
    x: Math.round(x),
    z: Math.round(z),
    note,
  });
  if (list.worst.length > 400) trim(list);
}
function trim(list) {
  list.worst.sort((a, b) => b.size - a.size);
  const kept = [];
  for (const entry of list.worst) {
    if (kept.length >= 40) break;
    if (kept.every(({ x, z }) => Math.hypot(x - entry.x, z - entry.z) > 60)) kept.push(entry);
  }
  list.worst = kept;
}

// --- Long profiles, measured on the surface that carries the wheels -------------------------
const chosen = new Set(
  args.tiles
    ? args.tiles.split(";")
    : [...loaded.keys()].filter((_, index) => index % Number(args.every) === 0),
);
const byNode = new Map();
for (const [id, chunk] of loaded) {
  for (const edge of chunk.roads) {
    if (edge.tunnel || !DRIVE.has(edge.class)) continue;
    for (const node of [edge.from, edge.to]) {
      const list = byNode.get(node);
      if (list) list.push([edge, id]);
      else byNode.set(node, [[edge, id]]);
    }
  }
}
const measured = { fast: 0, main: 0, local: 0 };
const spread = { fast: [], main: [], local: [] };
const used = new Set();
for (const id of chosen) {
  for (const seed of loaded.get(id).roads) {
    if (seed.tunnel || !DRIVE.has(seed.class) || used.has(seed.id)) continue;
    const chain = [{ edge: seed, flip: false }];
    used.add(seed.id);
    for (const forward of [true, false]) {
      for (;;) {
        const tail = forward ? chain.at(-1) : chain[0];
        const node = tail.flip === forward ? tail.edge.from : tail.edge.to;
        const next = (byNode.get(node) ?? []).filter(([edge]) => edge !== tail.edge);
        if (next.length !== 1 || used.has(next[0][0].id)) break;
        const edge = next[0][0];
        if (edge.class !== seed.class) break;
        used.add(edge.id);
        const item = { edge, flip: forward ? edge.from !== node : edge.to !== node };
        if (forward) chain.push(item);
        else chain.unshift(item);
      }
    }
    const samples = [];
    let travelled = 0;
    let want = 0;
    for (const { edge, flip } of chain) {
      const [a, b] = flip ? endsOf(edge).reverse() : endsOf(edge);
      const length = Math.hypot(b.x - a.x, b.z - a.z);
      const half = halfOf(edge);
      while (want <= travelled + length) {
        const t = (want - travelled) / (length || 1);
        const x = a.x + (b.x - a.x) * t;
        const z = a.z + (b.z - a.z) * t;
        const deck = elevated(edge);
        const y = deck ? heightAlong(edge, flip ? 1 - t : t) : ground(x, z);
        const sx = (-(b.z - a.z) / length) * half;
        const sz = ((b.x - a.x) / length) * half;
        const left = deck ? y : ground(x + sx, z + sz);
        const right = deck ? y : ground(x - sx, z - sz);
        samples.push({ x, z, y, tilt: Math.abs(left - right) / (half * 2) });
        want += 5;
      }
      travelled += length;
    }
    const group = groupOf(seed.class);
    const limit = LIMITS[group];
    measured[group] += travelled;
    samples.forEach((here, index) => {
      if (here.y === undefined) return;
      if (here.tilt > limit.cross) fault(`cross-slope ${group}`, here.tilt, here.x, here.z);
      const ahead = samples[index + 2];
      const behind = samples[index - 2];
      if (ahead?.y === undefined) return;
      const grade = (ahead.y - here.y) / 10;
      if (Math.abs(grade) > limit.grade) fault(`grade ${group}`, Math.abs(grade), here.x, here.z);
      if (behind?.y === undefined) return;
      const bend = Math.abs(grade - (here.y - behind.y) / 10);
      spread[group].push(bend);
      if (bend > limit.bend) fault(`grade change ${group}`, bend, here.x, here.z);
    });
  }
}

// --- Finished meshes ------------------------------------------------------------------------
const CELL = 4;
class Surface {
  cells = new Map();
  constructor(positions, colors) {
    this.positions = positions;
    this.colors = colors;
    for (let at = 0; at < positions.length; at += 9) {
      const xs = [positions[at], positions[at + 3], positions[at + 6]];
      const zs = [positions[at + 2], positions[at + 5], positions[at + 8]];
      for (let x = Math.floor(Math.min(...xs) / CELL); x <= Math.floor(Math.max(...xs) / CELL); x++)
        for (
          let z = Math.floor(Math.min(...zs) / CELL);
          z <= Math.floor(Math.max(...zs) / CELL);
          z++
        ) {
          const key = x * 65536 + z;
          const list = this.cells.get(key);
          if (list) list.push(at);
          else this.cells.set(key, [at]);
        }
    }
  }
  /** Every surface height above a point. */
  at(x, z) {
    const p = this.positions;
    const found = [];
    for (const i of this.cells.get(Math.floor(x / CELL) * 65536 + Math.floor(z / CELL)) ?? []) {
      const d =
        (p[i + 5] - p[i + 8]) * (p[i] - p[i + 6]) + (p[i + 6] - p[i + 3]) * (p[i + 2] - p[i + 8]);
      if (Math.abs(d) < 1e-9) continue;
      const u =
        ((p[i + 5] - p[i + 8]) * (x - p[i + 6]) + (p[i + 6] - p[i + 3]) * (z - p[i + 8])) / d;
      const v = ((p[i + 8] - p[i + 2]) * (x - p[i + 6]) + (p[i] - p[i + 6]) * (z - p[i + 8])) / d;
      if (u < -1e-4 || v < -1e-4 || u + v > 1.0001) continue;
      found.push({
        y: u * p[i + 1] + v * p[i + 4] + (1 - u - v) * p[i + 7],
        tone: this.colors?.[i],
      });
    }
    return found;
  }
}

const totals = {
  tiles: 0,
  roadTriangles: 0,
  surfaceArea: 0,
  overlapArea: 0,
  pokeArea: 0,
  pokeRoadArea: 0,
};
const roadMs = [];
const groundMs = [];
const surfaces = new Map();
/** Deck and ramp colliders by tile. Everywhere else the ground itself carries the wheels. */
const colliders = new Map();
const kerbs = new Map();
const wantedSurfaces = new Set(chosen);
for (const id of wantedSurfaces) {
  const chunk = loaded.get(id);
  let started = performance.now();
  const { geometry } = buildTerrainGeometry(chunk, { lod: 0, skirt: 2.5, meshedRoads: true });
  groundMs.push(performance.now() - started);
  totals.tiles += 1;
  if (geometry.getAttribute("position").array.some((value) => !Number.isFinite(value)))
    fault("not a number", 1, chunk.bounds.minX, chunk.bounds.minZ, `${id} ground`);
  geometry.dispose();
  if (!chunk.roads.length) continue;
  started = performance.now();
  const roads = buildRoadMeshes(chunk, { ...options, terrain });
  roadMs.push(performance.now() - started);
  totals.roadTriangles += roads.metrics.triangles;
  for (const mesh of [roads.surface, roads.markings, roads.kerbs, roads.islands]) {
    if (!mesh) continue;
    const p = mesh.geometry.getAttribute("position").array;
    const n = mesh.geometry.getAttribute("normal").array;
    for (let i = 0; i < p.length; i += 9) {
      const x = p[i];
      const z = p[i + 2];
      let bad = false;
      for (let k = 0; k < 9; k++) bad ||= !Number.isFinite(p[i + k]) || !Number.isFinite(n[i + k]);
      if (bad) {
        fault("not a number", 1, x, z, mesh.name);
        continue;
      }
      const ux = p[i + 3] - x;
      const uy = p[i + 4] - p[i + 1];
      const uz = p[i + 5] - z;
      const vx = p[i + 6] - x;
      const vy = p[i + 7] - p[i + 1];
      const vz = p[i + 8] - z;
      const cross = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
      const area = Math.hypot(...cross) / 2;
      if (area < 1e-5) fault("degenerate triangle", 1, x, z, mesh.name);
      if (mesh !== roads.surface || area < 0.02) continue;
      const slope =
        Math.sqrt(Math.max(0, (2 * area) ** 2 - cross[1] ** 2)) / (Math.abs(cross[1]) || 1e-6);
      if (slope <= 0.6) continue;
      if (streetAt(chunk, x, z, ({ name }) => /^Escad/iu.test(name ?? ""))?.gap < 0.3) continue;
      const street = streetAt(chunk, x, z);
      const kind = !street || DRIVE.has(street.class) ? "road" : "footway";
      fault(`steep ${kind} triangle`, Math.min(99, slope), x, z, street?.id);
    }
  }
  const p = roads.surface.geometry.getAttribute("position").array;
  const surface = new Surface(p, roads.surface.geometry.getAttribute("color").array);
  surfaces.set(id, surface);
  if (roads.elevatedDriveSurface)
    colliders.set(id, new Surface(roads.elevatedDriveSurface.getAttribute("position").array));
  if (roads.kerbs)
    kerbs.set(
      id,
      ["position", "normal"].map((name) => roads.kerbs.geometry.getAttribute(name).array),
    );
  roads.dispose();
}

// --- What each point of the city sees ---------------------------------------------------------
/** A tile draws its junctions whole, so they can reach this far past its edge. */
const OVERHANG = 14;
const reachable = (table, x, z) => {
  const ids = new Set();
  for (const dx of [-OVERHANG, OVERHANG])
    for (const dz of [-OVERHANG, OVERHANG])
      ids.add(`${Math.floor((x + dx) / 250)},${Math.floor((z + dz) / 250)}`);
  return [...ids].flatMap((id) => table.get(id)?.at(x, z) ?? []);
};
/** True well inside a mapped carriageway at this level. Footways may cross a kerb. */
function inCarriageway(x, y, z) {
  return loaded.get(`${Math.floor(x / 250)},${Math.floor(z / 250)}`)?.roads.some((edge) => {
    if (edge.tunnel || !DRIVE.has(edge.class)) return false;
    const [a, b] = endsOf(edge);
    const [dx, dz] = [b.x - a.x, b.z - a.z];
    const t = Math.min(
      1,
      Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)),
    );
    return (
      Math.hypot(a.x + dx * t - x, a.z + dz * t - z) < halfOf(edge) - 0.4 &&
      Math.abs(heightAlong(edge, t) - y) < 1
    );
  });
}
for (const [positions, normals] of kerbs.values()) {
  for (let i = 0; i < positions.length; i += 9) {
    if (normals[i + 1] < 0.7) continue;
    const [x, y, z] = [0, 1, 2].map(
      (k) => (positions[i + k] + positions[i + 3 + k] + positions[i + 6 + k]) / 3,
    );
    const under = ([dx, dz]) =>
      reachable(surfaces, x + dx, z + dz).some((hit) => Math.abs(hit.y - y) < 0.4);
    if (
      [
        [0.4, 0],
        [-0.4, 0],
        [0, 0.4],
        [0, -0.4],
      ].every(under) &&
      inCarriageway(x, y, z)
    )
      fault("kerb across road", 1, x, z);
  }
}
for (const id of surfaces.keys()) {
  const chunk = loaded.get(id);
  const { minX, minZ, maxX, maxZ } = chunk.bounds;
  for (let x = minX + 0.75; x < maxX; x += 1.5) {
    for (let z = minZ + 0.75; z < maxZ; z += 1.5) {
      const hits = reachable(surfaces, x, z);
      if (!hits.length) continue;
      totals.surfaceArea += 2.25;
      const floor = ground(x, z);
      const top = Math.max(...hits.map(({ y }) => y));
      // Seen from above: ground over the highest road within two metres hides it.
      if (floor > top - 0.004 && floor < top + 3) {
        totals.pokeArea += 2.25;
        const street = streetAt(chunk, x, z);
        const kind = !street || DRIVE.has(street.class) ? "road" : "footway";
        if (kind === "road") totals.pokeRoadArea += 2.25;
        fault(`ground above ${kind}`, floor - top, x, z, street?.id);
      }
      if (hits.length < 2) continue;
      const highest = hits.filter(({ y }) => top - y < 0.005);
      const tones = new Set(highest.map(({ tone }) => Math.round(Math.log(tone) * 6)));
      if (tones.size > 1) {
        totals.overlapArea += 2.25;
        fault("coplanar surfaces", 1, x, z);
      }
    }
  }
}

// --- Bends, junctions and the ends of ramps ---------------------------------------------------
let bends = 0;
let meetings = 0;
let landings = 0;
for (const [node, arms] of byNode) {
  if (!arms.every(([, id]) => wantedSurfaces.has(id))) continue;
  const out = arms.map(([edge]) => {
    const start = edge.from === node;
    const [from, to] = start ? endsOf(edge) : endsOf(edge).reverse();
    const length = Math.hypot(to.x - from.x, to.z - from.z) || 1;
    return {
      edge,
      from,
      length,
      x: (to.x - from.x) / length,
      z: (to.z - from.z) / length,
      half: halfOf(edge),
    };
  });
  const [{ from: centre }] = out;
  const hole = (x, z) => !reachable(surfaces, x, z).some(({ y }) => Math.abs(y - centre.y) < 1.5);
  if (out.length === 2) {
    const [a, b] = out;
    const turn = Math.hypot(a.x + b.x, a.z + b.z);
    if (turn > 0.05) {
      bends += 1;
      // Outside of the bend, well inside even a rounded corner.
      const reach = Math.min(a.half, b.half) * 0.6;
      const x = centre.x - ((a.x + b.x) / turn) * reach;
      const z = centre.z - ((a.z + b.z) / turn) * reach;
      if (hole(x, z)) fault("gap outside a bend", 2 * Math.asin(Math.min(1, turn / 2)), x, z);
    }
  } else if (out.length > 2) {
    meetings += 1;
    const reach = Math.min(...out.map(({ half }) => half)) * 0.75;
    for (let turn = 0; turn < 8; turn += 1) {
      const x = centre.x + Math.cos((turn * Math.PI) / 4) * reach;
      const z = centre.z + Math.sin((turn * Math.PI) / 4) * reach;
      if (hole(x, z)) fault("hole in junction", 1, x, z);
    }
  }
  // Follow the wheels from each arm across the node, where a deck meets the ground.
  const decked = out.filter(({ edge }) => elevated(edge));
  if (!decked.length || decked.length === out.length) continue;
  landings += 1;
  for (const { x: dx, z: dz, half, length } of out)
    for (const side of [-0.5, 0, 0.5]) {
      let before;
      for (let along = 0; along <= Math.min(length, 20); along += 0.25) {
        const x = centre.x + dx * along - dz * half * side;
        const z = centre.z + dz * along + dx * half * side;
        const floor = ground(x, z);
        if (floor === undefined) break;
        const decks = reachable(colliders, x, z).filter(({ y }) => y > floor && y < centre.y + 2);
        const height = Math.max(floor, ...decks.map(({ y }) => y));
        if (before !== undefined && Math.abs(height - before) > 0.15)
          fault("wheel step at ramp", Math.abs(height - before), x, z);
        before = height;
      }
    }
}

// --- Agreement between tiles, and sudden changes of width -----------------------------------
for (const [, arms] of byNode) {
  if (arms.length !== 2) continue;
  const [[a, tileA], [b, tileB]] = arms;
  const node = a.from === b.from || a.from === b.to ? a.points[0] : a.points.at(-1);
  if (tileA !== tileB) {
    if (!surfaces.has(tileA) || !surfaces.has(tileB)) continue;
    const near = (edge) => {
      const [from, to] = endsOf(edge);
      const start = Math.hypot(from.x - node.x, from.z - node.z) < 0.01;
      const other = start ? to : from;
      const length = Math.hypot(other.x - node.x, other.z - node.z) || 1;
      return { x: (other.x - node.x) / length, z: (other.z - node.z) / length };
    };
    const da = near(a);
    const db = near(b);
    const half = Math.min(halfOf(a), halfOf(b)) * 0.9;
    for (const offset of [-half, 0, half]) {
      const x = node.x - da.z * offset;
      const z = node.z + da.x * offset;
      const pick = (dir) => {
        const expected = elevated(a) ? node.y : ground(x, z);
        const hits = reachable(surfaces, x + dir.x * 0.03, z + dir.z * 0.03);
        return hits.sort((p, q) => Math.abs(p.y - expected) - Math.abs(q.y - expected))[0]?.y;
      };
      const ya = pick(da);
      const yb = pick(db);
      if (ya === undefined || yb === undefined) fault("gap at tile seam", 1, x, z);
      else if (Math.abs(ya - yb) > 0.03) fault("step at tile seam", Math.abs(ya - yb), x, z);
    }
    continue;
  }
  const change = Math.abs(halfOf(a) - halfOf(b)) * 2;
  const surface = surfaces.get(tileA);
  if (!surface || change < 0.8 || elevated(a) || elevated(b)) continue;
  const wide = halfOf(a) > halfOf(b) ? a : b;
  const [from, to] = endsOf(wide);
  const start = Math.hypot(from.x - node.x, from.z - node.z) < 0.01;
  const other = start ? to : from;
  const length = Math.hypot(other.x - node.x, other.z - node.z);
  const dx = (other.x - node.x) / length;
  const dz = (other.z - node.z) / length;
  if (length < 4) continue;
  const reach = (along, side) => {
    let out = 0;
    while (
      out < 16 &&
      surface.at(node.x + dx * along - dz * out * side, node.z + dz * along + dx * out * side)
        .length
    )
      out += 0.2;
    return out;
  };
  let worst = 0;
  for (const side of [-1, 1])
    for (let along = 0; along < Math.min(length, 6); along += 1)
      worst = Math.max(worst, reach(along + 1, side) - reach(along, side));
  // A side road beside the change can fake a jump, so cap what counts.
  if (worst > 0.7 && worst <= change / 2 + 0.6) fault("sudden width step", worst, node.x, node.z);
}

const quantile = (list, at) => {
  const sorted = [...list].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * at))] ?? 0;
};
const timing = (list) =>
  `mean ${(list.reduce((sum, value) => sum + value, 0) / (list.length || 1)).toFixed(2)}, ` +
  `median ${quantile(list, 0.5).toFixed(2)}, p95 ${quantile(list, 0.95).toFixed(2)}, max ${Math.max(0, ...list).toFixed(1)}`;
console.log(`LOD ${lod}, ${totals.tiles} tiles, roadworks ${roadworks ? "applied" : "absent"}`);
console.log(
  `km measured ${Object.entries(measured)
    .map(([group, metres]) => `${group} ${(metres / 1000).toFixed(0)}`)
    .join(", ")}`,
);
for (const group of Object.keys(spread))
  console.log(
    `grade change ${group}: median ${quantile(spread[group], 0.5).toFixed(4)}, p95 ${quantile(spread[group], 0.95).toFixed(4)}, p99 ${quantile(spread[group], 0.99).toFixed(4)}`,
  );
console.log(`road build ms per tile: ${timing(roadMs)}`);
console.log(`ground build ms per tile: ${timing(groundMs)}`);
console.log(`roadworks ms per tile: ${timing(applyMs)}`);
console.log(
  `road triangles ${totals.roadTriangles}, surface ${Math.round(totals.surfaceArea)} m2, coplanar ${Math.round(totals.overlapArea)} m2, buried ${Math.round(totals.pokeArea)} m2 (carriageway ${Math.round(totals.pokeRoadArea)} m2)`,
);
console.log(
  `${bends} bends, ${meetings} junctions, ${landings} places where a ramp meets the ground`,
);
for (const [kind, list] of Object.entries(faults).sort(([a], [b]) => a.localeCompare(b))) {
  trim(list);
  console.log(`${String(list.count).padStart(8)}  ${kind}`);
  for (const { size, x, z, note } of list.worst.slice(0, Number(args.worst)))
    console.log(`            ${size} at ${x},${z} ${note}`);
}
if (args.json) writeFileSync(args.json, JSON.stringify({ totals, measured, faults }, null, 1));
await server.close();
