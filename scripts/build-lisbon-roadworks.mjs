#!/usr/bin/env node
/**
 * Grades the ground to the roads. The published heights come from a 30 m surface
 * model, so a road that follows them ripples. This pass gives every street a
 * smooth long profile, joins bridges to their approaches with room beneath, and
 * cuts or fills the 5 m ground lattice to match, with blended shoulders.
 *
 * Chunks are read, never written. The result is one supplement for tools, and
 * the same data cut into regions that the game fetches and
 * `src/world/terrain/roadworks.ts` applies as tiles stream in. Delete both to
 * get the ungraded ground back.
 *
 *   node scripts/build-lisbon-roadworks.mjs            # writes public/lisbon/roadworks.bin and roadworks/
 *   node scripts/build-lisbon-roadworks.mjs --dry-run  # report only
 */
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { gzipSync } from "node:zlib";
import { createServer } from "vite";

const { values: args } = parseArgs({
  options: {
    world: { type: "string", default: "public/lisbon" },
    /** Module that settles quays and the arch before a tile is shown. */
    prepare: { type: "string", default: "/src/stubs/lisbon-landmarks.ts" },
    "dry-run": { type: "boolean", default: false },
  },
});

const STEP = 5;
/** Tiles along each side of a region the game fetches as one file. */
const REGION_TILES = 8;
/** Metres of ground beside a carriageway that must be level with it: one lattice diagonal. */
const BENCH = 7.5;
/** Headroom from a road to the deck above it, including the 0.95 m deck. */
const HEADROOM = 5.6;
/** Bumps much shorter than about six times this length are smoothed away, in metres. */
const STIFFNESS = {
  motorway: 60,
  trunk: 50,
  primary: 34,
  secondary: 30,
  tertiary: 24,
  unclassified: 16,
  residential: 14,
  living_street: 11,
  service: 10,
  pedestrian: 6,
  path: 5,
};
const RANK = Object.fromEntries(
  Object.keys(STIFFNESS).map((kind, index, all) => [kind, all.length - index]),
);
const isFoot = (edge) => edge.class === "path" || edge.class === "pedestrian";
const isRamp = (edge) => edge.id.startsWith("ramp:");
const isDeck = (edge) => edge.bridge || isRamp(edge);

