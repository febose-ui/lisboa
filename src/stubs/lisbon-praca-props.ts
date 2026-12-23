import * as THREE from "three";
import type {
  ChunkStreamer,
  GeoArea,
  RoadEdge,
  TerrainSampler,
  Vec2,
  VehicleType,
  WorldChunk,
} from "../contracts";
import { insideBuilding } from "../game/placement";
import { MeshKit } from "../world/landmarks/lisbon/kit";
import { pracaFacades } from "../world/landmarks/lisbon/footprint-models";
import { roadProfile } from "../world/roads/profile";
import { calcadaOverlayMaterial, markCalcada } from "../world/terrain/material";
import { pointInFootprint } from "../world/terrain/splat";
import { createVehicleVisual } from "../vehicles/visual";
import { vehicleSpec } from "../vehicles/specs";
import type { PracaProp } from "./lisbon-praca";
import type { PracaSeat } from "./lisbon-praca-life";
import { PRACA_TILES, pracaFurnitureProps } from "./lisbon-praca";
import { DOM_JOSE_STATUE } from "./lisbon-statue";

/**
 * The things that make Praça do Comércio look used: café terraces in front of
 * the arcades, a short row of market stalls, cars and taxis parked along the
 * kerbs round the square, and boats on the Tagus. Everything is original
 * low-poly geometry merged into a handful of draws.
 */

export interface StaticColliderHost {
  addStatic(
    key: string,
    parts: readonly { geometry: THREE.BufferGeometry; kind: "wall" | "deck" | "ground" }[],
  ): void;
  removeStatic(key: string): void;
}

export interface ParkedCar {
  readonly type: VehicleType;
  readonly x: number;
  readonly z: number;
  readonly heading: number;
  readonly color: number;
}

const PARK_CLASSES = new Set(["primary", "secondary", "tertiary", "residential", "unclassified"]);
const CAR_COLOURS = [
  0xe8e6df, 0xb9bcbe, 0x4a4f55, 0x1d2a3a, 0x6c1f22, 0xcdbf9e, 0x1b1c1e, 0x3e5b4a, 0x8a8f94,
];
const PARASOLS = ["#e9e0c8", "#b5533b", "#2f5a45", "#253a55", "#d9a43c"];
const CANOPIES: readonly [string, string][] = [
  ["#f3efe4", "#3a6d8c"],
  ["#f3efe4", "#b5533b"],
  ["#f3efe4", "#2f6a4a"],
  ["#efe1b4", "#8c3b2f"],
];
const PRODUCE = ["#e58b2a", "#e9cf3d", "#6e9b37", "#b8322a", "#7b4a8a", "#d8c9a2"];

function segmentDistance(p: Vec2, a: Vec2, b: Vec2) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const l = dx * dx + dz * dz;
  const t = l > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / l)) : 0;
  return Math.hypot(p.x - a.x - dx * t, p.z - a.z - dz * t);
}

function nearRoad(p: Vec2, roads: readonly RoadEdge[], extra: number) {
  for (const road of roads) {
    if (road.tunnel || road.bridge) continue;
    if (road.class === "path" || road.class === "pedestrian") continue;
    const half = roadProfile(road).width / 2 + extra;
    for (let i = 1; i < road.points.length; i++)
      if (segmentDistance(p, road.points[i - 1]!, road.points[i]!) < half) return true;
  }
  return false;
}

