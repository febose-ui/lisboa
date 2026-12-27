import * as THREE from "three";
import type { Vec2, Vec3 } from "../../../contracts";
import { geoToLocal } from "../../geo";
import { MeshKit, kitMesh, type KitMaterials } from "./kit";
import type { SculptSource } from "./sculpts";

/**
 * Ponte 25 de Abril — an original procedural model on the mapped alignment.
 *
 * The two carriageways are OpenStreetMap ways 10073105 (southbound) and
 * 22286596 (northbound), © OpenStreetMap contributors, ODbL 1.0. Their
 * shared vertices at 38.69399° N and 38.68500° N are the two tower axes; the
 * vertices at the suspension-span ends are the cable anchorages. Everything
 * else — towers, cables, truss, viaducts — is authored here.
 */
export const BRIDGE_OSM_WAYS = ["way/10073105", "way/22286596"] as const;

const SOUTHBOUND: readonly (readonly [number, number])[] = [
  [38.7083764, -9.1780079],
  [38.7080278, -9.1780708],
  [38.7076678, -9.1781924],
  [38.7074372, -9.1782976],
  [38.706782, -9.1785603],
  [38.7062884, -9.1787505],
  [38.7059363, -9.1788918],
  [38.7054867, -9.1790683],
  [38.7050756, -9.1792426],
  [38.7048398, -9.1793425],
  [38.7041776, -9.1795334],
  [38.7035194, -9.1796995],
  [38.702833, -9.1797873],
  [38.7021393, -9.1798044],
  [38.701453, -9.179742],
  [38.7007805, -9.179629],
  [38.7000889, -9.1794782],
  [38.6991682, -9.179263],
  [38.6982958, -9.1790661],
  [38.6939886, -9.1781403],
  [38.6849931, -9.176165],
  [38.6807133, -9.1752043],
  [38.6798419, -9.1750008],
  [38.679463, -9.1749038],
];
const NORTHBOUND: readonly (readonly [number, number])[] = [
  [38.6794808, -9.1747777],
  [38.6798588, -9.1748709],
  [38.6807306, -9.1750734],
  [38.6850123, -9.1760188],
  [38.6940063, -9.1780148],
  [38.6983118, -9.1789526],
  [38.6991856, -9.1791507],
  [38.700102, -9.1793657],
  [38.7008055, -9.1794998],
  [38.7014568, -9.1796248],
  [38.7021432, -9.1796804],
  [38.7028319, -9.1796701],
  [38.703517, -9.1795814],
  [38.7041595, -9.179417],
  [38.7048225, -9.1792233],
  [38.7054561, -9.1789463],
  [38.7060987, -9.1787068],
  [38.7067545, -9.1784439],
  [38.7074132, -9.1781782],
  [38.7076494, -9.1780756],
  [38.7080104, -9.1779584],
  [38.7083614, -9.1778915],
];

/** Mapped tower and anchorage vertices (mean of the two carriageways). */
export const BRIDGE_STATIONS = {
  northAnchorage: [38.6982958, -9.1790661],
  northTower: [38.69399745, -9.17807755],
  southTower: [38.6850027, -9.1760919],
  southAnchorage: [38.6807133, -9.1752043],
} as const;

/** Mean of the mapped abutment vertices. Older worlds lack the Almada tiles. */
export const BRIDGE_SOUTH_LIMIT_Z = 3118;
const LEGACY_LIMIT_Z = 3078;
export const DECK_HALF_WIDTH = 12;
export const TOWER_TOP_Y = 190;
/** Drop that keeps an anchorage's top platform under the carriageway, in metres. */
const ANCHORAGE_SINK = 7.2;
const SAMPLE_STEP = 8;

export interface BridgeAlignment {
  /** Deck centreline, every ~8 m, with the deck-top height in `y`. */
  readonly points: readonly Vec3[];
  /** Cumulative arc length at each point. */
  readonly stations: readonly number[];
  readonly northAnchorage: number;
  readonly northTower: number;
  readonly southTower: number;
  readonly southAnchorage: number;
  readonly length: number;
  heightAt(s: number): number;
  /** Centreline position and unit tangent at arc length `s`. */
  frame(s: number): { position: Vec3; tangent: Vec2; normal: Vec2 };
}

