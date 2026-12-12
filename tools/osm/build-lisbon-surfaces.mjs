// Rasterises the mapped road surfaces of Lisbon from the cached Overpass
// responses in .cache/osm (ODbL, © OpenStreetMap contributors) into
// src/vehicles/lisbon/surfaces.json: an 8 m grid of the cells that are paved
// in stone (OSM surface=sett / cobblestone / paving_stones / stone), which
// the driving model reads for tyre grip. Other cells use the existing terrain and road material weights.
//
// Encoding: rows of z, each a flat list of [x0, run, gap, run, gap, ...] in
// cells, so the file stays small and lookups are a binary search per row.
//
// node tools/osm/build-lisbon-surfaces.mjs
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { geoToLocal } from "../play/geo.mjs";

const CACHE = ".cache/osm";
const CELL = 8;
const STONE = new Set(["sett", "cobblestone", "unhewn_cobblestone", "paving_stones", "stone"]);
/** Roads a car can be on. Footways, steps and paths are left out. */
const HALF_WIDTH = {
  primary: 7,
  primary_link: 5,
  secondary: 6,
  secondary_link: 5,
  tertiary: 5,
  tertiary_link: 4,
  unclassified: 4,
  residential: 4,
  living_street: 4,
  service: 3,
  pedestrian: 5,
};

const ways = new Map();
for (const file of readdirSync(CACHE)) {
  if (!file.startsWith("roads-") || file.endsWith(".meta.json")) continue;
  let data;
  try {
    data = JSON.parse(readFileSync(`${CACHE}/${file}`, "utf8"));
  } catch {
    continue;
  }
  for (const e of Array.isArray(data?.elements) ? data.elements : []) {
    if (e.type !== "way" || !e.geometry || ways.has(e.id)) continue;
    const half = HALF_WIDTH[e.tags?.highway];
    if (!half || !STONE.has(e.tags?.surface)) continue;
    ways.set(e.id, { half, points: e.geometry.map((g) => geoToLocal(g.lat, g.lon)) });
  }
}

const cells = new Map(); // row -> Set of columns
const mark = (cx, cz) => {
  let row = cells.get(cz);
  if (!row) cells.set(cz, (row = new Set()));
  row.add(cx);
};
for (const { half, points } of ways.values()) {
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.max(1, Math.ceil(length / (CELL / 2)));
    for (let s = 0; s <= steps; s++) {
      const x = a.x + ((b.x - a.x) * s) / steps;
      const z = a.z + ((b.z - a.z) * s) / steps;
      const r = Math.ceil(half / CELL);
      for (let dz = -r; dz <= r; dz++)
        for (let dx = -r; dx <= r; dx++) {
          const px = Math.floor(x / CELL) + dx;
          const pz = Math.floor(z / CELL) + dz;
          // Keep cells whose centre is within the half width (plus half a cell).
          const cx = (px + 0.5) * CELL;
          const cz = (pz + 0.5) * CELL;
          if (Math.hypot(cx - x, cz - z) <= half + CELL * 0.5) mark(px, pz);
        }
    }
  }
}

const rows = {};
let total = 0;
for (const [z, set] of [...cells].sort((a, b) => a[0] - b[0])) {
  const xs = [...set].sort((a, b) => a - b);
  total += xs.length;
  const runs = [xs[0]];
  let start = xs[0];
  let prev = xs[0];
  for (let i = 1; i <= xs.length; i++) {
    const x = xs[i];
    if (x === prev + 1) {
      prev = x;
      continue;
    }
    runs.push(prev - start + 1);
    if (x !== undefined) runs.push(x - prev - 1);
    start = prev = x;
  }
  rows[z] = runs;
}
const out = {
  source: "OpenStreetMap contributors (ODbL), surface=* on drivable highways",
  cell: CELL,
  rows,
};
writeFileSync("src/vehicles/lisbon/surfaces.json", `${JSON.stringify(out)}\n`);
console.log(
  `${ways.size} stone ways, ${total} cells (${((total * CELL * CELL) / 1e6).toFixed(2)} km²)`,
);