/** Kerbside parking around the square: never in a lane, never in a building or the square. */
export function planParking(
  roads: readonly RoadEdge[],
  chunks: readonly WorldChunk[],
  plaza: GeoArea | undefined,
  centre: Vec2,
  options: { radius?: number; spacing?: number; max?: number; seed?: number } = {},
): ParkedCar[] {
  const radius = options.radius ?? 260;
  const spacing = options.spacing ?? 5.6;
  const max = options.max ?? 28;
  let seed = options.seed ?? 11;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  const cars: ParkedCar[] = [];
  const candidates = roads
    .filter(
      (road) =>
        PARK_CLASSES.has(road.class) &&
        !road.bridge &&
        !road.tunnel &&
        road.layer === 0 &&
        road.points.some((p) => Math.hypot(p.x - centre.x, p.z - centre.z) < radius),
    )
    .sort((a, b) => a.id.localeCompare(b.id));
  for (const road of candidates) {
    const profile = roadProfile(road);
    const offset = profile.width / 2 + 0.95;
    let travelled = 0;
    let next = 9 + random() * 6;
    const total = road.points.reduce(
      (sum, p, i) =>
        i ? sum + Math.hypot(p.x - road.points[i - 1]!.x, p.z - road.points[i - 1]!.z) : 0,
      0,
    );
    for (let i = 1; i < road.points.length && cars.length < max; i++) {
      const a = road.points[i - 1]!;
      const b = road.points[i]!;
      const length = Math.hypot(b.x - a.x, b.z - a.z);
      if (length < 1e-3) continue;
      const dx = (b.x - a.x) / length;
      const dz = (b.z - a.z) / length;
      while (next < travelled + length && cars.length < max) {
        const along = next - travelled;
        next += spacing * (random() < 0.3 ? 2 : 1);
        if (along + travelled > total - 9) break;
        // Right-hand kerb in the direction of travel (Portugal drives on the right).
        const spot = { x: a.x + dx * along - dz * offset, z: a.z + dz * along + dx * offset };
        if (Math.hypot(spot.x - centre.x, spot.z - centre.z) > radius) continue;
        if (plaza && pointInFootprint(plaza.footprint.outer, plaza.footprint.holes, spot.x, spot.z))
          continue;
        if (insideBuilding(chunks, spot, 1.6)) continue;
        if (nearRoad(spot, candidates.concat(roads.filter((r) => r !== road)), 0.6)) continue;
        if (cars.some((car) => Math.hypot(car.x - spot.x, car.z - spot.z) < 4.6)) continue;
        if (random() < 0.25) continue;
        const roll = random();
        const type: VehicleType = roll < 0.18 ? "taxi" : roll < 0.3 ? "van" : "hatchback";
        cars.push({
          type,
          x: spot.x,
          z: spot.z,
          heading: Math.atan2(-dx, -dz),
          color: CAR_COLOURS[Math.floor(random() * CAR_COLOURS.length)]!,
        });
      }
      travelled += length;
    }
  }
  return cars;
}

interface BakedCar {
  paint: THREE.BufferGeometry;
  rest: THREE.BufferGeometry;
  rideHeight: number;
}

/** Bakes the live vehicle model into a paintable body and a vertex-coloured remainder. */
function bakeCar(type: VehicleType): BakedCar {
  const visual = createVehicleVisual(type);
  visual.group.updateMatrixWorld(true);
  const paint: THREE.BufferGeometry[] = [];
  const rest: THREE.BufferGeometry[] = [];
  const spec = vehicleSpec(type);
  const color = new THREE.Color();
  visual.group.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    let hidden = false;
    for (let parent: THREE.Object3D | null = object; parent; parent = parent.parent)
      hidden ||= !parent.visible;
    if (hidden) return;
    const material = Array.isArray(object.material) ? object.material[0] : object.material;
    if (!(material instanceof THREE.MeshStandardMaterial)) return;
    if (material.transparent && material.opacity < 0.5) return;
    let geometry = (object.geometry as THREE.BufferGeometry).clone();
    if (geometry.index) geometry = geometry.toNonIndexed();
    geometry.applyMatrix4(object.matrixWorld);
    for (const name of Object.keys(geometry.attributes))
      if (name !== "position" && name !== "normal") geometry.deleteAttribute(name);
    const count = geometry.getAttribute("position").count;
    const isBody = material.color.getHex() === spec.bodyColor;
    const isRoof = material.color.getHex() === spec.roofColor && type !== "taxi";
    const colors = new Float32Array(count * 3);
    if (isBody || isRoof) color.setScalar(isRoof ? 0.86 : 1);
    else
      color
        .copy(material.color)
        .lerp(material.emissive, material.emissiveIntensity > 0.5 ? 0.3 : 0);
    for (let i = 0; i < count; i++) color.toArray(colors, i * 3);
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    (isBody || isRoof ? paint : rest).push(geometry);
  });
  visual.dispose();
  const merge = (parts: THREE.BufferGeometry[]) => {
    const merged = parts.length
      ? (mergeAll(parts) ?? new THREE.BufferGeometry())
      : new THREE.BufferGeometry();
    for (const part of parts) part.dispose();
    return merged;
  };
  return { paint: merge(paint), rest: merge(rest), rideHeight: spec.rideHeight };
}