const server = await createServer({
  configFile: false,
  logLevel: "error",
  server: { middlewareMode: true },
  appType: "custom",
});
try {
  const { decodeWorldChunk } = await server.ssrLoadModule("/src/world/streaming/binary.ts");
  const { buildStreetNetwork, roadProfile, sourceWayOf } = await server.ssrLoadModule(
    "/src/world/roads/index.ts",
  );
  const { prepareLisbonLandmarkChunk } = await server.ssrLoadModule(args.prepare);
  const { encodeRoadworks, isRoadworksDeck, markRoadworksDeck } = await server.ssrLoadModule(
    "/src/world/terrain/roadworks.ts",
  );
  const { roadHalfWidth, roadSidewalkWidth, streetReach } = await server.ssrLoadModule(
    "/src/world/terrain/splat.ts",
  );
  const manifest = JSON.parse(readFileSync(join(args.world, "manifest.json"), "utf8"));
  const metadata = JSON.parse(readFileSync(join(args.world, "road-metadata.json"), "utf8"));
  const mappedWidths = new Map(metadata.mappedWidths);

  // --- Read the city --------------------------------------------------------------------------
  const bounds = manifest.chunks.reduce(
    (all, { bounds: b }) => ({
      minX: Math.min(all.minX, b.minX),
      minZ: Math.min(all.minZ, b.minZ),
      maxX: Math.max(all.maxX, b.maxX),
      maxZ: Math.max(all.maxZ, b.maxZ),
    }),
    { minX: Infinity, minZ: Infinity, maxX: -Infinity, maxZ: -Infinity },
  );
  const columns = (bounds.maxX - bounds.minX) / STEP + 1;
  const rows = (bounds.maxZ - bounds.minZ) / STEP + 1;
  const raw = new Float32Array(columns * rows).fill(NaN);
  const edges = [];
  const reachOf = new Map();
  for (const entry of manifest.chunks) {
    // The game settles quays and the arch first, so the changes start from that ground.
    const chunk = prepareLisbonLandmarkChunk(
      decodeWorldChunk(new Uint8Array(readFileSync(join(args.world, entry.lods[0].url)))),
    );
    reachOf.set(entry.id, streetReach(chunk));
    const grid = chunk.terrain.heightmap;
    const c0 = Math.round((grid.bounds.minX - bounds.minX) / STEP);
    const r0 = Math.round((grid.bounds.minZ - bounds.minZ) / STEP);
    grid.samples.forEach((value, i) => {
      if (value !== null)
        raw[(r0 + Math.floor(i / grid.columns)) * columns + c0 + (i % grid.columns)] = value;
    });
    chunk.roads.forEach((edge, order) => {
      if (edge.tunnel) return;
      const width = roadProfile(edge, mappedWidths.get(sourceWayOf(edge) ?? "")).width;
      edges.push({ edge, tile: entry.id, order, half: width / 2, deck: isDeck(edge) });
    });
  }
  // The Almada tiles leave gaps in the rectangle. Carry the shore ground a few samples
  // past every open edge, so a road that ends there still reads a height.
  const missing = raw.reduce((sum, value) => sum + (Number.isNaN(value) ? 1 : 0), 0);
  for (let pass = 0; missing && pass < 4; pass += 1) {
    const grown = [];
    for (let at = 0; at < raw.length; at += 1) {
      if (!Number.isNaN(raw[at])) continue;
      const column = at % columns;
      let sum = 0;
      let count = 0;
      for (const [near, open] of [
        [at - 1, column > 0],
        [at + 1, column < columns - 1],
        [at - columns, at >= columns],
        [at + columns, at < raw.length - columns],
      ])
        if (open && !Number.isNaN(raw[near])) {
          sum += raw[near];
          count += 1;
        }
      if (count) grown.push([at, sum / count]);
    }
    for (const [at, value] of grown) raw[at] = value;
  }
  const heightOn = (field, x, z) => {
    const fx = (x - bounds.minX) / STEP;
    const fz = (z - bounds.minZ) / STEP;
    const c = Math.min(columns - 2, Math.max(0, Math.floor(fx)));
    const r = Math.min(rows - 2, Math.max(0, Math.floor(fz)));
    const tx = fx - c;
    const tz = fz - r;
    const at = r * columns + c;
    const [h00, h10, h01, h11] = [
      field[at],
      field[at + 1],
      field[at + columns],
      field[at + columns + 1],
    ];
    return tx >= tz
      ? h00 + tx * (h10 - h00) + tz * (h11 - h10)
      : h00 + tz * (h01 - h00) + tx * (h11 - h01);
  };

  // --- Join edges into through routes ---------------------------------------------------------
  // Footways follow the ground. Only their bridges need a profile.
  const active = edges.filter(({ edge, deck }) => !isFoot(edge) || deck);
  const incident = new Map();
  for (const item of active) {
    for (const node of [item.edge.from, item.edge.to]) {
      const key = `${isFoot(item.edge) ? "f" : "d"}|${node}`;
      const list = incident.get(key);
      if (list) list.push(item);
      else incident.set(key, [item]);
    }
  }
  const away = ({ edge }, node) => {
    const [a, b] = edge.from === node ? edge.points : [...edge.points].reverse();
    const length = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    return { x: (b.x - a.x) / length, z: (b.z - a.z) / length };
  };
  const partner = new Map();
  for (const [key, list] of incident) {
    const node = key.slice(2);
    const pairs = [];
    list.forEach((a, i) =>
      list.slice(i + 1).forEach((b) => {
        const u = away(a, node);
        const v = away(b, node);
        const straight = -(u.x * v.x + u.z * v.z);
        if (list.length > 2 && straight < 0.5) return;
        const same = a.edge.class === b.edge.class ? 0.6 : 0;
        const rank = Math.min(RANK[a.edge.class], RANK[b.edge.class]);
        pairs.push({ a, b, score: straight + same + rank * 0.05 });
      }),
    );
    pairs.sort((p, q) => q.score - p.score);
    const taken = new Set();
    for (const { a, b } of pairs) {
      if (a === b || taken.has(a) || taken.has(b)) continue;
      taken.add(a).add(b);
      partner.set(`${a.edge.id}|${node}`, b);
      partner.set(`${b.edge.id}|${node}`, a);
    }
  }
  /** Side streets stay level with the street they join until this far past its edge. */
  const LEVEL_PAST_KERB = 1;
  const widestAt = (node, item) => {
    const arms = incident.get(`d|${node}`);
    if (!arms || arms.length < 3) return 0;
    return arms.reduce(
      (most, other) =>
        other === item || other.half < item.half ? most : Math.max(most, other.half),
      0,
    );
  };
  const routes = [];
  const seen = new Set();
  for (const seed of active) {
    if (seen.has(seed)) continue;
    seen.add(seed);
    const chain = [{ item: seed, flip: false }];
    for (const forward of [true, false]) {
      for (;;) {
        const tail = forward ? chain.at(-1) : chain[0];
        const node = tail.flip === forward ? tail.item.edge.from : tail.item.edge.to;
        const next = partner.get(`${tail.item.edge.id}|${node}`);
        if (!next || seen.has(next)) break;
        seen.add(next);
        const link = {
          item: next,
          flip: forward ? next.edge.from !== node : next.edge.to !== node,
        };
        if (forward) chain.push(link);
        else chain.unshift(link);
      }
    }
    routes.push(createRoute(chain));
  }
  function createRoute(chain) {
    const points = [];
    let travelled = 0;
    const nodeOf = ({ item, flip }, end) =>
      (end === "start") !== flip ? item.edge.from : item.edge.to;
    chain.forEach((link, position) => {
      const { item, flip } = link;
      const [a, b] = flip ? [...item.edge.points].reverse() : item.edge.points;
      const length = Math.hypot(b.x - a.x, b.z - a.z);
      const parts = Math.max(1, Math.ceil(length / STEP));
      link.first = Math.max(0, points.length - 1);
      const stops = Array.from({ length: parts + 1 }, (_, part) => part / parts);
      // A point where the street leaves the wider carriageway it joins.
      for (const end of ["start", "end"]) {
        const widest = isFoot(item.edge) ? 0 : widestAt(nodeOf(link, end), item);
        if (!widest) continue;
        const edge = widest + LEVEL_PAST_KERB;
        const at = end === "start" ? edge : length - edge;
        if (stops.every((t) => Math.abs(t * length - at) > 0.8) && at > 0 && at < length)
          stops.push(at / length);
      }
      stops.sort((p, q) => p - q);
      for (const t of position ? stops.slice(1) : stops) {
        points.push({
          x: a.x + (b.x - a.x) * t,
          z: a.z + (b.z - a.z) * t,
          source: a.y + (b.y - a.y) * t,
          s: travelled + length * t,
          item,
          node: t === 0 ? nodeOf(link, "start") : t === 1 ? nodeOf(link, "end") : undefined,
        });
      }
      travelled += length;
      link.last = points.length - 1;
    });
    const metres = {};
    for (const { item } of chain) {
      const [a, b] = item.edge.points;
      metres[item.edge.class] = (metres[item.edge.class] ?? 0) + Math.hypot(b.x - a.x, b.z - a.z);
    }
    const kind = Object.keys(metres).sort((a, b) => metres[b] - metres[a])[0];
    const foot = isFoot(chain[0].item.edge);
    return { chain, points, kind, foot, length: travelled, y: new Float64Array(points.length) };
  }
  routes.sort((a, b) => RANK[b.kind] - RANK[a.kind] || b.length - a.length);

  // --- Where one road passes over another -----------------------------------------------------
  const crossings = findCrossings(routes);
  for (const route of routes) {
    route.trust = new Float64Array(route.points.length).fill(1);
    route.aim = route.points.map(({ x, z, source, item }) => {
      const ground = heightOn(raw, x, z);
      // A deck far above a valley or the river carries a usable height of its own.
      return item.deck && source - ground > 12 ? source : ground;
    });
    let deckAt = -Infinity;
    const near = (i) => {
      const { s, item } = route.points[i];
      if (item.deck) deckAt = s;
      const gap = Math.abs(s - deckAt);
      if (item.edge.bridge) route.trust[i] = route.aim[i] === route.points[i].source ? 0.4 : 0.12;
      else if (gap < 70) route.trust[i] = Math.min(route.trust[i], 0.06 + 0.94 * (gap / 70) ** 2);
    };
    for (let i = 0; i < route.points.length; i += 1) near(i);
    deckAt = Infinity;
    for (let i = route.points.length - 1; i >= 0; i -= 1) near(i);
    route.force = new Map();
    // Across a span, aim for the line between its abutments. Left without a target,
    // the stiff curve would carry the slope of one bank far past the other.
    const { points, aim } = route;
    for (let start = 0; start < points.length - 1; start += 1) {
      if (!points[start + 1].item.edge.bridge) continue;
      let end = start + 1;
      while (end < points.length - 1 && points[end + 1].item.edge.bridge) end += 1;
      const at = (i) => heightOn(raw, points[i].x, points[i].z);
      const [from, to] = [at(start), at(end)];
      for (let i = start; i <= end; i += 1) {
        if (aim[i] === points[i].source && points[i].item.deck) continue;
        const t = (points[i].s - points[start].s) / (points[end].s - points[start].s || 1);
        aim[i] = from + (to - from) * t;
      }
      start = end - 1;
    }
  }
  // The surface model sees the deck, so the road beneath reads too high there.
  for (const { lower, lowerAt } of crossings) {
    const at = lower.points[lowerAt].s;
    lower.points.forEach(({ s }, i) => {
      if (Math.abs(s - at) < 24) lower.trust[i] = Math.min(lower.trust[i], 0.05);
    });
  }

  // --- Solve every street together --------------------------------------------------------------
  // Unknowns are heights every 5 m; streets that meet share one. Each height is drawn to
  // the ground, each triple resists bending, streets side by side hold each other level,
  // and a crossing pushes its two roads apart until there is room beneath the deck.
  const roads = routes.filter(({ foot }) => !foot);
  const shared = new Map();
  let unknowns = 0;
  for (const route of roads)
    route.index = Int32Array.from(route.points, ({ node }) => {
      const known = node && shared.get(node);
      if (known !== undefined) return known;
      if (node) shared.set(node, unknowns);
      return unknowns++;
    });
  const settled = new Map();

  /** Bending terms for one route: [weight, p, q, r] around each inner point. */
  function bending({ points, kind, foot }) {
    const terms = new Float64Array(points.length * 4);
    for (let i = 1; i < points.length - 1; i += 1) {
      const a = Math.max(0.5, points[i].s - points[i - 1].s);
      const b = Math.max(0.5, points[i + 1].s - points[i].s);
      const { item } = points[i];
      const slip = !foot && item.half < 4 && RANK[kind] >= RANK.trunk;
      const stiff = slip ? 28 : STIFFNESS[item.edge.class];
      terms.set([stiff ** 4 / ((a + b) / 2), 1 / a, -1 / a - 1 / b, 1 / b], i * 4);
    }
    return terms;
  }
  const spanOf = ({ points }, i) =>
    (points[Math.min(points.length - 1, i + 1)].s - points[Math.max(0, i - 1)].s) / 2 + 0.01;

  /** Factors the five-band matrix of one route in place. */
  function factor(route, diagonal) {
    const n = route.points.length;
    const d0 = Float64Array.from(diagonal);
    const d1 = new Float64Array(n);
    const d2 = new Float64Array(n);
    for (let i = 1; i < n - 1; i += 1) {
      const [w, p, q, r] = route.bends.subarray(i * 4, i * 4 + 4);
      d0[i - 1] += w * p * p;
      d0[i] += w * q * q;
      d0[i + 1] += w * r * r;
      d1[i - 1] += w * p * q;
      d1[i] += w * q * r;
      d2[i - 1] += w * p * r;
    }
    for (let i = 0; i < n; i += 1) {
      if (i + 1 < n) {
        d0[i + 1] -= (d1[i] * d1[i]) / d0[i];
        if (i + 2 < n) d1[i + 1] -= (d1[i] * d2[i]) / d0[i];
      }
      if (i + 2 < n) d0[i + 2] -= (d2[i] * d2[i]) / d0[i];
    }
    return { d0, d1, d2 };
  }
  function backsolve({ d0, d1, d2 }, v) {
    const n = v.length;
    for (let i = 0; i < n; i += 1) {
      if (i + 1 < n) v[i + 1] -= (d1[i] / d0[i]) * v[i];
      if (i + 2 < n) v[i + 2] -= (d2[i] / d0[i]) * v[i];
    }
    for (let i = n - 1; i >= 0; i -= 1) {
      let value = v[i];
      if (i + 1 < n) value -= d1[i] * v[i + 1];
      if (i + 2 < n) value -= d2[i] * v[i + 2];
      v[i] = value / d0[i];
    }
    return v;
  }

  const pull = new Float64Array(unknowns);
  const load = new Float64Array(unknowns);
  const matrix = createSystem(unknowns);
  for (const route of roads) {
    const { index } = route;
    index.forEach((at, i) => {
      const weight = route.trust[i] * spanOf(route, i);
      pull[at] += weight;
      load[at] += weight * route.aim[i];
    });
    const bends = bending(route);
    for (let i = 1; i < index.length - 1; i += 1) {
      const [w, p, q, r] = bends.subarray(i * 4, i * 4 + 4);
      const [before, here, after] = [index[i - 1], index[i], index[i + 1]];
      pull[before] += w * p * p;
      pull[here] += w * q * q;
      pull[after] += w * r * r;
      matrix.add(before, here, w * p * q);
      matrix.add(here, after, w * q * r);
      matrix.add(before, after, w * p * r);
    }
  }
  const springs = findNeighbours(roads);
  for (const { a, b, w } of springs) {
    pull[a] += w;
    pull[b] += w;
    matrix.add(a, b, -w);
  }
  let level = 0;
  for (const { at, from, to, t, w } of findMouths(roads)) {
    level += 1;
    pull[at] += w;
    pull[from] += w * (1 - t) ** 2;
    pull[to] += w * t ** 2;
    matrix.add(at, from, -w * (1 - t));
    matrix.add(at, to, -w * t);
    if (t > 0 && t < 1) matrix.add(from, to, w * t * (1 - t));
  }
  console.log(`${level} points of side streets lie level with the street they join`);
  const clear = crossings.filter(({ upper, lower }) => !upper.foot && !lower.foot);
  for (const crossing of clear) {
    crossing.up = crossing.upper.index[crossing.upperAt];
    crossing.down = crossing.lower.index[crossing.lowerAt];
    matrix.add(crossing.up, crossing.down, 0);
  }
  console.log(`${unknowns} heights, ${springs.length} springs, ${matrix.order()} factor entries`);
  const HOLD = 2000;
  let y;
  let pressed = [];
  for (let round = 0; round < 20; round += 1) {
    const goal = Float64Array.from(load);
    const diagonal = Float64Array.from(pull);
    const extra = new Map();
    for (const { up, down } of pressed) {
      goal[up] += HOLD * HEADROOM;
      goal[down] -= HOLD * HEADROOM;
      diagonal[up] += HOLD;
      diagonal[down] += HOLD;
      extra.set(matrix.key(up, down), (extra.get(matrix.key(up, down)) ?? 0) - HOLD);
    }
    y = matrix.solve(diagonal, extra, goal);
    const wanted = clear.filter(({ up, down }) => y[down] + HEADROOM - y[up] > 0);
    const same = wanted.length === pressed.length && wanted.every((one, i) => one === pressed[i]);
    const worst = Math.max(0, ...clear.map(({ up, down }) => y[down] + HEADROOM - y[up]));
    console.log(
      `Round ${round}: ${wanted.length} of ${clear.length} road crossings hold their decks up, worst shortfall ${worst.toFixed(2)} m`,
    );
    if (same) break;
    pressed = wanted;
  }
  for (const { up, down, upper, upperAt, lower, lowerAt } of clear) {
    const short = y[down] + HEADROOM - y[up];
    if (short < 0.5) continue;
    const [a, b] = [upper.points[upperAt], lower.points[lowerAt]];
    console.log(
      `  ${short.toFixed(1)} m short at ${a.x.toFixed(0)},${a.z.toFixed(0)}: ${a.item.edge.id} (layer ${a.item.edge.layer}) over ${b.item.edge.id} (layer ${b.item.edge.layer}${b.item.edge.bridge ? ", bridge" : ""})`,
    );
  }
  for (const route of roads) {
    route.y = Float64Array.from(route.index, (at) => y[at]);
    route.points.forEach(({ node }, i) => node && settled.set(`d|${node}`, route.y[i]));
  }

  /**
   * Where a street joins a wider one, its first metres lie on that carriageway. Left to its
   * own slope it would stand across the lanes like a wedge.
   */
  function findMouths(list) {
    const meetings = new Map();
    for (const route of list)
      route.points.forEach(({ node, item }, i) => {
        if (!node) return;
        const half = Math.max(item.half, route.points[i + 1]?.item.half ?? 0);
        const entry = { route, i, half, through: i > 0 && i < route.points.length - 1 };
        const found = meetings.get(node);
        if (found) found.push(entry);
        else meetings.set(node, [entry]);
      });
    const out = [];
    for (const all of meetings.values()) {
      if (all.length < 2) continue;
      const order = ({ route, half, through }) =>
        (through ? 100 : 0) + RANK[route.kind] + half / 10;
      const [main, ...sides] = all.sort((a, b) => order(b) - order(a));
      for (const side of sides)
        for (const way of [-1, 1])
          for (let i = side.i + way; side.route.points[i]; i += way) {
            const point = side.route.points[i];
            if (side.route.points[Math.max(i, i - way)].item.edge.bridge) break;
            let best = { gap: Infinity };
            for (let j = Math.max(1, main.i - 8); j < main.route.points.length; j += 1) {
              if (j > main.i + 8) break;
              const [a, b] = [main.route.points[j - 1], main.route.points[j]];
              if (b.item.edge.bridge) continue;
              const [dx, dz] = [b.x - a.x, b.z - a.z];
              const along =
                ((point.x - a.x) * dx + (point.z - a.z) * dz) / (dx * dx + dz * dz || 1);
              const t = Math.min(1, Math.max(0, along));
              const gap = Math.hypot(a.x + dx * t - point.x, a.z + dz * t - point.z) - b.item.half;
              if (gap < best.gap) best = { gap, t, j };
            }
            const past = Math.max(0, best.gap - LEVEL_PAST_KERB - 0.1) / point.item.half;
            if (!(past < 1)) break;
            const { t, j } = best;
            const { index } = main.route;
            const at = side.route.index[i];
            if (at === index[j] || at === index[j - 1]) continue;
            out.push({ at, from: index[j - 1], to: index[j], t, w: 400 * (1 - past) ** 2 });
          }
    }
    return out;
  }

  /** Streets side by side with no more than a verge between them share the ground there. */
  function findNeighbours(list) {
    const CELL = 20;
    const cells = new Map();
    list.forEach((route, r) =>
      route.points.forEach((p, i) => {
        if (p.item.deck) return;
        const key = Math.floor(p.x / CELL) * 65536 + Math.floor(p.z / CELL);
        const entry = { route, r, i, p };
        const found = cells.get(key);
        if (found) found.push(entry);
        else cells.set(key, [entry]);
      }),
    );
    const out = [];
    for (const bucket of [...cells.values()])
      for (const { route, r, i, p } of bucket) {
        const nearest = new Map();
        for (let dx = -1; dx <= 1; dx += 1)
          for (let dz = -1; dz <= 1; dz += 1)
            for (const other of cells.get(
              (Math.floor(p.x / CELL) + dx) * 65536 + Math.floor(p.z / CELL) + dz,
            ) ?? []) {
              if (other.r <= r) continue;
              const gap =
                Math.hypot(other.p.x - p.x, other.p.z - p.z) - p.item.half - other.p.item.half;
              if (gap < 7 && gap < (nearest.get(other.r)?.gap ?? Infinity))
                nearest.set(other.r, { gap, at: other.route.index[other.i] });
            }
        for (const { gap, at } of nearest.values())
          if (at !== route.index[i])
            out.push({ a: route.index[i], b: at, w: 6 * (1 - Math.max(0, gap) / 7) });
      }
    return out;
  }

  /** Footbridges come last: they climb from the finished ground over the finished roads. */
  function solveFoot(route) {
    const { points, aim, trust } = route;
    route.bends ??= bending(route);
    const diagonal = new Float64Array(points.length);
    route.y = new Float64Array(points.length);
    points.forEach(({ node }, i) => {
      let weight = trust[i] * spanOf(route, i);
      let value = weight * aim[i];
      const end = node && groundNode(node);
      if (end !== undefined && !route.force.has(i)) {
        weight += 1e7;
        value += 1e7 * end;
      }
      if (route.force.has(i)) {
        weight += 1e4;
        value += 1e4 * route.force.get(i);
      }
      diagonal[i] = weight;
      route.y[i] = value;
    });
    backsolve(factor(route, diagonal), route.y);
  }
  let graded = raw;
  const footNodes = new Map();
  for (const { edge, deck } of edges) {
    if (deck || !isFoot(edge)) continue;
    footNodes.set(edge.from, edge.points[0]);
    footNodes.set(edge.to, edge.points[1]);
  }
  const groundNode = (node) => {
    const at = footNodes.get(node);
    if (at) return heightOn(graded, at.x, at.z);
    return settled.get(`d|${node}`);
  };

  // --- Cut and fill the ground ----------------------------------------------------------------
  graded = gradeGround();
  // A 5 m lattice cannot drop from an abutment to the road beneath it. Where the ground
  // ends up well below a street, that piece carries its own surface, like a ramp.
  const pieces = new Map();
  for (const item of edges) if (!item.deck && !isFoot(item.edge)) pieces.set(item.edge.id, item);
  let carried = 0;
  for (let round = 0; round < 4; round += 1) {
    const found = new Set();
    for (const route of roads)
      for (const { item, first, last } of route.chain) {
        if (item.deck) continue;
        for (let i = first; i <= last && !found.has(item); i += 1) {
          const { x, z } = route.points[i];
          const [a, b] = [
            route.points[Math.max(0, i - 1)],
            route.points[Math.min(route.points.length - 1, i + 1)],
          ];
          const length = Math.hypot(b.x - a.x, b.z - a.z) || 1;
          for (const side of [-0.95, -0.5, 0, 0.5, 0.95]) {
            const reach = (item.half * side) / length;
            const ground = heightOn(graded, x - (b.z - a.z) * reach, z + (b.x - a.x) * reach);
            if (route.y[i] - ground > 0.45) found.add(item);
          }
        }
      }
    for (const item of [...found]) {
      // Both halves of a piece that a tile line cuts go together.
      const [, base, half] = /^(.*)\.(\d+)$/u.exec(item.edge.id) ?? [];
      for (const step of [-1, 1]) {
        const other = base && pieces.get(`${base}.${Number(half) + step}`);
        if (other && !other.deck) found.add(other);
      }
    }
    for (const item of found) item.deck = item.carried = true;
    carried += found.size;
    if (!found.size) break;
    graded = gradeGround();
  }
  console.log(`${carried} street pieces stand on their own ramps`);
  const footbridges = routes.filter(({ foot }) => foot);
  for (const { upper, upperAt, lower, lowerAt } of crossings) {
    if (!upper.foot) continue;
    const level =
      lower.y[lowerAt] || heightOn(graded, upper.points[upperAt].x, upper.points[upperAt].z);
    upper.floors ??= [];
    upper.floors.push([upperAt, level + HEADROOM - 0.8]);
  }
  function liftFootbridge(route) {
    solveFoot(route);
    for (let round = 0; round < 3 && route.floors; round += 1) {
      for (const [at, floor] of route.floors)
        if (route.y[at] < floor) route.force.set(at, Math.max(route.force.get(at) ?? floor, floor));
      solveFoot(route);
    }
  }
  for (const route of footbridges) liftFootbridge(route);
  const landings = new Map();
  for (const route of footbridges)
    route.points.forEach(({ node }, i) => {
      if (!node || groundNode(node) !== undefined) return;
      const arms = landings.get(node) ?? [];
      arms.push({ route, i });
      landings.set(node, arms);
    });
  const regrade = new Set();
  for (const arms of landings.values()) {
    if (arms.length < 2) continue;
    const level = Math.max(...arms.map(({ route, i }) => route.y[i]));
    for (const { route, i } of arms) {
      route.force.set(i, level);
      regrade.add(route);
    }
  }
  for (const route of regrade) liftFootbridge(route);
  function gradeGround() {
    const total = new Float64Array(raw.length);
    const sum = new Float64Array(raw.length);
    const reach = new Float32Array(raw.length).fill(Infinity);
    /** The same, counting only roads that lie on the ground. */
    const nearest = new Float32Array(raw.length).fill(Infinity);
    const bestGap = new Float32Array(raw.length);
    const bestDistance = new Float32Array(raw.length);
    const level = new Float32Array(raw.length);
    const share = new Float32Array(raw.length);
    const stamp = new Int32Array(raw.length);
    let mark = 0;
    const visit = (a, b, radius, each) => {
      const c0 = Math.max(0, Math.ceil((Math.min(a.x, b.x) - radius - bounds.minX) / STEP));
      const c1 = Math.min(
        columns - 1,
        Math.floor((Math.max(a.x, b.x) + radius - bounds.minX) / STEP),
      );
      const r0 = Math.max(0, Math.ceil((Math.min(a.z, b.z) - radius - bounds.minZ) / STEP));
      const r1 = Math.min(rows - 1, Math.floor((Math.max(a.z, b.z) + radius - bounds.minZ) / STEP));
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const square = dx * dx + dz * dz || 1;
      for (let r = r0; r <= r1; r += 1)
        for (let c = c0; c <= c1; c += 1) {
          const x = bounds.minX + c * STEP;
          const z = bounds.minZ + r * STEP;
          const along = ((x - a.x) * dx + (z - a.z) * dz) / square;
          const t = Math.min(1, Math.max(0, along));
          const distance = Math.hypot(a.x + dx * t - x, a.z + dz * t - z);
          if (distance <= radius)
            each(r * columns + c, distance, t, Math.abs(along - t) * Math.sqrt(square));
        }
    };
    const SHOULDER = 22;
    for (const route of routes) {
      if (route.foot) continue;
      const weight =
        RANK[route.kind] >= RANK.trunk
          ? 8
          : RANK[route.kind] >= RANK.tertiary
            ? 4
            : route.kind === "service"
              ? 1
              : 2;
      // Short stretches, so both arms of a hairpin keep their own level.
      let from = 0;
      while (from < route.points.length - 1) {
        let to = from + 1;
        while (to < route.points.length - 1 && route.points[to].s - route.points[from].s < 120)
          to += 1;
        mark += 1;
        const touched = [];
        const beyondOf = new Map();
        for (let i = from; i < to; i += 1) {
          const a = route.points[i];
          const b = route.points[i + 1];
          if (b.item.edge.bridge) continue;
          const { half, deck, carried } = b.item;
          visit(a, b, half + BENCH + SHOULDER, (at, distance, t, beyond) => {
            const gap = Math.max(0, distance - half);
            if (stamp[at] !== mark) touched.push(at);
            else if (bestGap[at] < gap || (bestGap[at] === gap && bestDistance[at] <= distance))
              return;
            stamp[at] = mark;
            bestGap[at] = gap;
            bestDistance[at] = distance;
            level[at] = route.y[i] + (route.y[i + 1] - route.y[i]) * t;
            // A stretch cut from a longer street says little about the ground past its cut.
            const open =
              (i === from && from > 0 && t === 0) ||
              (i === to - 1 && to < route.points.length - 1 && t === 1);
            beyondOf.set(at, open ? beyond : 0);
            // A ramp carries its own surface, so ground roads beside it keep their level.
            share[at] = carried ? 0.4 : deck ? 0.02 : 1;
          });
        }
        for (const at of touched) {
          const gap = bestGap[at];
          const beyond = beyondOf.get(at);
          // A wheel near the kerb also rests on lattice points outside the carriageway.
          const shoulder =
            share[at] === 1 && (RANK[route.kind] >= RANK.tertiary || route.kind === "service")
              ? STEP / 2
              : 0;
          const w =
            (share[at] * weight) /
            ((Math.max(0, gap - shoulder) + 0.4) ** 2 * (1 + beyond * beyond));
          total[at] += w;
          sum[at] += w * level[at];
          reach[at] = Math.min(reach[at], gap);
          if (share[at] === 1) nearest[at] = Math.min(nearest[at], gap);
        }
        from = to;
      }
    }
    const out = Float32Array.from(raw);
    for (let at = 0; at < raw.length; at += 1) {
      if (!total[at] || Number.isNaN(raw[at])) continue;
      const road = sum[at] / total[at];
      // Level beside the road, then a bank that steepens until it meets the natural slope.
      const away = Math.max(0, reach[at] - BENCH);
      const bank = 0.1 * away + 0.035 * away * away;
      out[at] = Math.min(road + bank, Math.max(road - bank, raw[at]));
    }
    // Ground beneath a ramp may not stand above it either.
    for (const route of roads)
      for (let i = 1; i < route.points.length; i += 1) {
        const [a, b] = [route.points[i - 1], route.points[i]];
        if (!b.item.deck || b.item.edge.bridge) continue;
        visit(a, b, b.item.half + BENCH, (at, _distance, t) => {
          const level = route.y[i - 1] + (route.y[i] - route.y[i - 1]) * t;
          if (nearest[at] > 1 && out[at] > level) out[at] = level;
        });
      }
    // Ground under a deck stays below it, down to a crawl space at the abutments.
    for (const route of roads) {
      let start = 0;
      while (start < route.points.length - 1) {
        if (!route.points[start + 1].item.edge.bridge) {
          start += 1;
          continue;
        }
        let end = start + 1;
        while (end < route.points.length - 1 && route.points[end + 1].item.edge.bridge) end += 1;
        for (let i = start; i < end; i += 1) {
          const a = route.points[i];
          const b = route.points[i + 1];
          visit(a, b, b.item.half + BENCH, (at, _distance, t) => {
            const s = a.s + (b.s - a.s) * t;
            const inset = Math.min(s - route.points[start].s, route.points[end].s - s);
            const deck = route.y[i] + (route.y[i + 1] - route.y[i]) * t;
            const roof = deck - Math.min(1.4, 0.1 + inset * 0.16);
            // A road on the ground beside or below keeps its own level.
            if (nearest[at] <= 1 && out[at] < deck + 1) return;
            if (out[at] > roof) out[at] = roof;
          });
        }
        start = end;
      }
    }
    return out;
  }
  for (const spot of (process.env.SPOTS ?? "").split(";").filter(Boolean)) {
    const [x, z] = spot.split(",").map(Number);
    const near = [];
    for (const route of routes) {
      let best = Infinity,
        at = 0;
      route.points.forEach((p, i) => {
        const d = Math.hypot(p.x - x, p.z - z);
        if (d < best) {
          best = d;
          at = i;
        }
      });
      if (best < 15) near.push([route, at, best]);
    }
    for (const [route, at, best] of near) {
      console.log(
        `== ${spot} ${route.points[at].item.edge.id} ${route.kind} ${best.toFixed(0)} m away, order ${routes.indexOf(route)}`,
      );
      const from = route.points[at].s;
      route.points.forEach((p, i) => {
        if (Math.abs(p.s - from) > 180 || (i % 3 && !p.node && !route.force.has(i))) return;
        console.log(
          `  ${p.s.toFixed(0)} ${p.item.edge.bridge ? "B" : p.item.deck ? "R" : "."} raw ${heightOn(raw, p.x, p.z).toFixed(1)} src ${p.source.toFixed(1)} aim ${route.aim[i].toFixed(1)} t ${route.trust[i].toFixed(2)} y ${route.y[i].toFixed(1)}${route.force.has(i) ? ` F ${route.force.get(i).toFixed(1)}` : ""}${p.node ? ` N ${settled.get(`${route.foot ? "f" : "d"}|${p.node}`)?.toFixed(1)}` : ""}`,
        );
      });
    }
  }
  // --- Report and write -----------------------------------------------------------------------
  let moved = 0;
  let deepest = 0;
  let highest = 0;
  const histogram = [0, 0, 0, 0, 0];
  for (let i = 0; i < raw.length; i += 1) {
    const change = graded[i] - raw[i];
    if (!(Math.abs(change) > 0.005)) continue;
    moved += 1;
    deepest = Math.min(deepest, change);
    highest = Math.max(highest, change);
    histogram[Math.min(4, Math.floor(Math.log2(Math.abs(change) * 4 + 1)))] += 1;
  }
  console.log(
    `Moved ${moved} of ${raw.length} ground samples: cut to ${deepest.toFixed(1)} m, fill to ${highest.toFixed(1)} m; under 0.25/0.75/1.75/3.75/more m: ${histogram.join(" ")}`,
  );
  const extremes = [];
  for (let i = 0; i < raw.length; i += 1) {
    const change = graded[i] - raw[i];
    if (Math.abs(change) > 5)
      extremes.push([
        change,
        bounds.minX + (i % columns) * STEP,
        bounds.minZ + Math.floor(i / columns) * STEP,
      ]);
  }
  extremes.sort((a, b) => Math.abs(b[0]) - Math.abs(a[0]));
  const shown = [];
  for (const [change, x, z] of extremes) {
    if (shown.length >= 25) break;
    if (shown.some((at) => Math.hypot(at.x - x, at.z - z) < 150)) continue;
    shown.push({ x, z });
    let near = { gap: Infinity };
    for (const route of routes)
      route.points.forEach((point, i) => {
        const gap = Math.hypot(point.x - x, point.z - z);
        if (gap < near.gap && !route.foot) near = { gap, route, point, i };
      });
    const { route, point, i } = near;
    console.log(
      `  ${change.toFixed(1)} m at ${x},${z}: ground ${raw[Math.round((z - bounds.minZ) / STEP) * columns + (x - bounds.minX) / STEP].toFixed(1)}, ${point.item.edge.id} ${point.item.edge.class}${point.item.deck ? " deck" : ""} ${near.gap.toFixed(0)} m away, road ${route.y[i].toFixed(1)}, aim ${route.aim[i].toFixed(1)}, trust ${route.trust[i].toFixed(3)}, force ${route.force.get(i)?.toFixed(1)}, s ${point.s.toFixed(0)}/${route.length.toFixed(0)}`,
    );
  }
  console.log(`${extremes.length} samples moved more than 5 m`);
  const deckHeights = new Map();
  const deckEnds = new Map();
  for (const route of routes) {
    for (const { item, flip, first, last } of route.chain) {
      if (!item.deck) continue;
      const [from, to] = flip ? [last, first] : [first, last];
      const list = deckHeights.get(item.tile) ?? [];
      if (!list.length) deckHeights.set(item.tile, list);
      const via = bendsBetween(route, from, to);
      list.push({ road: item.order, from: route.y[from], to: route.y[to], via });
      const y = Math.round(route.y[from] * 100) / 100;
      const level = (height) => y + Math.round((height - route.y[from]) * 100) / 100;
      deckEnds.set(item, [
        y,
        level(route.y[to]),
        via.map((p) => ({ t: Math.round(p.t * 1000) / 1000, y: level(p.y) })),
      ]);
    }
  }
  const beyond = findCutJunctions();
  const beside = findStreetsBeside();

  /** The fewest points that keep a piece within a few centimetres of its curved profile. */
  function bendsBetween({ points, y }, from, to) {
    const way = from < to ? 1 : -1;
    const share = (i) => (points[i].s - points[from].s) / (points[to].s - points[from].s || 1);
    const kept = [];
    const split = (a, b) => {
      let worst = 0.03;
      let at;
      for (let i = a + way; i !== b && (b - i) * way > 0; i += way) {
        const t = (points[i].s - points[a].s) / (points[b].s - points[a].s);
        const off = Math.abs(y[a] + (y[b] - y[a]) * t - y[i]);
        if (off > worst) [worst, at] = [off, i];
      }
      if (at === undefined) return;
      split(a, at);
      kept.push({ t: share(at), y: y[at] });
      split(at, b);
    };
    split(from, to);
    return kept;
  }

  /** Lists, for every tile, the streets of other tiles near enough to colour its ground. */
  function findStreetsBeside() {
    const needs = new Map();
    const furthest = Math.max(...reachOf.values());
    const last = new Map();
    let total = 0;
    for (const { edge, tile, half } of edges) {
      if (edge.bridge || edge.points.length < 2) continue;
      const own = Math.max(half, roadHalfWidth(edge.class)) + roadSidewalkWidth(edge.class);
      // Unpaved paths leave the blocks around them green, so only their own edge counts.
      const most = own + (edge.class === "path" ? 1 : furthest);
      const [a, b] = [edge.points[0], edge.points.at(-1)];
      const range = (p, q) => [
        Math.floor((Math.min(p, q) - most) / 250),
        Math.floor((Math.max(p, q) + most) / 250),
      ];
      const [west, east] = range(a.x, b.x);
      const [north, south] = range(a.z, b.z);
      for (let column = west; column <= east; column += 1)
        for (let row = north; row <= south; row += 1) {
          const id = `${column},${row}`;
          const open = reachOf.get(id);
          if (id === tile || open === undefined) continue;
          const reach = own + (edge.class === "path" ? 1 : open);
          if (!crossesBox(a, b, column * 250 - reach, row * 250 - reach, 250 + reach * 2)) continue;
          const list = needs.get(id) ?? [];
          needs.set(id, list);
          // Pieces that follow one another along a street are kept as one line.
          const way = sourceWayOf(edge) ?? edge.id;
          const before = last.get(id);
          if (before?.id === way && before.lanes === edge.lanes && before.to === edge.from) {
            before.points.push(...edge.points.slice(1));
            before.to = edge.to;
            continue;
          }
          const run = { ...edge, id: way, points: [...edge.points] };
          list.push(run);
          last.set(id, run);
          total += 1;
        }
    }
    console.log(`${total} streets colour the ground of ${needs.size} tiles next to their own`);
    return needs;
  }

  /**
   * Streets are cut where they cross a tile line. Near a junction that leaves one tile
   * with the junction and its neighbour with a street that enters it, so neither could
   * shape it alone. Lists, for every tile that touches one, the pieces it is missing.
   */
  function findCutJunctions() {
    const REACH = 40;
    const level = new Map();
    for (const [{ edge }, ends] of deckEnds)
      [edge.from, edge.to].forEach((node, i) => level.set(node, ends[i]));
    const tileOf = new Map();
    const finished = edges.map((item) => {
      const { edge, tile } = item;
      const ends = deckEnds.get(item);
      const points = edge.points.map(({ x, z }, i) => ({
        x,
        z,
        y: ends?.[i] ?? level.get(i ? edge.to : edge.from) ?? heightOn(graded, x, z),
      }));
      const [a, b] = points;
      const between = ends?.[2].map(({ t, y }) => ({
        x: a.x + (b.x - a.x) * t,
        y,
        z: a.z + (b.z - a.z) * t,
      }));
      if (between) points.splice(1, 0, ...between);
      const next = { ...edge, points };
      if (ends && !edge.bridge && !isRamp(edge)) markRoadworksDeck(next);
      tileOf.set(next, tile);
      return next;
    });
    const unmarked = new Set(metadata.noLaneMarkings);
    const { junctions } = buildStreetNetwork(
      finished,
      (edge) => roadProfile(edge, mappedWidths.get(sourceWayOf(edge) ?? "")),
      (edge) => String(unmarked.has(sourceWayOf(edge))),
    );
    const incident = new Map();
    for (const edge of finished)
      for (const node of [edge.from, edge.to]) {
        const list = incident.get(node);
        if (list) list.push(edge);
        else incident.set(node, [edge]);
      }
    const needs = new Map();
    let shared = 0;
    for (const { arms, position } of junctions) {
      if (!arms.some(({ street }) => street.profile.hasKerbs)) continue;
      const touched = new Set([`${Math.floor(position.x / 250)},${Math.floor(position.z / 250)}`]);
      const pieces = new Set();
      for (const { street, end, trim } of arms) {
        let along = 0;
        for (const edge of end === "start" ? street.members : [...street.members].reverse()) {
          if (along > REACH) break;
          pieces.add(edge);
          if (along <= trim) touched.add(tileOf.get(edge));
          const [a, b] = [edge.points[0], edge.points.at(-1)];
          along += Math.hypot(b.x - a.x, b.z - a.z);
        }
      }
      if (touched.size < 2) continue;
      shared += 1;
      // Without a street's side turnings, a tile would take it to run straight on.
      for (const { from, to } of [...pieces])
        for (const node of [from, to]) for (const other of incident.get(node)) pieces.add(other);
      for (const id of touched) {
        const list = needs.get(id) ?? new Set();
        needs.set(id, list);
        for (const edge of pieces) if (tileOf.get(edge) !== id) list.add(edge);
      }
    }
    console.log(`${shared} junctions reach across a tile line into ${needs.size} tiles`);
    const extend = (tile, node, edge) => {
      const list = needs.get(tile) ?? new Set();
      needs.set(tile, list);
      let along = 0;
      const seen = new Set();
      while (!seen.has(edge)) {
        seen.add(edge);
        if (tileOf.get(edge) !== tile) list.add(edge);
        const a = edge.points[0];
        const b = edge.points.at(-1);
        along += Math.hypot(b.x - a.x, b.z - a.z);
        if (along >= REACH) break;
        node = edge.from === node ? edge.to : edge.from;
        const other = incident.get(node).filter((item) => item !== edge && !isFoot(item));
        if (other.length !== 1) {
          for (const arm of other) if (tileOf.get(arm) !== tile) list.add(arm);
          break;
        }
        edge = other[0];
      }
    };
    const pending = new Set();
    for (const [node, pair] of incident) {
      if (pair.length !== 2 || !node.startsWith("seam:")) continue;
      const [a, b] = pair;
      const left = tileOf.get(a);
      const right = tileOf.get(b);
      if (left === right || isFoot(a)) continue;
      const short = ({ points }) =>
        Math.hypot(points[0].x - points.at(-1).x, points[0].z - points.at(-1).z) < STEP;
      if (
        short(a) ||
        short(b) ||
        isDeck(a) ||
        isDeck(b) ||
        isRoadworksDeck(a) ||
        isRoadworksDeck(b)
      ) {
        extend(left, node, b);
        extend(right, node, a);
      } else pending.add(node);
    }
    let previous;
    do {
      previous = pending.size;
      for (const node of pending) {
        const [a, b] = incident.get(node);
        const left = tileOf.get(a);
        const right = tileOf.get(b);
        if (!needs.get(left)?.has(b) && !needs.get(right)?.has(a)) continue;
        extend(left, node, b);
        extend(right, node, a);
        pending.delete(node);
      }
    } while (pending.size < previous);
    return needs;
  }
  const tiles = manifest.chunks.map(({ id, bounds: b }) => {
    const c0 = Math.round((b.minX - bounds.minX) / STEP);
    const r0 = Math.round((b.minZ - bounds.minZ) / STEP);
    const size = Math.round((b.maxX - b.minX) / STEP) + 1;
    const changes = new Int16Array(size * size);
    for (let r = 0; r < size; r += 1)
      for (let c = 0; c < size; c += 1) {
        const at = (r0 + r) * columns + c0 + c;
        const change = graded[at] - raw[at];
        changes[r * size + c] = Number.isNaN(change) ? 0 : Math.round(change * 100);
      }
    return {
      ...{ id, changes, decks: deckHeights.get(id) ?? [] },
      ...{ beyond: [...(beyond.get(id) ?? [])], beside: beside.get(id) },
    };
  });
  const packed = gzipSync(encodeRoadworks(tiles), { level: 9 });
  console.log(`${tiles.length} tiles, ${(packed.length / 1e6).toFixed(2)} MB`);
  if (!args["dry-run"]) {
    const output = join(args.world, "roadworks.bin");
    writeFileSync(`${output}.tmp`, packed);
    renameSync(`${output}.tmp`, output);
    const regions = Map.groupBy(tiles, ({ id }) =>
      id
        .split(",")
        .map((at) => Math.floor(Number(at) / REGION_TILES))
        .join(","),
    );
    const folder = join(args.world, "roadworks");
    rmSync(folder, { recursive: true, force: true });
    mkdirSync(folder);
    for (const [region, members] of regions)
      writeFileSync(
        join(folder, `${region}.bin`),
        gzipSync(encodeRoadworks(members), { level: 9 }),
      );
    writeFileSync(
      join(folder, "index.json"),
      JSON.stringify({ version: 1, side: REGION_TILES, regions: [...regions.keys()] }),
    );
    console.log(`Wrote ${output} and ${regions.size} regions in ${folder}`);
  }
} finally {
  await server.close();
}