function project(points: readonly (readonly [number, number])[]) {
  return points.map(([lat, lon]) => geoToLocal(lat, lon));
}

function nearestOnPolyline(point: Vec2, line: readonly Vec2[]): Vec2 {
  let best = line[0]!;
  let bestD = Infinity;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!;
    const b = line[i]!;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const l2 = dx * dx + dz * dz || 1;
    const t = Math.min(1, Math.max(0, ((point.x - a.x) * dx + (point.z - a.z) * dz) / l2));
    const q = { x: a.x + dx * t, z: a.z + dz * t };
    const d = (q.x - point.x) ** 2 + (q.z - point.z) ** 2;
    if (d < bestD) {
      bestD = d;
      best = q;
    }
  }
  return best;
}

function resample(line: readonly Vec2[], step: number): Vec2[] {
  const out: Vec2[] = [line[0]!];
  let carry = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!;
    const b = line[i]!;
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    let d = step - carry;
    while (d <= length) {
      const t = d / length;
      out.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
      d += step;
    }
    carry = length - (d - step);
  }
  const last = line.at(-1)!;
  if (Math.hypot(out.at(-1)!.x - last.x, out.at(-1)!.z - last.z) > 0.5) out.push(last);
  return out;
}

/**
 * Builds the deck centreline from the two mapped carriageways and gives it a
 * height profile: 46.4 m where the A2 meets the Alcântara hillside, rising to
 * 64 m at the towers and 68 m at mid-span (about 70 m above the Tagus), then
 * climbing gently over the south viaduct to meet the Almada hillside (about
 * 72 m in the Copernicus DSM) at the abutment.
 */
export function bridgeAlignment(southEndY = 71.88, almada = true): BridgeAlignment {
  const south = project(SOUTHBOUND);
  const north = project(NORTHBOUND);
  const centre = resample(south, SAMPLE_STEP)
    .map((p) => {
      const q = nearestOnPolyline(p, north);
      return { x: (p.x + q.x) / 2, z: (p.z + q.z) / 2 };
    })
    .filter((p) => p.z <= (almada ? BRIDGE_SOUTH_LIMIT_Z : LEGACY_LIMIT_Z));
  const stations = [0];
  for (let i = 1; i < centre.length; i++) {
    stations.push(
      stations[i - 1]! +
        Math.hypot(centre[i]!.x - centre[i - 1]!.x, centre[i]!.z - centre[i - 1]!.z),
    );
  }
  const length = stations.at(-1)!;
  const stationOf = ([lat, lon]: readonly [number, number]) => {
    const target = geoToLocal(lat, lon);
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < centre.length; i++) {
      const d = (centre[i]!.x - target.x) ** 2 + (centre[i]!.z - target.z) ** 2;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    // Refine within the neighbouring segments.
    const a = centre[Math.max(0, best - 1)]!;
    const b = centre[Math.min(centre.length - 1, best + 1)]!;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const t = Math.min(
      1,
      Math.max(0, ((target.x - a.x) * dx + (target.z - a.z) * dz) / (dx * dx + dz * dz || 1)),
    );
    return stations[Math.max(0, best - 1)]! + t * Math.hypot(dx, dz);
  };
  const northAnchorage = stationOf(BRIDGE_STATIONS.northAnchorage);
  const northTower = stationOf(BRIDGE_STATIONS.northTower);
  const southTower = stationOf(BRIDGE_STATIONS.southTower);
  const southAnchorage = stationOf(BRIDGE_STATIONS.southAnchorage);
  const keys: [number, number][] = [
    [0, 46.4],
    [northAnchorage, 57],
    [northTower, 64],
    [southTower, 64],
    [southAnchorage, 66],
    [length, southEndY],
  ];
  const heightAt = (s: number) => {
    if (s >= northTower && s <= southTower) {
      const t = (s - northTower) / (southTower - northTower);
      return 64 + 4 * (1 - (2 * t - 1) ** 2);
    }
    for (let i = 1; i < keys.length; i++) {
      const [s0, y0] = keys[i - 1]!;
      const [s1, y1] = keys[i]!;
      if (s <= s1) {
        const t = s1 > s0 ? (s - s0) / (s1 - s0) : 0;
        const smooth = t * t * (3 - 2 * t);
        return y0 + (y1 - y0) * (0.35 * t + 0.65 * smooth);
      }
    }
    return keys.at(-1)![1];
  };
  const points = centre.map((p, i) => ({ x: p.x, y: heightAt(stations[i]!), z: p.z }));
  const frame = (s: number) => {
    const clamped = Math.min(length, Math.max(0, s));
    let i = 1;
    let end = stations.length - 1;
    while (i < end) {
      const middle = (i + end) >>> 1;
      if (stations[middle]! < clamped) i = middle + 1;
      else end = middle;
    }
    const a = points[i - 1]!;
    const b = points[i]!;
    const segment = stations[i]! - stations[i - 1]! || 1;
    const t = (clamped - stations[i - 1]!) / segment;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const l = Math.hypot(dx, dz) || 1;
    return {
      position: { x: a.x + dx * t, y: heightAt(clamped), z: a.z + dz * t },
      tangent: { x: dx / l, z: dz / l },
      // Right-hand side when facing along the tangent (game +X east, +Z south).
      normal: { x: -dz / l, z: dx / l },
    };
  };
  return {
    points,
    stations,
    northAnchorage,
    northTower,
    southTower,
    southAnchorage,
    length,
    heightAt,
    frame,
  };
}