function mergeAll(parts: THREE.BufferGeometry[]) {
  let total = 0;
  for (const part of parts) total += part.getAttribute("position").count;
  const position = new Float32Array(total * 3);
  const normal = new Float32Array(total * 3);
  const color = new Float32Array(total * 3);
  let offset = 0;
  for (const part of parts) {
    const count = part.getAttribute("position").count;
    position.set(part.getAttribute("position").array as Float32Array, offset * 3);
    normal.set(part.getAttribute("normal").array as Float32Array, offset * 3);
    color.set(part.getAttribute("color").array as Float32Array, offset * 3);
    offset += count;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(normal, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(color, 3));
  geometry.computeBoundingSphere();
  return geometry;
}

interface Terrace {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly parasol?: string;
}

/** Café tables in front of the arcades, set back from the facade and clear of roads. */
const TABLE_REACH_M = 1.15;

export function planTerraces(
  buildings: Iterable<GeoArea>,
  roads: readonly RoadEdge[],
  chunks: readonly WorldChunk[],
  /** Benches, bins, lamps and kiosks: a table and its chairs keep clear of them. */
  furniture: readonly { x: number; z: number; radius: number }[] = [],
): { tables: Terrace[]; seats: PracaSeat[] } {
  const tables: Terrace[] = [];
  const seats: PracaSeat[] = [];
  let facadeIndex = 0;
  for (const { a, b, normal } of pracaFacades(buildings)) {
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    if (length < 24) continue;
    const ux = (b.x - a.x) / length;
    const uz = (b.z - a.z) / length;
    const yaw = Math.atan2(ux, uz) - Math.PI / 2;
    const colour = PARASOLS[facadeIndex++ % PARASOLS.length]!;
    // Two café fronts per facade, each six tables long.
    for (const start of [0.18, 0.62]) {
      for (let k = 0; k < 6; k++) {
        const along = start * length + k * 2.6;
        if (along > length - 3) break;
        const out = 3.4 + (k % 2) * 2.3;
        const p = { x: a.x + ux * along + normal.x * out, z: a.z + uz * along + normal.z * out };
        if (nearRoad(p, roads, 1.2) || insideBuilding(chunks, p, 1.2)) continue;
        // Chairs reach about a metre from the table's centre.
        if (furniture.some((f) => Math.hypot(f.x - p.x, f.z - p.z) < f.radius + TABLE_REACH_M))
          continue;
        tables.push({ ...p, yaw, parasol: k % 2 === 0 ? colour : undefined });
        for (const side of [-1, 1]) {
          seats.push({
            x: p.x + ux * side * 0.72,
            z: p.z + uz * side * 0.72,
            // Facing the table.
            heading: Math.atan2(ux * side, uz * side),
          });
        }
      }
    }
  }
  return { tables, seats };
}

function buildTerraceGeometry(
  tables: readonly Terrace[],
  height: (x: number, z: number) => number,
) {
  const kit = new MeshKit();
  for (const { x, z, yaw, parasol } of tables) {
    const y = height(x, z);
    // Round metal table: column, base and an octagonal top.
    kit.box(x, y + 0.36, z, 0.035, 0.36, 0.035, yaw, "#2b2d2c");
    kit.box(x, y + 0.02, z, 0.24, 0.02, 0.24, yaw + Math.PI / 4, "#2b2d2c");
    for (let i = 0; i < 4; i++)
      kit.box(x, y + 0.74, z, 0.36, 0.018, 0.15, yaw + (i * Math.PI) / 4, "#dcd8cf");
    // Two bistro chairs facing the table.
    const ux = Math.sin(yaw + Math.PI / 2);
    const uz = Math.cos(yaw + Math.PI / 2);
    for (const side of [-1, 1]) {
      const cx = x + ux * side * 0.72;
      const cz = z + uz * side * 0.72;
      const chairYaw = yaw + Math.PI / 2;
      kit.box(cx, y + 0.45, cz, 0.21, 0.025, 0.21, chairYaw, "#7d4f2f");
      for (const lx of [-0.17, 0.17])
        for (const lz of [-0.17, 0.17])
          kit.box(
            cx + lx * Math.cos(chairYaw) + lz * Math.sin(chairYaw),
            y + 0.22,
            cz - lx * Math.sin(chairYaw) + lz * Math.cos(chairYaw),
            0.015,
            0.22,
            0.015,
            chairYaw,
            "#2b2d2c",
          );
      const backX = cx + ux * side * 0.2;
      const backZ = cz + uz * side * 0.2;
      kit.box(backX, y + 0.72, backZ, 0.2, 0.17, 0.02, chairYaw, "#7d4f2f");
    }
    if (parasol) {
      kit.box(x, y + 1.25, z, 0.03, 1.25, 0.03, yaw, "#d9d2c0");
      // Square canopy: four sloping panels and a valance.
      const r = 1.45;
      const top = y + 2.62;
      const eave = y + 2.2;
      const c = Math.cos(yaw);
      const s = Math.sin(yaw);
      const corner = (lx: number, lz: number) => ({
        x: x + lx * c + lz * s,
        y: eave,
        z: z - lx * s + lz * c,
      });
      const apex = { x, y: top, z };
      const corners = [corner(-r, -r), corner(r, -r), corner(r, r), corner(-r, r)];
      for (let i = 0; i < 4; i++) {
        const p = corners[i]!;
        const q = corners[(i + 1) % 4]!;
        kit.tri(p.x, p.y, p.z, q.x, q.y, q.z, apex.x, apex.y, apex.z, parasol);
        kit.tri(q.x, q.y, q.z, p.x, p.y, p.z, apex.x, apex.y, apex.z, parasol);
      }
      kit.box(x, eave - 0.1, z, r, 0.1, r, yaw, parasol);
    }
  }
  return kit.build();
}

/**
 * OSM maps the square's open field as ~120 compacted-gravel sections in a lozenge
 * grid. The limestone strips between them are what make the pattern read, so each
 * shared or outer edge becomes a strip. Tile-seam edges (from clipping) are skipped.
 */
export function planGravelStrips(chunks: readonly WorldChunk[]): [Vec2, Vec2][] {
  const strips: [Vec2, Vec2][] = [];
  const seen = new Set<string>();
  const key = (p: Vec2) => `${Math.round(p.x * 5)},${Math.round(p.z * 5)}`;
  for (const chunk of chunks) {
    const { minX, maxX, minZ, maxZ } = chunk.bounds;
    const onSeam = (a: Vec2, b: Vec2) =>
      [minX, maxX].some((x) => Math.abs(a.x - x) < 0.05 && Math.abs(b.x - x) < 0.05) ||
      [minZ, maxZ].some((z) => Math.abs(a.z - z) < 0.05 && Math.abs(b.z - z) < 0.05);
    for (const area of chunk.landuse) {
      if (area.tags.surface !== "fine_gravel" || area.tags.highway !== "pedestrian") continue;
      const ring = area.footprint.outer;
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i]!;
        const b = ring[(i + 1) % ring.length]!;
        if (Math.hypot(b.x - a.x, b.z - a.z) < 0.3 || onSeam(a, b)) continue;
        const id = [key(a), key(b)].sort().join("|");
        if (seen.has(id)) continue;
        seen.add(id);
        strips.push([a, b]);
      }
    }
  }
  return strips;
}