/** True when a straight piece passes through a square given by its corner and side. */
function crossesBox(a, b, x, z, side) {
  let [enter, leave] = [0, 1];
  for (const [from, to, low] of [
    [a.x, b.x, x],
    [a.z, b.z, z],
  ]) {
    if (from === to) {
      if (from < low || from > low + side) return false;
      continue;
    }
    const [t0, t1] = [(low - from) / (to - from), (low + side - from) / (to - from)];
    enter = Math.max(enter, Math.min(t0, t1));
    leave = Math.min(leave, Math.max(t0, t1));
  }
  return enter <= leave;
}

function findCrossings(routes) {
  const CELL = 40;
  const cells = new Map();
  const visit = (a, b, each) => {
    for (
      let x = Math.floor(Math.min(a.x, b.x) / CELL);
      x <= Math.floor(Math.max(a.x, b.x) / CELL);
      x += 1
    )
      for (
        let z = Math.floor(Math.min(a.z, b.z) / CELL);
        z <= Math.floor(Math.max(a.z, b.z) / CELL);
        z += 1
      )
        each(x * 65536 + z);
  };
  for (const route of routes)
    for (let i = 1; i < route.points.length; i += 1) {
      if (route.foot && !route.points[i].item.edge.bridge) continue;
      visit(route.points[i - 1], route.points[i], (key) => {
        const list = cells.get(key);
        if (list) list.push([route, i]);
        else cells.set(key, [[route, i]]);
      });
    }
  const found = new Map();
  for (const upper of routes)
    for (let i = 1; i < upper.points.length; i += 1) {
      const top = upper.points[i].item.edge;
      if (!top.bridge) continue;
      const a = upper.points[i - 1];
      const b = upper.points[i];
      visit(a, b, (key) => {
        for (const [lower, k] of cells.get(key) ?? []) {
          const low = lower.points[k].item.edge;
          if (lower === upper && Math.abs(lower.points[k].s - b.s) < 60) continue;
          if (low.layer >= top.layer) continue;
          const c = lower.points[k - 1];
          const d = lower.points[k];
          const cross = (b.x - a.x) * (d.z - c.z) - (b.z - a.z) * (d.x - c.x);
          if (Math.abs(cross) < 1e-9) continue;
          const t = ((c.x - a.x) * (d.z - c.z) - (c.z - a.z) * (d.x - c.x)) / cross;
          const u = ((c.x - a.x) * (b.z - a.z) - (c.z - a.z) * (b.x - a.x)) / cross;
          if (t < 0 || t > 1 || u < 0 || u > 1) continue;
          found.set(`${top.id}|${low.id}`, {
            upper,
            upperAt: t < 0.5 ? i - 1 : i,
            lower,
            lowerAt: u < 0.5 ? k - 1 : k,
          });
        }
      });
    }
  return [...found.values()];
}