const RED = "#c43d2d";
const RED_DARK = "#a33326";
const CONCRETE = "#a9a59b";
const CONCRETE_DARK = "#86827a";
const ASPHALT = "#2e3032";
const PAINT = "#e8e4d6";
const CABLE = "#b33a2c";

export interface BuiltBridge {
  readonly group: THREE.Group;
  /** Drivable deck surface (world space). */
  readonly deck: THREE.BufferGeometry;
  /** Parapets, median barrier and the south barrier (world space). */
  readonly walls: THREE.BufferGeometry;
  readonly alignment: BridgeAlignment;
  dispose(): void;
}

/** Cable height above the deck stations (suspension spans only). */
export function cableHeight(alignment: BridgeAlignment, s: number) {
  const { northAnchorage: na, northTower: nt, southTower: st, southAnchorage: sa } = alignment;
  const deckAt = (x: number) => alignment.heightAt(x) + 2.5;
  if (s <= nt) {
    const t = (s - na) / (nt - na);
    return deckAt(na) + (TOWER_TOP_Y - deckAt(na)) * t - 14 * 4 * t * (1 - t);
  }
  if (s <= st) {
    const t = (s - nt) / (st - nt);
    const low = alignment.heightAt((nt + st) / 2) + 3;
    return TOWER_TOP_Y - (TOWER_TOP_Y - low) * (1 - (2 * t - 1) ** 2);
  }
  const t = (s - st) / (sa - st);
  return TOWER_TOP_Y + (deckAt(sa) - TOWER_TOP_Y) * t - 14 * 4 * t * (1 - t);
}

interface BridgeOptions {
  southEndY?: number;
  almada?: boolean;
  detail?: "full" | "reduced";
  sculpts?: SculptSource;
}

export function buildBridge(materials: KitMaterials, options: BridgeOptions = {}): BuiltBridge {
  const stages = bridgeStages(materials, options);
  let stage = stages.next();
  while (!stage.done) stage = stages.next();
  return stage.value;
}

/** Bridge segments and panels assembled between two frames. */
const STAGE_LENGTH = 60;

/** The whole crossing is 3.2 km of steel. Build it over several frames when it
 * first comes into view, long before anyone can reach it. */
export function* bridgeStages(
  materials: KitMaterials,
  options: BridgeOptions = {},
): Generator<undefined, BuiltBridge> {
  let finished = false;
  try {
    const bridge = yield* assemble(materials, options);
    finished = true;
    return bridge;
  } finally {
    if (!finished) options.sculpts?.dispose();
  }
}