function buildStripGeometry(
  strips: readonly [Vec2, Vec2][],
  height: (x: number, z: number) => number,
  width = 0.6,
) {
  const kit = new MeshKit();
  for (const [a, b] of strips) {
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    const ux = (b.x - a.x) / length;
    const uz = (b.z - a.z) / length;
    // Run past the corners by half a width so strips meet without notches.
    const start = -width / 2;
    const end = length + width / 2;
    const steps = Math.max(1, Math.ceil((end - start) / 2));
    const nx = -uz * (width / 2);
    const nz = ux * (width / 2);
    for (let k = 0; k < steps; k++) {
      const t0 = start + ((end - start) * k) / steps;
      const t1 = start + ((end - start) * (k + 1)) / steps;
      const p0 = { x: a.x + ux * t0, z: a.z + uz * t0 };
      const p1 = { x: a.x + ux * t1, z: a.z + uz * t1 };
      const v = (p: Vec2, side: number) => {
        const x = p.x + nx * side;
        const z = p.z + nz * side;
        return { x, y: height(x, z) + 0.03, z };
      };
      // Counter-clockwise seen from above.
      kit.quad(v(p0, 1), v(p1, 1), v(p1, -1), v(p0, -1), "#ffffff");
    }
  }
  const geometry = markCalcada(kit.build());
  // Upward normals whatever the winding: the strips are flat on the ground.
  const normals = geometry.getAttribute("normal");
  for (let i = 0; i < normals.count; i++) normals.setXYZ(i, 0, 1, 0);
  return geometry;
}