/** A sparse symmetric system, factored exactly in an order that keeps the factor small. */
function createSystem(n) {
  const entries = new Map();
  const key = (a, b) => (a < b ? a * n + b : b * n + a);
  let place;
  let start;
  let rows;
  let values;
  let keys;
  return {
    key,
    add(a, b, value) {
      if (a !== b) entries.set(key(a, b), (entries.get(key(a, b)) ?? 0) + value);
    },
    /** Eliminates the heights with the fewest neighbours first. */
    order() {
      const near = Array.from({ length: n }, () => new Set());
      for (const at of entries.keys()) {
        const a = Math.floor(at / n);
        const b = at % n;
        near[a].add(b);
        near[b].add(a);
      }
      const buckets = [];
      const queue = (v) => (buckets[near[v].size] ??= []).push(v);
      for (let v = 0; v < n; v += 1) queue(v);
      place = new Int32Array(n).fill(-1);
      let size = 0;
      for (let next = 0, degree = 0; next < n;) {
        const v = buckets[degree]?.pop();
        if (v === undefined) {
          degree += 1;
          continue;
        }
        if (place[v] >= 0 || near[v].size !== degree) continue;
        place[v] = next++;
        size += degree;
        const ring = [...near[v]];
        for (const u of ring) {
          near[u].delete(v);
          for (const w of ring) if (w !== u) near[u].add(w);
        }
        for (const u of ring) {
          queue(u);
          degree = Math.min(degree, near[u].size);
        }
        near[v].clear();
      }
      // Upper triangle by column, in the new order.
      const list = [...entries.keys()];
      start = new Int32Array(n + 1);
      const spot = (at) => {
        const a = place[Math.floor(at / n)];
        const b = place[at % n];
        return a < b ? [a, b] : [b, a];
      };
      for (const at of list) start[spot(at)[1] + 1] += 1;
      for (let i = 0; i < n; i += 1) start[i + 1] += start[i];
      const fill = Int32Array.from(start);
      rows = new Int32Array(list.length);
      values = new Float64Array(list.length);
      keys = new Float64Array(list.length);
      for (const at of list) {
        const [row, column] = spot(at);
        const put = fill[column]++;
        rows[put] = row;
        values[put] = entries.get(at);
        keys[put] = at;
      }
      return size;
    },
    /** Up-looking LDL: each row comes from a walk up the elimination tree. */
    solve(diagonal, extra, goal) {
      const parent = new Int32Array(n).fill(-1);
      const flag = new Int32Array(n).fill(-1);
      const count = new Int32Array(n);
      for (let k = 0; k < n; k += 1) {
        flag[k] = k;
        for (let p = start[k]; p < start[k + 1]; p += 1)
          for (let i = rows[p]; flag[i] !== k; i = parent[i]) {
            if (parent[i] < 0) parent[i] = k;
            count[i] += 1;
            flag[i] = k;
          }
      }
      const first = new Float64Array(n + 1);
      for (let i = 0; i < n; i += 1) first[i + 1] = first[i] + count[i];
      const below = new Int32Array(first[n]);
      const factor = new Float64Array(first[n]);
      const pivot = new Float64Array(n);
      const line = new Float64Array(n);
      const pattern = new Int32Array(n);
      count.fill(0);
      flag.fill(-1);
      const turned = new Float64Array(n);
      const x = new Float64Array(n);
      for (let v = 0; v < n; v += 1) {
        turned[place[v]] = diagonal[v] + 1e-9;
        x[place[v]] = goal[v];
      }
      for (let k = 0; k < n; k += 1) {
        let top = n;
        flag[k] = k;
        for (let p = start[k]; p < start[k + 1]; p += 1) {
          let i = rows[p];
          line[i] += values[p] + (extra.get(keys[p]) ?? 0);
          let length = 0;
          for (; flag[i] !== k; i = parent[i]) {
            pattern[length++] = i;
            flag[i] = k;
          }
          while (length > 0) pattern[--top] = pattern[--length];
        }
        let d = turned[k];
        for (; top < n; top += 1) {
          const i = pattern[top];
          const value = line[i];
          line[i] = 0;
          const end = first[i] + count[i];
          for (let p = first[i]; p < end; p += 1) line[below[p]] -= factor[p] * value;
          const share = value / pivot[i];
          d -= share * value;
          below[end] = k;
          factor[end] = share;
          count[i] += 1;
        }
        line[k] = 0;
        if (!(d > 0)) throw new Error(`The height system is not positive at ${k}: ${d}`);
        pivot[k] = d;
      }
      for (let i = 0; i < n; i += 1)
        for (let p = first[i]; p < first[i + 1]; p += 1) x[below[p]] -= factor[p] * x[i];
      for (let i = n - 1; i >= 0; i -= 1) {
        x[i] /= pivot[i];
        for (let p = first[i]; p < first[i + 1]; p += 1) x[i] -= factor[p] * x[below[p]];
      }
      return Float64Array.from(place, (at) => x[at]);
    },
  };
}