function* assemble(
  materials: KitMaterials,
  options: BridgeOptions,
): Generator<undefined, BuiltBridge> {
  const alignment = bridgeAlignment(
    options.southEndY ?? (options.almada === false ? 69.4 : 71.88),
    options.almada,
  );
  const full = options.detail !== "reduced";
  const { sculpts } = options;
  const sculpted: THREE.Object3D[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  /** Places a sculpt's own origin on the deck line, facing along it. */
  const placement = (point: Vec3, yaw: number, stretch = 1) =>
    new THREE.Matrix4().compose(
      new THREE.Vector3(point.x, point.y, point.z),
      new THREE.Quaternion().setFromAxisAngle(up, yaw + Math.PI),
      new THREE.Vector3(1, 1, stretch),
    );
  const stand = (model: THREE.LOD, x: number, y: number, z: number, yaw: number) => {
    model.position.set(x, y, z);
    model.rotation.y = yaw + Math.PI;
    sculpted.push(model);
  };
  const steel = new MeshKit();
  const stone = new MeshKit();
  const road = new MeshKit();
  const deck = new MeshKit();
  const walls = new MeshKit();
  const at = (s: number, lateral: number, dy = 0) => {
    const f = alignment.frame(s);
    return new THREE.Vector3(
      f.position.x + f.normal.x * lateral,
      f.position.y + dy,
      f.position.z + f.normal.z * lateral,
    );
  };

  // Deck slab, markings, parapets and colliders.
  const { points, stations } = alignment;
  yield;
  for (let i = 1; i < points.length; i++) {
    if (i % STAGE_LENGTH === 0) yield;
    const s0 = stations[i - 1]!;
    const s1 = stations[i]!;
    const l0 = at(s0, -DECK_HALF_WIDTH);
    const r0 = at(s0, DECK_HALF_WIDTH);
    const l1 = at(s1, -DECK_HALF_WIDTH);
    const r1 = at(s1, DECK_HALF_WIDTH);
    road.quad(l0, l1, r1, r0, ASPHALT);
    deck.quad(l0, r0, r1, l1, ASPHALT);
    const down = (v: THREE.Vector3, d: number) => v.clone().setY(v.y - d);
    road.quad(down(l0, 0.9), down(l1, 0.9), l1, l0, CONCRETE_DARK);
    road.quad(r0, r1, down(r1, 0.9), down(r0, 0.9), CONCRETE_DARK);
    road.quad(down(r0, 0.9), down(r1, 0.9), down(l1, 0.9), down(l0, 0.9), CONCRETE_DARK);
    // Lane paint: edge lines, dashed lane lines, yellow median edge.
    for (const lateral of [-10.9, 10.9]) {
      road.quad(
        at(s0, lateral - 0.1, 0.03),
        at(s1, lateral - 0.1, 0.03),
        at(s1, lateral + 0.1, 0.03),
        at(s0, lateral + 0.1, 0.03),
        PAINT,
      );
    }
    if (i % 2 === 0) {
      for (const lateral of [-7.3, -3.8, 3.8, 7.3]) {
        road.quad(
          at(s0, lateral - 0.08, 0.03),
          at(s0 + 4, lateral - 0.08, 0.03),
          at(s0 + 4, lateral + 0.08, 0.03),
          at(s0, lateral + 0.08, 0.03),
          PAINT,
        );
      }
    }
    // Parapets (red steel rail on posts) and the concrete median.
    for (const lateral of [-DECK_HALF_WIDTH + 0.15, DECK_HALF_WIDTH - 0.15]) {
      steel.beam(at(s0, lateral, 1.05), at(s1, lateral, 1.05), 0.14, 0.12, RED);
      steel.beam(at(s0, lateral, 0.55), at(s1, lateral, 0.55), 0.1, 0.1, RED);
      if (full) steel.beam(at(s0, lateral, 0), at(s0, lateral, 1.1), 0.1, 0.1, RED_DARK);
      const sign = Math.sign(lateral);
      walls.quad(
        at(s0, lateral, 0),
        at(s1, lateral, 0),
        at(s1, lateral, 1.3),
        at(s0, lateral, 1.3),
        RED,
      );
      walls.quad(
        at(s1, lateral - sign * 0.01, 0),
        at(s0, lateral - sign * 0.01, 0),
        at(s0, lateral - sign * 0.01, 1.3),
        at(s1, lateral - sign * 0.01, 1.3),
        RED,
      );
    }
    road.box(
      (at(s0, 0).x + at(s1, 0).x) / 2,
      (at(s0, 0).y + at(s1, 0).y) / 2 + 0.4,
      (at(s0, 0).z + at(s1, 0).z) / 2,
      0.3,
      0.4,
      (s1 - s0) / 2 + 0.05,
      Math.atan2(at(s1, 0).x - at(s0, 0).x, at(s1, 0).z - at(s0, 0).z),
      "#b9b5aa",
    );
    walls.quad(at(s0, -0.2, 0), at(s1, -0.2, 0), at(s1, -0.2, 0.85), at(s0, -0.2, 0.85), CONCRETE);
    walls.quad(at(s1, 0.2, 0), at(s0, 0.2, 0), at(s0, 0.2, 0.85), at(s1, 0.2, 0.85), CONCRETE);
  }

  // Stiffening truss and the lower rail deck across the suspension spans.
  const panel = 11.2;
  const trussDepth = 10.5;
  const truss =
    sculpts?.has("ponte-truss-a") && sculpts.has("ponte-truss-b")
      ? { source: sculpts, a: [] as THREE.Matrix4[], b: [] as THREE.Matrix4[] }
      : undefined;
  for (
    let s = alignment.northAnchorage, index = 0;
    s < alignment.southAnchorage;
    s += panel, index++
  ) {
    if (index % STAGE_LENGTH === 0) yield;
    const s1 = Math.min(alignment.southAnchorage, s + panel);
    if (truss) {
      const { position, tangent } = alignment.frame((s + s1) / 2);
      const yaw = Math.atan2(tangent.x, tangent.z);
      truss[index % 2 ? "a" : "b"].push(placement(position, yaw, (s1 - s) / panel));
      continue;
    }
    for (const lateral of [-12.6, 12.6]) {
      const top0 = at(s, lateral, -0.6);
      const top1 = at(s1, lateral, -0.6);
      const bot0 = at(s, lateral, -0.6 - trussDepth);
      const bot1 = at(s1, lateral, -0.6 - trussDepth);
      steel.beam(top0, top1, 0.7, 0.9, RED);
      steel.beam(bot0, bot1, 0.7, 0.9, RED);
      steel.beam(top0, bot0, 0.5, 0.5, RED_DARK);
      if (full)
        steel.beam(
          Math.round(s / panel) % 2 ? top0 : bot0,
          Math.round(s / panel) % 2 ? bot1 : top1,
          0.4,
          0.4,
          RED,
        );
    }
    // Floor beams and lower deck (rail level).
    steel.beam(at(s, -12.6, -0.6 - trussDepth), at(s, 12.6, -0.6 - trussDepth), 0.6, 0.8, RED_DARK);
    road.quad(
      at(s, -9, -trussDepth + 0.2),
      at(s1, -9, -trussDepth + 0.2),
      at(s1, 9, -trussDepth + 0.2),
      at(s, 9, -trussDepth + 0.2),
      CONCRETE_DARK,
    );
    road.quad(
      at(s, 9, -trussDepth - 0.4),
      at(s1, 9, -trussDepth - 0.4),
      at(s1, -9, -trussDepth - 0.4),
      at(s, -9, -trussDepth - 0.4),
      CONCRETE_DARK,
    );
  }

  yield;
  if (truss) {
    // 3,000 triangles a panel: full lattice only for the spans right overhead.
    sculpted.push(
      ...truss.source.rows("ponte-truss-a", materials.paintwork, truss.a, 150),
      ...truss.source.rows("ponte-truss-b", materials.paintwork, truss.b, 150),
    );
  }

  // Concrete box girder and twin piers on the approach viaducts.
  const pierPlaces: THREE.Matrix4[] = [];
  const girder = (s0: number, s1: number) => {
    for (let s = s0; s < s1; s += SAMPLE_STEP) {
      const e = Math.min(s1, s + SAMPLE_STEP);
      const d = 4.2;
      stone.quad(
        at(s, -7, -0.9),
        at(e, -7, -0.9),
        at(e, -6, -0.9 - d),
        at(s, -6, -0.9 - d),
        CONCRETE,
      );
      stone.quad(at(s, 6, -0.9 - d), at(e, 6, -0.9 - d), at(e, 7, -0.9), at(s, 7, -0.9), CONCRETE);
      stone.quad(
        at(s, -6, -0.9 - d),
        at(e, -6, -0.9 - d),
        at(e, 6, -0.9 - d),
        at(s, 6, -0.9 - d),
        CONCRETE_DARK,
      );
    }
    const span = 62;
    for (let s = s0 + span / 2; s < s1 - 10; s += span) {
      const f = alignment.frame(s);
      const yaw = Math.atan2(f.tangent.x, f.tangent.z);
      if (sculpts?.has("ponte-pier")) {
        pierPlaces.push(placement(f.position, yaw));
        continue;
      }
      for (const lateral of [-4.2, 4.2]) {
        const p = at(s, lateral);
        const top = p.y - 5.1;
        const bottom = -8;
        stone.box(p.x, (top + bottom) / 2, p.z, 1.6, (top - bottom) / 2, 2.4, yaw, CONCRETE, 0.85);
      }
      const c = at(s, 0, -5.1);
      stone.box(c.x, c.y - 0.6, c.z, 7.5, 0.7, 2.2, yaw, CONCRETE_DARK);
    }
  };
  girder(0, alignment.northAnchorage);
  girder(alignment.southAnchorage, alignment.length);
  if (sculpts && pierPlaces.length)
    sculpted.push(...sculpts.rows("ponte-pier", materials.matte, pierPlaces, 400));

  yield;
  // Anchorage blocks where the cables are tied down.
  for (const s of [alignment.northAnchorage, alignment.southAnchorage]) {
    const f = alignment.frame(s);
    const yaw = Math.atan2(f.tangent.x, f.tangent.z);
    const p = at(s, 0);
    if (sculpts?.has("ponte-anchorage")) {
      // Its deck-level platform and rails reach 6.75 m above the origin.
      const model = sculpts.model("ponte-anchorage", materials.matte, 420);
      stand(model, p.x, p.y - ANCHORAGE_SINK, p.z, yaw);
    } else stone.box(p.x, p.y - 17.4, p.z, 19, 16, 14, yaw, CONCRETE, 0.92);
    // Cable sockets stand outside the carriageway, above the lowered anchorage.
    for (const lateral of [-13.8, 13.8]) {
      const socket = at(s, lateral);
      stone.box(socket.x, p.y + 0.65, socket.z, 1.55, 2.15, 2.4, yaw, CONCRETE, 0.78);
      steel.box(socket.x, p.y + 2.95, socket.z, 1.7, 0.24, 2.6, yaw, RED_DARK, 0.92);
    }
  }

  // Towers: two tapered legs, four portal beams, caisson pier.
  for (const s of [alignment.northTower, alignment.southTower]) {
    const f = alignment.frame(s);
    const yaw = Math.atan2(f.tangent.x, f.tangent.z);
    const centre = at(s, 0);
    if (sculpts?.has("ponte-tower")) {
      const model = sculpts.model("ponte-tower", materials.paintwork, 620);
      stand(model, centre.x, centre.y, centre.z, yaw);
      continue;
    }
    stone.box(centre.x, -4, centre.z, 24, 10, 9, yaw + Math.PI / 2, CONCRETE_DARK);
    stone.box(centre.x, 7.5, centre.z, 22, 1.5, 7.5, yaw + Math.PI / 2, CONCRETE);
    for (const lateral of [-13.8, 13.8]) {
      const p = at(s, lateral);
      steel.box(
        p.x,
        9 + (TOWER_TOP_Y - 9) / 2,
        p.z,
        2.4,
        (TOWER_TOP_Y - 9) / 2,
        3.4,
        yaw,
        RED,
        0.7,
      );
      // Saddle at the top carrying the main cable.
      steel.box(p.x, TOWER_TOP_Y + 1.6, p.z, 1.9, 1.6, 3.2, yaw, RED_DARK);
    }
    for (const y of [centre.y - 13, 103, 148, TOWER_TOP_Y - 3]) {
      const a = at(s, -13.8);
      const b = at(s, 13.8);
      steel.beam({ x: a.x, y, z: a.z }, { x: b.x, y, z: b.z }, 3.2, 4.2, RED);
    }
    if (full) {
      // X-bracing between the portals, as on the real towers.
      for (const [y0, y1] of [
        [centre.y + 8, 101],
        [105, 146],
        [150, TOWER_TOP_Y - 5],
      ] as const) {
        const a = at(s, -12.4);
        const b = at(s, 12.4);
        steel.beam({ x: a.x, y: y0, z: a.z }, { x: b.x, y: y1, z: b.z }, 1.2, 1.4, RED_DARK);
        steel.beam({ x: b.x, y: y0, z: b.z }, { x: a.x, y: y1, z: a.z }, 1.2, 1.4, RED_DARK);
      }
    }
  }

  // Main cables and hangers.
  const span = alignment.southAnchorage - alignment.northAnchorage;
  const segments = Math.ceil(span / (full ? 6 : 14));
  for (const lateral of [-13.8, 13.8]) {
    yield;
    let previous: THREE.Vector3 | undefined;
    for (let i = 0; i <= segments; i++) {
      const s = alignment.northAnchorage + (span * i) / segments;
      const p = at(s, lateral);
      p.y = cableHeight(alignment, s);
      if (previous) steel.beam(previous, p, 1.1, 1.1, CABLE);
      previous = p;
    }
    for (
      let s = alignment.northAnchorage + panel;
      s < alignment.southAnchorage - panel / 2;
      s += panel
    ) {
      if (Math.abs(s - alignment.northTower) < 4 || Math.abs(s - alignment.southTower) < 4)
        continue;
      const top = at(s, lateral);
      top.y = cableHeight(alignment, s);
      const bottom = at(s, lateral, -0.6);
      if (top.y - bottom.y > 1) steel.beam(bottom, top, 0.16, 0.16, CABLE);
    }
  }

  // Keep the end barrier only on legacy world packs without the A2 approach.
  if (options.almada === false) {
    const s = alignment.length;
    const f = alignment.frame(s - 40);
    const yaw = Math.atan2(f.tangent.x, f.tangent.z);
    const c = at(s - 40, 0, 6.5);
    steel.box(c.x, c.y, c.z, DECK_HALF_WIDTH + 1, 0.6, 4, yaw + Math.PI / 2, "#d8d2c4");
    for (const lateral of [-9, -3, 3, 9]) {
      const p = at(s - 40, lateral, 0);
      stone.box(p.x, p.y + 1.6, p.z, 0.9, 1.6, 2.2, yaw, "#d9d3c5");
      steel.beam(p.clone().setY(p.y + 3.2), p.clone().setY(c.y - 0.6), 0.35, 0.35, "#9da3a8");
    }
    for (let lateral = -DECK_HALF_WIDTH; lateral < DECK_HALF_WIDTH; lateral += 2) {
      const a = at(s - 1, lateral, 0);
      const b = at(s - 1, lateral + 1.8, 0);
      stone.box(
        (a.x + b.x) / 2,
        a.y + 0.5,
        (a.z + b.z) / 2,
        0.9,
        0.5,
        0.3,
        yaw + Math.PI / 2,
        lateral % 4 === 0 ? "#c9473a" : "#efeae0",
      );
    }
    const a = at(s - 1, -DECK_HALF_WIDTH, 0);
    const b = at(s - 1, DECK_HALF_WIDTH, 0);
    walls.quad(a, b, b.clone().setY(b.y + 1.3), a.clone().setY(a.y + 1.3), CONCRETE);
    walls.quad(b, a, a.clone().setY(a.y + 1.3), b.clone().setY(b.y + 1.3), CONCRETE);
  }

  const group = new THREE.Group();
  group.name = "ponte-25-de-abril";
  yield;
  const steelGeometry = steel.build();
  yield;
  const stoneGeometry = stone.build();
  const roadGeometry = road.build();
  yield;
  group.add(
    kitMesh(steelGeometry, materials.matte, "ponte:steel"),
    kitMesh(stoneGeometry, materials.matte, "ponte:concrete"),
    kitMesh(roadGeometry, materials.matte, "ponte:deck", false),
    ...sculpted,
  );
  const deckGeometry = deck.build();
  const wallGeometry = walls.build();
  return {
    group,
    deck: deckGeometry,
    walls: wallGeometry,
    alignment,
    dispose() {
      steelGeometry.dispose();
      stoneGeometry.dispose();
      roadGeometry.dispose();
      deckGeometry.dispose();
      wallGeometry.dispose();
      sculpts?.dispose();
    },
  };
}

/** True for chunk road edges that the bridge model replaces. */
export function isBridgeEdge(id: string) {
  return BRIDGE_OSM_WAYS.some((way) => id.startsWith(`${way}#`) || id.startsWith(`ramp:${way}:`));
}