/** Plans a row of market stalls on clear paving east of the statue. */
export function planStalls(
  walkable: (point: Vec2) => boolean,
): { x: number; z: number; yaw: number }[] {
  const stalls: { x: number; z: number; yaw: number }[] = [];
  const centre = DOM_JOSE_STATUE.centre;
  // The square is turned ~17° from grid north; the row runs along its long axis.
  const yaw = -0.3;
  const ux = Math.sin(yaw);
  const uz = Math.cos(yaw);
  for (const lateral of [40, 46, 34]) {
    for (let k = -3; k <= 3; k++) {
      const x = centre.x + Math.cos(yaw) * lateral + ux * k * 4.2;
      const z = centre.z - Math.sin(yaw) * lateral + uz * k * 4.2;
      const corners = [-1.6, 1.6].flatMap((lx) =>
        [-1.3, 1.3].map((lz) => ({
          x: x + lx * Math.cos(yaw) + lz * ux,
          z: z - lx * Math.sin(yaw) + lz * uz,
        })),
      );
      if (!corners.every(walkable)) continue;
      stalls.push({ x, z, yaw: yaw - Math.PI / 2 });
      if (stalls.length >= 6) return stalls;
    }
    if (stalls.length >= 4) return stalls;
  }
  return stalls;
}

function buildStallGeometry(
  stalls: readonly { x: number; z: number; yaw: number }[],
  height: (x: number, z: number) => number,
) {
  const kit = new MeshKit();
  stalls.forEach(({ x, z, yaw }, index) => {
    const y = height(x, z);
    const [cloth, stripe] = CANOPIES[index % CANOPIES.length]!;
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const at = (lx: number, lz: number) => ({ x: x + lx * c + lz * s, z: z - lx * s + lz * c });
    for (const lx of [-1.4, 1.4])
      for (const lz of [-1.0, 1.0]) {
        const p = at(lx, lz);
        kit.box(p.x, y + 1.15, p.z, 0.035, 1.15, 0.035, yaw, "#5b4a38");
      }
    // Counter with a cloth skirt and produce crates.
    const front = at(0, 0.55);
    kit.box(front.x, y + 0.42, front.z, 1.38, 0.42, 0.42, yaw, cloth);
    kit.box(front.x, y + 0.86, front.z, 1.42, 0.03, 0.46, yaw, "#7a5a3c");
    for (let k = 0; k < 4; k++) {
      const crate = at(-1.05 + k * 0.7, 0.55);
      kit.box(crate.x, y + 0.97, crate.z, 0.3, 0.09, 0.22, yaw, "#9c7a4f");
      kit.box(
        crate.x,
        y + 1.07,
        crate.z,
        0.27,
        0.05,
        0.19,
        yaw,
        PRODUCE[(index + k) % PRODUCE.length]!,
      );
    }
    // Striped gable canopy.
    const ridge = y + 2.75;
    const eave = y + 2.25;
    for (let k = 0; k < 6; k++) {
      const x0 = -1.6 + (k * 3.2) / 6;
      const x1 = x0 + 3.2 / 6;
      const colour = k % 2 === 0 ? cloth : stripe;
      for (const side of [-1, 1]) {
        const a = at(x0, side * 1.25);
        const b = at(x1, side * 1.25);
        const r0 = at(x0, 0);
        const r1 = at(x1, 0);
        kit.quad(
          { x: a.x, y: eave, z: a.z },
          { x: b.x, y: eave, z: b.z },
          { x: r1.x, y: ridge, z: r1.z },
          { x: r0.x, y: ridge, z: r0.z },
          colour,
        );
        kit.quad(
          { x: r0.x, y: ridge, z: r0.z },
          { x: r1.x, y: ridge, z: r1.z },
          { x: b.x, y: eave, z: b.z },
          { x: a.x, y: eave, z: a.z },
          colour,
        );
      }
    }
    // Valance board (no lettering).
    const board = at(0, 1.27);
    kit.box(board.x, eave - 0.12, board.z, 1.6, 0.12, 0.02, yaw, stripe);
  });
  return kit.build();
}

interface Boat {
  x: number;
  z: number;
  yaw: number;
  kind: "fishing" | "sail" | "launch";
  colour: string;
  drift: number;
}

function buildBoatGeometry(boat: Boat) {
  const kit = new MeshKit();
  const length = boat.kind === "sail" ? 7.5 : boat.kind === "launch" ? 9 : 6.2;
  const beam = length * 0.32;
  // Hull: tapered sections, pointed bow towards −Z.
  const sections = [
    [length * 0.5, beam * 0.42],
    [length * 0.25, beam * 0.5],
    [0, beam * 0.5],
    [-length * 0.25, beam * 0.42],
    [-length * 0.45, beam * 0.16],
    [-length * 0.5, 0.02],
  ] as const;
  const deck = 0.55;
  const keel = -0.45;
  for (let i = 1; i < sections.length; i++) {
    const [z0, w0] = sections[i - 1]!;
    const [z1, w1] = sections[i]!;
    for (const side of [-1, 1]) {
      kit.quad(
        { x: side * w0, y: deck, z: -z0 },
        { x: side * w1, y: deck, z: -z1 },
        { x: side * w1 * 0.55, y: keel, z: -z1 },
        { x: side * w0 * 0.55, y: keel, z: -z0 },
        boat.colour,
      );
      kit.quad(
        { x: side * w0 * 0.55, y: keel, z: -z0 },
        { x: side * w1 * 0.55, y: keel, z: -z1 },
        { x: side * w1, y: deck, z: -z1 },
        { x: side * w0, y: deck, z: -z0 },
        boat.colour,
      );
    }
    kit.quad(
      { x: -w0, y: deck - 0.05, z: -z0 },
      { x: w0, y: deck - 0.05, z: -z0 },
      { x: w1, y: deck - 0.05, z: -z1 },
      { x: -w1, y: deck - 0.05, z: -z1 },
      "#a77d52",
    );
    kit.quad(
      { x: -w1, y: deck - 0.05, z: -z1 },
      { x: w1, y: deck - 0.05, z: -z1 },
      { x: w0, y: deck - 0.05, z: -z0 },
      { x: -w0, y: deck - 0.05, z: -z0 },
      "#a77d52",
    );
  }
  const [sz, sw] = sections[0]!;
  kit.box(0, (deck + keel) / 2, -sz, sw * 0.8, (deck - keel) / 2, 0.04, 0, boat.colour);
  // Gunwale stripe.
  kit.box(0, deck + 0.03, 0, beam * 0.5, 0.03, length * 0.36, 0, "#f2efe6");
  if (boat.kind === "fishing" || boat.kind === "launch") {
    const cabin = boat.kind === "launch" ? 2.6 : 1.4;
    kit.box(0, deck + 0.6, length * 0.12, beam * 0.32, 0.6, cabin / 2, 0, "#f2efe6");
    kit.box(0, deck + 1.24, length * 0.12, beam * 0.36, 0.05, cabin / 2 + 0.1, 0, "#2f4f6a");
    kit.box(
      0,
      deck + 0.75,
      length * 0.12 - cabin / 2 - 0.01,
      beam * 0.26,
      0.22,
      0.01,
      0,
      "#3a4a55",
    );
  }
  if (boat.kind === "fishing") kit.box(0, deck + 1.5, -length * 0.2, 0.04, 1.5, 0.04, 0, "#d8d2c4");
  if (boat.kind === "sail") {
    kit.box(0, deck + 3.6, -length * 0.08, 0.05, 3.6, 0.05, 0, "#d8d2c4");
    kit.box(0, deck + 0.7, length * 0.15, 0.04, 0.04, length * 0.24, 0, "#d8d2c4");
    // Mainsail and jib, both sides so they never vanish.
    const m = -length * 0.08;
    kit.tri(0, deck + 0.75, m, 0, deck + 7.0, m, 0, deck + 0.75, length * 0.38, "#f4f1e8");
    kit.tri(0, deck + 0.75, length * 0.38, 0, deck + 7.0, m, 0, deck + 0.75, m, "#f4f1e8");
    kit.tri(
      0,
      deck + 0.6,
      -length * 0.48,
      0,
      deck + 6.2,
      m - 0.1,
      0,
      deck + 0.75,
      m - 0.25,
      "#ece6d6",
    );
    kit.tri(
      0,
      deck + 0.75,
      m - 0.25,
      0,
      deck + 6.2,
      m - 0.1,
      0,
      deck + 0.6,
      -length * 0.48,
      "#ece6d6",
    );
  }
  return kit.build();
}

export function createPracaProps(
  scene: THREE.Scene,
  streamer: ChunkStreamer,
  terrain: TerrainSampler,
  options: {
    plaza: () => GeoArea | undefined;
    physics?: StaticColliderHost;
    /** Undefined until the shore field is ready. */
    water?: (x: number, z: number) => boolean | undefined;
    waterLevel?: () => number;
  },
) {
  const group = new THREE.Group();
  group.name = "praca-life-props";
  scene.add(group);
  const matte = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.82,
    side: THREE.DoubleSide,
  });
  const carPaint = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.38,
    metalness: 0.35,
  });
  const carRest = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.55,
    metalness: 0.2,
  });
  const height = (x: number, z: number) => terrain.getHeightAt(x, z) ?? 4;
  let built = false;
  let props: PracaProp[] = [];
  let seats: PracaSeat[] = [];
  let parked: ParkedCar[] = [];
  let stripCount = 0;
  const boats: (Boat & { mesh: THREE.Mesh; phase: number })[] = [];
  const geometries: THREE.BufferGeometry[] = [];
  const colliderKeys: string[] = [];

  function build(walkable: (point: Vec2) => boolean) {
    const chunks = PRACA_TILES.map((id) => streamer.loaded.get(id)).filter(
      (chunk): chunk is WorldChunk => chunk !== undefined && chunk.lod === 0,
    );
    if (chunks.length < PRACA_TILES.length) return false;
    built = true;
    const roads = chunks.flatMap((chunk) => chunk.roads);
    const buildings = chunks.flatMap((chunk) => chunk.buildings);
    const plaza = options.plaza();

    const strips = planGravelStrips(chunks);
    if (strips.length) {
      const geometry = buildStripGeometry(strips, height);
      geometries.push(geometry);
      const mesh = new THREE.Mesh(geometry, calcadaOverlayMaterial());
      mesh.name = "praca:stone-strips";
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    stripCount = strips.length;
    const terraces = planTerraces(buildings, roads, chunks, pracaFurnitureProps());
    seats = terraces.seats;
    if (terraces.tables.length) {
      const geometry = buildTerraceGeometry(terraces.tables, height);
      geometries.push(geometry);
      const mesh = new THREE.Mesh(geometry, matte);
      mesh.name = "praca:terraces";
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    const stalls = planStalls(walkable);
    if (stalls.length) {
      const geometry = buildStallGeometry(stalls, height);
      geometries.push(geometry);
      const mesh = new THREE.Mesh(geometry, matte);
      mesh.name = "praca:stalls";
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    props = [
      ...terraces.tables.map(({ x, z, parasol }) => ({ x, z, radius: parasol ? 1.25 : 1.1 })),
      ...stalls.map(({ x, z }) => ({ x, z, radius: 2.3 })),
    ];

    parked = planParking(roads, chunks, plaza, { x: -10, z: 0 });
    const types = [...new Set(parked.map((car) => car.type))];
    const helper = new THREE.Object3D();
    const tint = new THREE.Color();
    const colliders = new MeshKit();
    for (const type of types) {
      const list = parked.filter((car) => car.type === type);
      const baked = bakeCar(type);
      geometries.push(baked.paint, baked.rest);
      const paint = new THREE.InstancedMesh(baked.paint, carPaint, list.length);
      const rest = new THREE.InstancedMesh(baked.rest, carRest, list.length);
      paint.name = `praca:parked-${type}-paint`;
      rest.name = `praca:parked-${type}`;
      const spec = vehicleSpec(type);
      list.forEach((car, index) => {
        helper.position.set(car.x, height(car.x, car.z) + baked.rideHeight, car.z);
        helper.rotation.set(0, car.heading, 0);
        helper.updateMatrix();
        paint.setMatrixAt(index, helper.matrix);
        rest.setMatrixAt(index, helper.matrix);
        tint.setHex(type === "taxi" ? 0x15191a : type === "van" ? 0xe6e4dc : car.color);
        paint.setColorAt(index, tint);
        const ground = height(car.x, car.z);
        colliders.box(
          car.x,
          ground + 0.75,
          car.z,
          spec.halfExtents.x,
          0.75,
          spec.halfExtents.z,
          car.heading,
          "#000",
        );
      });
      for (const mesh of [paint, rest]) {
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.computeBoundingSphere();
        group.add(mesh);
      }
    }
    for (const stall of stalls) {
      const ground = height(stall.x, stall.z);
      colliders.box(stall.x, ground + 1.2, stall.z, 1.5, 1.2, 1.1, stall.yaw, "#000");
    }
    if (options.physics && colliders.vertexCount) {
      const geometry = colliders.build();
      options.physics.addStatic("praca-props", [{ geometry, kind: "wall" }]);
      colliderKeys.push("praca-props");
      geometry.dispose();
    }

    return true;
  }

  let boatsPlaced = false;
  /** Boats wait for the shore field: moored off Cais das Colunas, a couple under sail. */
  function placeBoats() {
    const water = options.water;
    if (!water || water(0, 300) === undefined) return;
    boatsPlaced = true;
    const plan: Omit<Boat, "drift">[] = [
      { x: -38, z: 150, yaw: 0.4, kind: "fishing", colour: "#2d6aa0" },
      { x: -30, z: 156, yaw: 0.25, kind: "fishing", colour: "#c4462f" },
      { x: 28, z: 152, yaw: -0.3, kind: "launch", colour: "#f1ede2" },
      { x: -110, z: 230, yaw: 1.2, kind: "sail", colour: "#f1ede2" },
      { x: 90, z: 290, yaw: -1.9, kind: "sail", colour: "#1f3550" },
      { x: 10, z: 360, yaw: 2.4, kind: "fishing", colour: "#2f7a54" },
    ];
    for (const boat of plan) {
      const { x } = boat;
      let { z } = boat;
      // Slide the boat out until it floats clear of the quay.
      for (let k = 0; k < 24 && !(water(x, z) && water(x, z - 8)); k++) z += 8;
      if (!water(x, z)) continue;
      const geometry = buildBoatGeometry({ ...boat, drift: 0 });
      geometries.push(geometry);
      const mesh = new THREE.Mesh(geometry, matte);
      mesh.name = `praca:boat-${boat.kind}`;
      mesh.castShadow = true;
      group.add(mesh);
      boats.push({ ...boat, x, z, drift: boat.kind === "sail" ? 1.4 : 0, mesh, phase: x * 0.13 });
    }
  }

  function clear() {
    for (const child of [...group.children]) {
      if (child instanceof THREE.InstancedMesh) child.dispose();
      group.remove(child);
    }
    for (const geometry of geometries) geometry.dispose();
    geometries.length = 0;
    for (const key of colliderKeys) options.physics?.removeStatic(key);
    colliderKeys.length = 0;
    boats.length = 0;
    boatsPlaced = false;
    props = [];
    seats = [];
    parked = [];
    built = false;
  }

  let time = 0;
  return {
    get props(): readonly PracaProp[] {
      return props;
    },
    get seats(): readonly PracaSeat[] {
      return seats;
    },
    get parked(): readonly ParkedCar[] {
      return parked;
    },
    get stats() {
      return {
        built,
        terraces: group.getObjectByName("praca:terraces") ? props.length : 0,
        parked: parked.length,
        taxis: parked.filter((car) => car.type === "taxi").length,
        boats: boats.length,
        strips: stripCount,
      };
    },
    get built() {
      return built;
    },
    /** Builds the props once the square's tiles are loaded at full detail; true when it just did. */
    ensure(walkable: (point: Vec2) => boolean) {
      return !built && build(walkable);
    },
    update(dt: number, focus: Vec2) {
      time += dt;
      const near = Math.hypot(focus.x + 10, focus.z) < 520;
      if (!near) {
        if (built) clear();
        return;
      }
      if (built && !boatsPlaced) placeBoats();
      const level = options.waterLevel?.() ?? 0;
      for (const boat of boats) {
        if (boat.drift > 0) {
          boat.yaw += dt * 0.012;
          boat.x += -Math.sin(boat.yaw) * boat.drift * dt;
          boat.z += -Math.cos(boat.yaw) * boat.drift * dt;
        }
        const bob = Math.sin(time * 0.9 + boat.phase) * 0.08;
        boat.mesh.position.set(boat.x, level + bob - 0.05, boat.z);
        boat.mesh.rotation.set(
          Math.sin(time * 0.7 + boat.phase) * 0.03,
          boat.yaw,
          Math.sin(time * 1.1 + boat.phase) * 0.05,
        );
      }
    },
    dispose() {
      clear();
      scene.remove(group);
      matte.dispose();
      carPaint.dispose();
      carRest.dispose();
    },
  };
}
