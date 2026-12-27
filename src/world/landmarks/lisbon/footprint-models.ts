import * as THREE from "three";
import type { GeoArea, TerrainSampler, Vec2 } from "../../../contracts";
import { resolveBuildingHeight } from "../../buildings/height";
import { MeshKit, centroid, kitMesh, openRing, signedArea, type KitMaterials } from "./kit";
import { recessSkyView, setSkyView, soffitSkyView } from "../../../rendering/sky-view";
import type { SculptSource } from "./sculpts";

/**
 * Landmarks rebuilt on their own OpenStreetMap footprints (© OpenStreetMap
 * contributors, ODbL 1.0): Castelo de São Jorge and the Jerónimos monastery.
 * The streamed extrusions of those footprints are removed from their chunks
 * (see `registry.ts`) and replaced with these original stone models.
 */

export const CASTLE_CENTRE: Vec2 = { x: 263.6, z: -693.6 };
export const JERONIMOS_CENTRE: Vec2 = { x: -6086.1, z: 1071.2 };

/** Castle parts: mapped towers and castle walls on the São Jorge hill. */
export function isCastlePart(area: GeoArea) {
  const c = centroid(area.footprint.outer);
  if (Math.hypot(c.x - CASTLE_CENTRE.x, c.z - CASTLE_CENTRE.z) > 190) return false;
  const tags = area.tags;
  return (
    tags.wall === "castle_wall" ||
    (tags.historic !== undefined && tags.man_made === "tower") ||
    area.id === "way/211288191"
  );
}

/** The monastery outline and the church of Santa Maria de Belém. */
export const JERONIMOS_IDS = new Set(["relation/11318401", "relation/11318402"]);

const ringOf = (area: GeoArea) => openRing(area.footprint.outer);

/** Where a tile boundary cut a footprint: no wall stands there. */
const onTileEdge = (a: number, b: number) =>
  Math.abs(a - b) < 0.05 && Math.abs(a - Math.round(a / 250) * 250) < 0.05;

function groundRange(ring: readonly Vec2[], sampler: TerrainSampler, fallback: number) {
  let min = Infinity;
  let max = -Infinity;
  for (const p of ring) {
    const h = sampler.getHeightAt(p.x, p.z);
    if (h === undefined) continue;
    min = Math.min(min, h);
    max = Math.max(max, h);
  }
  if (!Number.isFinite(min)) return { min: fallback, max: fallback };
  return { min, max };
}

/** Outward unit normal of edge a→b for a ring with the given signed area. */
export function outwardNormal(a: Vec2, b: Vec2, area: number): Vec2 {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const l = Math.hypot(dx, dz) || 1;
  // Positive signed area in game X/Z (Z south) puts the interior on the right.
  return area > 0 ? { x: dz / l, z: -dx / l } : { x: -dz / l, z: dx / l };
}

/** The ring pushed outward by `distance` metres, with mitres capped at twice that. */
export function offsetRing(ring: readonly Vec2[], distance: number): Vec2[] {
  const area = signedArea(ring);
  const n = ring.length;
  return ring.map((p, i) => {
    const a = outwardNormal(ring[(i - 1 + n) % n]!, p, area);
    const b = outwardNormal(p, ring[(i + 1) % n]!, area);
    const mx = a.x + b.x;
    const mz = a.z + b.z;
    const len = Math.hypot(mx, mz);
    if (len < 1e-6) return { x: p.x + a.x * distance, z: p.z + a.z * distance };
    // Mitre length grows as 1/cos(half angle); cap it so sharp spurs stay tidy.
    const cos = len / 2;
    const scale = Math.min(2, 1 / Math.max(cos, 0.5)) * distance;
    return { x: p.x + (mx / len) * scale, z: p.z + (mz / len) * scale };
  });
}

/** Darken stone towards the foot of the walls: rain splash, lichen and shade. */
function weatherBase(geometry: THREE.BufferGeometry, low: number, high: number, amount: number) {
  const position = geometry.getAttribute("position");
  const color = geometry.getAttribute("color");
  if (!color) return;
  for (let i = 0; i < position.count; i++) {
    const t = Math.min(1, Math.max(0, (position.getY(i) - low) / (high - low)));
    const k = 1 - amount * (1 - t * t * (3 - 2 * t));
    color.setXYZ(i, color.getX(i) * k, color.getY(i) * k, color.getZ(i) * k);
  }
  color.needsUpdate = true;
}

export interface BuiltFootprintLandmark {
  readonly group: THREE.Group;
  /** World-space collision surfaces (walls). */
  readonly walls: THREE.BufferGeometry;
  readonly parts: number;
  /** A street door the player can use, on the pavement and facing out of it. */
  readonly door?: LandmarkDoor;
  dispose(): void;
}

export interface LandmarkDoor extends Vec2 {
  /** Facing out of the door, radians (0 faces −Z). */
  readonly heading: number;
}

/**
 * What the sculpted castle already carries: the keep and the towers at the
 * bends of its curtain wall. Offsets from `CASTLE_CENTRE` on the map.
 */
const SCULPTED_TOWERS: readonly Vec2[] = [
  { x: -2, z: -18.3 },
  { x: -34.6, z: -9.6 },
  { x: -36.1, z: 18.4 },
  { x: 24.2, z: 17.6 },
  { x: 26.4, z: 4.2 },
  { x: 25.9, z: -28.6 },
  { x: -18.6, z: -39 },
  { x: -8.2, z: 21.3 },
];
/** The curtain walls that the sculpt replaces; the mapped rings still collide. */
const isCurtain = (id: string) => id === "relation/19072300" || id === "way/27022973";
/** Foot of the sculpted south gate's stair, from `CASTLE_CENTRE`. */
const CASTLE_GATE: Vec2 = { x: 5.6, z: 36.4 };

const CASTLE_STONE = ["#b9ad96", "#ada08a", "#c2b7a0", "#a89c86"];

/** Castelo de São Jorge: crenellated towers and curtain walls on the mapped footprints. */
export function buildCastle(
  parts: readonly GeoArea[],
  sampler: TerrainSampler,
  materials: KitMaterials,
  sculpts?: SculptSource,
): BuiltFootprintLandmark {
  const kit = new MeshKit();
  const walls = new MeshKit();
  const sculpted: THREE.Object3D[] = [];
  const core = sculpts?.has("castelo")
    ? sculpts.model("castelo", materials.floodlit, 260)
    : undefined;
  if (core) {
    // The bailey stands level at the median height of the mapped walls.
    const heights = parts
      .flatMap((part) => part.footprint.outer)
      .flatMap((p) => sampler.getHeightAt(p.x, p.z) ?? [])
      .sort((a, b) => a - b);
    core.position.set(
      CASTLE_CENTRE.x,
      heights[Math.floor(heights.length / 2)] ?? 90,
      CASTLE_CENTRE.z,
    );
    sculpted.push(core);
  }
  const inSculpt = (p: Vec2) =>
    SCULPTED_TOWERS.some(
      ({ x, z }) => Math.hypot(p.x - CASTLE_CENTRE.x - x, p.z - CASTLE_CENTRE.z - z) < 9,
    );
  let keep: { x: number; z: number; top: number } | undefined;
  parts.forEach((part, index) => {
    const ring = ringOf(part);
    if (ring.length < 3) return;
    const ground = groundRange(ring, sampler, 90);
    const tower = part.tags.man_made === "tower";
    const isKeep = /menagem/i.test(part.tags.name ?? "");
    const height = isKeep ? 24 : tower ? 17 : 11;
    const top = ground.max + height;
    const colour = CASTLE_STONE[index % CASTLE_STONE.length]!;
    const { holes } = part.footprint;
    walls.prism(ring, ground.min - 4, top, colour, null, holes);
    if (core && (isCurtain(part.id) || (tower && inSculpt(centroid(ring))))) return;
    const model =
      tower && sculpts?.has("castelo-tower")
        ? sculpts.model("castelo-tower", materials.floodlit, 220)
        : undefined;
    if (model) {
      const c = centroid(ring);
      const { length, yaw } = longestEdge(ring);
      model.position.set(c.x, ground.max - 0.2, c.z);
      model.rotation.y = yaw;
      model.scale.setScalar(Math.min(1.8, Math.max(0.55, length / 9.6)));
      sculpted.push(model);
      return;
    }
    kit.prism(ring, ground.min - 4, top, colour, "#8f8574", holes);
    // Battered plinth where the wall meets the rock, and a string course below
    // the parapet, so the long curtains read as masonry rather than flat slabs.
    kit.prism(offsetRing(ring, 0.75), ground.min - 4, ground.max + 2.4, "#968a74", "#a3977f");
    kit.prism(offsetRing(ring, 0.22), top - 1.75, top - 1.3, "#d3c8b1", "#d3c8b1");
    // Parapet lip, then merlons around the whole top.
    kit.merlons(ring, top, "#c9bea8", tower ? 2.2 : 2.6, 1, 1.3);
    // Arrow slits on towers.
    if (tower) {
      const area = signedArea(ring);
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i]!;
        const b = ring[(i + 1) % ring.length]!;
        const len = Math.hypot(b.x - a.x, b.z - a.z);
        if (len < 4) continue;
        const n = outwardNormal(a, b, area);
        const yaw = Math.atan2(b.x - a.x, b.z - a.z) - Math.PI / 2;
        for (const y of [top - 5, top - 11]) {
          if (y < ground.max + 2) continue;
          kit.box(
            (a.x + b.x) / 2 + n.x * 0.05,
            y,
            (a.z + b.z) / 2 + n.z * 0.05,
            0.25,
            1.1,
            0.06,
            yaw,
            "#2c2a26",
          );
        }
      }
    }
    if (isKeep || (!keep && tower)) {
      const c = centroid(ring);
      keep = { x: c.x, z: c.z, top: top + 1.3 };
    }
  });
  // Flag on the keep: an original two-field banner on a pole. The sculpt flies its own.
  const flag = new MeshKit();
  if (keep && !core) {
    flag.box(keep.x, keep.top + 5, keep.z, 0.08, 5, 0.08, 0, "#d8d3c6");
    flag.box(keep.x + 1.25, keep.top + 8.6, keep.z, 1.25, 1.2, 0.04, 0, "#1f6b3a");
    flag.box(keep.x + 3.6, keep.top + 8.6, keep.z, 1.1, 1.2, 0.04, 0, "#c22c2c");
  }
  const group = new THREE.Group();
  group.name = "castelo-de-sao-jorge";
  const geometry = kit.build();
  let low = Infinity;
  let high = -Infinity;
  for (const part of parts) {
    const ground = groundRange(ringOf(part), sampler, 90);
    low = Math.min(low, ground.min);
    high = Math.max(high, ground.max);
  }
  if (Number.isFinite(low)) weatherBase(geometry, low - 2, high + 12, 0.24);
  const flagGeometry = flag.build();
  group.add(
    kitMesh(geometry, materials.floodlit, "castelo:stone"),
    kitMesh(flagGeometry, materials.matte, "castelo:flag", false),
    ...sculpted,
  );
  const wallGeometry = walls.build();
  return {
    group,
    walls: wallGeometry,
    parts: parts.length,
    // The south gate faces the city.
    door: {
      x: CASTLE_CENTRE.x + CASTLE_GATE.x,
      z: CASTLE_CENTRE.z + CASTLE_GATE.z,
      heading: Math.PI,
    },
    dispose() {
      sculpts?.dispose();
      geometry.dispose();
      flagGeometry.dispose();
      wallGeometry.dispose();
    },
  };
}

/** Length and bearing of a ring's longest side. */
function longestEdge(ring: readonly Vec2[]) {
  let length = 0;
  let yaw = 0;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    const side = Math.hypot(b.x - a.x, b.z - a.z);
    if (side <= length) return;
    length = side;
    yaw = Math.atan2(b.x - a.x, b.z - a.z) - Math.PI / 2;
  });
  return { length, yaw };
}

const LIMESTONE = "#e4dac3";
const LIMESTONE_SHADE = "#cfc3a7";
const OPENING = "#3a352d";

/**
 * Jerónimos: Manueline massing on the mapped monastery and church outlines,
 * with window rows, pinnacles along the parapets, the south portal and the
 * domed tower at the church's west end.
 */
export function buildJeronimos(
  parts: readonly GeoArea[],
  sampler: TerrainSampler,
  materials: KitMaterials,
  sculpts?: SculptSource,
): BuiltFootprintLandmark {
  const kit = new MeshKit();
  const walls = new MeshKit();
  const dressing = sculpts?.has("jeronimos-bay") ? sculpts : undefined;
  const outlines: { ring: readonly Vec2[]; church: boolean; ground: number }[] = [];
  let church: { ring: readonly Vec2[]; top: number; ground: number } | undefined;
  for (const part of parts) {
    const ring = ringOf(part);
    if (ring.length < 3) continue;
    const ground = groundRange(ring, sampler, 8);
    const isChurch = part.tags.building === "church" || part.id === "relation/11318402";
    const { holes } = part.footprint;
    // The sculpted bays carry their own parapet above these heights.
    const top = ground.max + (dressing ? (isChurch ? 24 : 16.1) : isChurch ? 25 : 17);
    kit.prism(ring, ground.min - 3, top, dressing ? "#ddd3bb" : LIMESTONE, "#b9a98a", holes);
    walls.prism(ring, ground.min - 3, top, LIMESTONE, null, holes);
    if (dressing) {
      outlines.push({ ring, church: isChurch, ground: ground.max });
      continue;
    }
    // Cornice band.
    const area = signedArea(ring);
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!;
      const b = ring[(i + 1) % ring.length]!;
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      if (len < 2 || onTileEdge(a.x, b.x) || onTileEdge(a.z, b.z)) continue;
      const n = outwardNormal(a, b, area);
      const yaw = Math.atan2(b.x - a.x, b.z - a.z) - Math.PI / 2;
      kit.box(
        (a.x + b.x) / 2 + n.x * 0.25,
        top - 0.6,
        (a.z + b.z) / 2 + n.z * 0.25,
        len / 2,
        0.45,
        0.3,
        yaw,
        LIMESTONE_SHADE,
      );
      // Pinnacles every ~4.5 m along the parapet.
      const count = Math.floor(len / 4.5);
      for (let k = 0; k <= count; k++) {
        const t = count ? k / count : 0.5;
        const x = a.x + (b.x - a.x) * t;
        const z = a.z + (b.z - a.z) * t;
        kit.box(x, top + 1.4, z, 0.35, 1.4, 0.35, yaw, LIMESTONE, 0.15);
      }
      // Two rows of tall arched windows on long facades.
      if (len > 9) {
        const bays = Math.floor(len / 5.2);
        for (let k = 0; k < bays; k++) {
          const t = (k + 0.5) / bays;
          const x = a.x + (b.x - a.x) * t + n.x * 0.06;
          const z = a.z + (b.z - a.z) * t + n.z * 0.06;
          const rows = isChurch ? [ground.max + 12] : [ground.max + 4.2, ground.max + 11];
          for (const y of rows) {
            kit.box(x, y, z, 0.8, isChurch ? 3.6 : 1.7, 0.05, yaw, OPENING);
            kit.box(x, y + (isChurch ? 3.9 : 2), z, 0.55, 0.35, 0.06, yaw, OPENING, 0.2);
          }
        }
      }
    }
    if (isChurch) church = { ring, top, ground: ground.max };
  }
  // Domed bell tower at the church's west end and the south portal.
  if (church) {
    const ring = church.ring;
    const west = ring.reduce((best, p) => (p.x < best.x ? p : best), ring[0]!);
    const c = centroid(ring);
    const tower = { x: west.x + (c.x - west.x) * 0.18, z: west.z + (c.z - west.z) * 0.18 };
    const base = church.ground;
    kit.box(tower.x, base + 18, tower.z, 5, 18, 5, 0.3, LIMESTONE);
    kit.box(tower.x, base + 38, tower.z, 4.2, 2, 4.2, 0.3, LIMESTONE_SHADE);
    for (let k = 0; k < 6; k++) {
      kit.box(
        tower.x,
        base + 40.6 + k * 1.1,
        tower.z,
        3.9 - k * 0.65,
        0.55,
        3.9 - k * 0.65,
        0.3 + k * 0.26,
        k % 2 ? "#cdbf9f" : LIMESTONE,
      );
    }
    kit.box(tower.x, base + 48.2, tower.z, 0.25, 1.6, 0.25, 0, LIMESTONE_SHADE);
    walls.box(tower.x, base + 18, tower.z, 5, 18, 5, 0.3, LIMESTONE);
    // Portal on the longest south-facing edge.
    const area = signedArea(ring);
    let best: { a: Vec2; b: Vec2; len: number; n: Vec2 } | undefined;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!;
      const b = ring[(i + 1) % ring.length]!;
      const n = outwardNormal(a, b, area);
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      if (n.z > 0.5 && (!best || len > best.len)) best = { a, b, len, n };
    }
    if (best) {
      const { a, b, n } = best;
      const x = (a.x + b.x) / 2 + n.x * 0.8;
      const z = (a.z + b.z) / 2 + n.z * 0.8;
      const yaw = Math.atan2(b.x - a.x, b.z - a.z) - Math.PI / 2;
      kit.box(x, base + 12, z, 4.2, 12, 0.8, yaw, "#efe6d0");
      kit.box(x + n.x * 0.5, base + 3.6, z + n.z * 0.5, 1.7, 3.6, 0.4, yaw, OPENING);
      for (let k = 0; k < 7; k++) {
        kit.box(
          x + n.x * 0.6,
          base + 9 + k * 2.2,
          z + n.z * 0.6,
          0.5,
          0.8,
          0.3,
          yaw,
          LIMESTONE_SHADE,
        );
      }
      kit.box(x, base + 25.5, z, 1.2, 1.5, 0.9, yaw, LIMESTONE, 0.1);
    }
  }
  const group = new THREE.Group();
  group.name = "mosteiro-dos-jeronimos";
  const south = southFront(
    parts.flatMap((part) => (part.id === "relation/11318402" ? wallEdges(ringOf(part)) : [])),
  );
  if (dressing) group.add(...dressJeronimos(outlines, south, sampler, dressing, materials, walls));
  const geometry = kit.build();
  group.add(kitMesh(geometry, materials.floodlit, "jeronimos:stone"));
  const wallGeometry = walls.build();
  return {
    group,
    walls: wallGeometry,
    parts: parts.length,
    door: south && {
      x: south.door.x + south.n.x * 3.4,
      z: south.door.z + south.n.z * 3.4,
      heading: Math.atan2(-south.n.x, -south.n.z),
    },
    dispose() {
      sculpts?.dispose();
      geometry.dispose();
      wallGeometry.dispose();
    },
  };
}

interface WallEdge {
  readonly a: Vec2;
  readonly b: Vec2;
  readonly n: Vec2;
  /** Turns a sculpt, which faces −Z, to face along `n`. */
  readonly yaw: number;
  readonly length: number;
}

function wallEdges(ring: readonly Vec2[]): WallEdge[] {
  const area = signedArea(ring);
  return ring.flatMap((a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    if (onTileEdge(a.x, b.x) || onTileEdge(a.z, b.z)) return [];
    const n = outwardNormal(a, b, area);
    return [{ a, b, n, yaw: Math.atan2(-n.x, -n.z), length: Math.hypot(b.x - a.x, b.z - a.z) }];
  });
}

/** The church's south side, which the map cuts into short walls at every buttress. */
function southFront(edges: readonly WallEdge[]) {
  const walls = edges.filter(({ n, length }) => n.z > 0.8 && length > 1);
  if (!walls.length) return undefined;
  const ends = walls.flatMap(({ a, b }) => [a, b]);
  const west = ends.reduce((best, p) => (p.x < best.x ? p : best));
  const east = ends.reduce((best, p) => (p.x > best.x ? p : best));
  const x = west.x + (east.x - west.x) * 0.36;
  const south = (wall: WallEdge) => Math.max(wall.a.z, wall.b.z);
  const wall =
    walls
      .filter(({ a, b }) => Math.min(a.x, b.x) <= x && Math.max(a.x, b.x) >= x)
      .sort((p, q) => south(q) - south(p))[0] ?? walls[0]!;
  const t = Math.min(1, Math.max(0, (x - wall.a.x) / (wall.b.x - wall.a.x || 1)));
  const door = {
    x: wall.a.x + (wall.b.x - wall.a.x) * t,
    z: wall.a.z + (wall.b.z - wall.a.z) * t,
  };
  return { door, west, n: wall.n, yaw: wall.yaw };
}

/** Hangs the sculpted bays, south portal and bell tower on the mapped walls. */
function dressJeronimos(
  outlines: readonly { ring: readonly Vec2[]; church: boolean; ground: number }[],
  south: ReturnType<typeof southFront>,
  sampler: TerrainSampler,
  sculpts: SculptSource,
  materials: KitMaterials,
  walls: MeshKit,
): THREE.Object3D[] {
  const parts: THREE.Object3D[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  for (const { ring, church, ground } of outlines) {
    const width = church ? 6.4 : 5.2;
    const places: THREE.Matrix4[] = [];
    for (const { a, b, n, yaw, length } of wallEdges(ring)) {
      if (length < width * 0.6) continue;
      const count = Math.max(1, Math.round(length / width));
      const turn = new THREE.Quaternion().setFromAxisAngle(up, yaw);
      const scale = new THREE.Vector3(length / count / width, 1, 1);
      for (let k = 0; k < count; k++) {
        const t = (k + 0.5) / count;
        const at = new THREE.Vector3(a.x + (b.x - a.x) * t, ground, a.z + (b.z - a.z) * t);
        // Leave the south portal's width free.
        if (church && south && n.z > 0.5) {
          if (Math.hypot(at.x - south.door.x, at.z - south.door.z) < 8.4) continue;
        }
        places.push(new THREE.Matrix4().compose(at, turn, scale));
      }
    }
    const name = church ? "jeronimos-church" : "jeronimos-bay";
    parts.push(...sculpts.rows(name, materials.floodlit, places, 75));
  }
  if (!south) return parts;
  const ground = Math.max(
    ...outlines.filter(({ church }) => church).map((outline) => outline.ground),
  );
  const { door, west, n, yaw } = south;
  const foot = sampler.getHeightAt(door.x + n.x * 2, door.z + n.z * 2) ?? ground;
  const portal = sculpts.model("jeronimos-portal", materials.floodlit, 110);
  portal.position.set(door.x, Math.min(foot, ground), door.z);
  portal.rotation.y = yaw;
  // The tower stands at the west end of the south front, a little proud of it.
  const x = west.x + n.z * 4 + n.x * 4.6;
  const z = west.z - n.x * 4 + n.z * 4.6;
  const tower = sculpts.model("jeronimos-tower", materials.floodlit, 160);
  tower.position.set(x, ground, z);
  tower.rotation.y = yaw;
  walls.box(x, ground + 18, z, 5.6, 18, 5.6, yaw, LIMESTONE);
  parts.push(portal, tower);
  return parts;
}

/**
 * Praça do Comércio arcades. OpenStreetMap maps the yellow Pombaline wings with
 * the arcade front as the footprint edge, so the gallery lies inside the
 * footprint. `splitArcadedWing` turns each wing into an upper mass lifted on
 * `min_height` plus a ground-floor block set back behind the gallery, which
 * leaves a real walk-through arcade. `buildPracaArcadeSkins` adds the piers,
 * arches, vaulted soffit and lanterns along the front.
 */
export const PRACA_CENTRE: Vec2 = { x: -24.15, z: -9.15 };

/** Gallery depth behind the arcade front, and its clear height, in metres. */
export const ARCADE_DEPTH = 4.6;
export const ARCADE_CLEAR = 6.4;
const ARCADE_COLOUR = "#dbbe39";
/** Tag marking the ground-floor block left behind an arcade gallery. */
export const ARCADE_BASE_TAG = "lisboa:arcade-base";

export interface ArcadeFacade {
  readonly a: Vec2;
  readonly b: Vec2;
  readonly normal: Vec2;
  readonly height: number;
  /** The wing the facade belongs to. */
  readonly building: GeoArea;
}

function segmentsCross(p: Vec2, q: Vec2, a: Vec2, b: Vec2) {
  const d = (u: Vec2, v: Vec2, w: Vec2) => (v.x - u.x) * (w.z - u.z) - (v.z - u.z) * (w.x - u.x);
  const d1 = d(a, b, p);
  const d2 = d(a, b, q);
  const d3 = d(p, q, a);
  const d4 = d(p, q, b);
  return d1 * d2 < 0 && d3 * d4 < 0;
}

/** Indices of the ring edges that face the square as the arcade front. */
function arcadeEdges(ring: readonly Vec2[]): number[] {
  const area = signedArea(ring);
  const result: number[] = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    if (len < 12) continue;
    const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
    const toCentre = { x: PRACA_CENTRE.x - mid.x, z: PRACA_CENTRE.z - mid.z };
    const distance = Math.hypot(toCentre.x, toCentre.z);
    if (distance > 105 || distance < 40) continue;
    const n = outwardNormal(a, b, area);
    if ((n.x * toCentre.x + n.z * toCentre.z) / distance < 0.75) continue;
    // Skip chunk-seam edges (exactly on a 250 m grid line).
    const seam = (v: number) => Math.abs(v / 250 - Math.round(v / 250)) < 1e-4;
    if ((seam(a.x) && seam(b.x)) || (seam(a.z) && seam(b.z))) continue;
    // A courtyard or notch edge has the wing's own front between it and the
    // square: it faces the centre but is not on the street.
    const from = { x: mid.x + n.x * 0.3, z: mid.z + n.z * 0.3 };
    const to = { x: mid.x + n.x * 60, z: mid.z + n.z * 60 };
    let hidden = false;
    for (let j = 0; j < ring.length && !hidden; j++) {
      if (j === i) continue;
      hidden = segmentsCross(from, to, ring[j]!, ring[(j + 1) % ring.length]!);
    }
    if (!hidden) result.push(i);
  }
  return result;
}

export function pracaFacades(buildings: Iterable<GeoArea>): ArcadeFacade[] {
  const result: ArcadeFacade[] = [];
  for (const building of buildings) {
    if ((building.tags["building:colour"] ?? "").toLowerCase() !== ARCADE_COLOUR) continue;
    if (building.tags[ARCADE_BASE_TAG]) continue;
    const ring = ringOf(building);
    const area = signedArea(ring);
    const height = Number.parseFloat(building.tags.height ?? "17") || 17;
    for (const i of arcadeEdges(ring)) {
      const a = ring[i]!;
      const b = ring[(i + 1) % ring.length]!;
      result.push({ a, b, normal: outwardNormal(a, b, area), height, building });
    }
  }
  return result;
}

/**
 * The ring with the given edges moved inward by `depth`. Each vertex becomes
 * the meeting point of its two (possibly moved) neighbouring edge lines.
 */
export function insetEdges(
  ring: readonly Vec2[],
  edges: ReadonlySet<number>,
  depth: number,
): Vec2[] {
  const n = ring.length;
  const area = signedArea(ring);
  const line = (i: number) => {
    const a = ring[i]!;
    const b = ring[(i + 1) % n]!;
    const normal = outwardNormal(a, b, area);
    const shift = edges.has(i) ? -depth : 0;
    return {
      p: { x: a.x + normal.x * shift, z: a.z + normal.z * shift },
      d: { x: b.x - a.x, z: b.z - a.z },
      normal,
      shift,
    };
  };
  return ring.map((vertex, i) => {
    const prev = line((i - 1 + n) % n);
    const next = line(i);
    if (!prev.shift && !next.shift) return vertex;
    const cross = prev.d.x * next.d.z - prev.d.z * next.d.x;
    const lengths = Math.hypot(prev.d.x, prev.d.z) * Math.hypot(next.d.x, next.d.z);
    if (lengths < 1e-9 || Math.abs(cross) / lengths < 0.05) {
      // Collinear or degenerate neighbour: slide along the moved edge's normal.
      const moved = next.shift ? next : prev;
      return {
        x: vertex.x + moved.normal.x * moved.shift,
        z: vertex.z + moved.normal.z * moved.shift,
      };
    }
    const t = ((next.p.x - prev.p.x) * next.d.z - (next.p.z - prev.p.z) * next.d.x) / cross;
    return { x: prev.p.x + prev.d.x * t, z: prev.p.z + prev.d.z * t };
  });
}

/**
 * Split a Praça wing into an upper mass on `min_height` and a ground-floor
 * block set back behind the arcade, so the gallery is open space under the
 * building. Other buildings pass through unchanged.
 */
export function splitArcadedWing(area: GeoArea): GeoArea[] {
  if ((area.tags["building:colour"] ?? "").toLowerCase() !== ARCADE_COLOUR) return [area];
  if (area.tags.min_height || area.tags[ARCADE_BASE_TAG]) return [area];
  const ring = ringOf(area);
  if (ring.length < 3) return [area];
  const edges = arcadeEdges(ring);
  if (!edges.length) return [area];
  const upper: GeoArea = {
    ...area,
    tags: { ...area.tags, min_height: String(ARCADE_CLEAR) },
  };
  // The ground floor gets a flat top hidden inside the mass above it.
  const rest = Object.fromEntries(
    Object.entries(area.tags).filter(
      ([key]) => !["roof:shape", "roof:height", "building:levels"].includes(key),
    ),
  );
  const base: GeoArea = {
    id: `${area.id}:arcade-base`,
    tags: { ...rest, height: String(ARCADE_CLEAR + 0.4), [ARCADE_BASE_TAG]: "yes" },
    footprint: {
      outer: insetEdges(ring, new Set(edges), ARCADE_DEPTH),
      holes: area.footprint.holes,
    },
  };
  return [upper, base];
}

export function buildPracaArcadeSkins(
  facades: readonly ArcadeFacade[],
  sampler: TerrainSampler,
  materials: KitMaterials,
): BuiltFootprintLandmark & { readonly lanterns: number } {
  const kit = new MeshKit();
  const walls = new MeshKit();
  const lamps = new MeshKit();
  const shops = new MeshKit();
  const STONE = "#ebdfbf";
  const STONE_SHADE = "#d6c8a2";
  const SOFFIT = "#cdb98a";
  let lanterns = 0;
  const recesses: {
    a: Vec2;
    along: Vec2;
    normal: Vec2;
    length: number;
    front: number;
    ceiling: number;
    opening: number;
  }[] = [];
  for (const { a, b, normal: n, building } of facades) {
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const yaw = Math.atan2(b.x - a.x, b.z - a.z) - Math.PI / 2;
    const off = (t: number, out: number) => ({
      x: a.x + (b.x - a.x) * t + n.x * out,
      z: a.z + (b.z - a.z) * t + n.z * out,
    });
    const front = sampler.getHeightAt((a.x + b.x) / 2 + n.x * 2, (a.z + b.z) / 2 + n.z * 2) ?? 3;
    // The soffit sits exactly on the lifted mass's base, wherever the builder put it.
    const ceiling =
      resolveBuildingHeight({ footprint: building.footprint, tags: building.tags }, { sampler })
        .baseY + 0.02;
    const clear = ceiling - front;
    const bay = 5.6;
    const bays = Math.max(1, Math.round(len / bay));
    const step = len / bays;
    const pier = Math.min(0.8, step * 0.15);
    const half = step / 2 - pier;
    const spring = Math.max(2.8, clear - half - 0.55);
    const depthMid = -ARCADE_DEPTH / 2;
    const along = { x: (b.x - a.x) / len, z: (b.z - a.z) / len };
    recesses.push({
      a,
      along,
      normal: n,
      length: len,
      front,
      ceiling,
      opening: spring + half,
    });
    const at = (t: number, u: number, out: number, y: number) => ({
      x: a.x + (b.x - a.x) * t + along.x * u + n.x * out,
      y,
      z: a.z + (b.z - a.z) * t + along.z * u + n.z * out,
    });
    // Piers run full height to the soffit, with a plinth and an impost
    // moulding at the springing; flat pilasters answer them on the shopfront.
    for (let k = 0; k <= bays; k++) {
      const p = off(k / bays, -0.42);
      kit.box(p.x, front + (clear - 1.2) / 2, p.z, pier, (clear + 1.2) / 2, 0.42, yaw, STONE);
      kit.box(p.x, front + 0.25, p.z, pier + 0.1, 0.35, 0.52, yaw, STONE_SHADE);
      kit.box(p.x, front + spring + 0.1, p.z, pier + 0.12, 0.12, 0.54, yaw, "#f3ead2");
      walls.box(p.x, front + clear / 2, p.z, pier, clear / 2 + 0.6, 0.42, yaw, STONE);
      const back = off(k / bays, -ARCADE_DEPTH + 0.18);
      kit.box(
        back.x,
        front + (clear - 1.2) / 2,
        back.z,
        pier * 0.7,
        (clear + 1.2) / 2,
        0.2,
        yaw,
        STONE_SHADE,
      );
    }
    for (let k = 0; k < bays; k++) {
      const t = (k + 0.5) / bays;
      // Round arch: a stone archivolt ring and the yellow spandrel up to the
      // soffit line on both faces, and the stone intrados between them.
      const segments = 12;
      const ring = 0.32;
      const arc = (i: number, r: number) => {
        const theta = Math.PI * (1 - i / segments);
        return { u: Math.cos(theta) * r, y: front + spring + Math.sin(theta) * r };
      };
      for (const [out, flip] of [
        [0.02, false],
        [-0.86, true],
      ] as const) {
        for (let i = 0; i < segments; i++) {
          const i0 = arc(i, half);
          const i1 = arc(i + 1, half);
          const o0 = arc(i, half + ring);
          const o1 = arc(i + 1, half + ring);
          const t0 = -step / 2 + (step * i) / segments;
          const t1 = -step / 2 + (step * (i + 1)) / segments;
          const quad = (
            p: { u: number; y: number },
            q: { u: number; y: number },
            r: { u: number; y: number },
            s2: { u: number; y: number },
            colour: string,
          ) => {
            const v = [p, q, r, s2].map((w) => at(t, w.u, out, w.y));
            if (flip) kit.quad(v[1]!, v[0]!, v[3]!, v[2]!, colour);
            else kit.quad(v[0]!, v[1]!, v[2]!, v[3]!, colour);
          };
          quad(
            i0,
            i1,
            o1,
            o0,
            i === segments / 2 || i === segments / 2 - 1 ? "#f7f0de" : "#efe5ca",
          );
          quad(o0, o1, { u: t1, y: front + clear }, { u: t0, y: front + clear }, ARCADE_COLOUR);
          if (!flip) {
            const f0 = at(t, i0.u, 0.02, i0.y);
            const f1 = at(t, i1.u, 0.02, i1.y);
            const b0 = at(t, i0.u, -0.86, i0.y);
            const b1 = at(t, i1.u, -0.86, i1.y);
            kit.quad(f0, b0, b1, f1, STONE_SHADE);
          }
        }
      }
      // Vaulted soffit: a shallow barrel per bay in three facets, plus a
      // transverse rib over each pier line.
      const centre = off(t, depthMid);
      kit.box(centre.x, ceiling - 0.18, centre.z, step / 2, 0.06, ARCADE_DEPTH / 2, yaw, SOFFIT);
      for (const side of [-1, 1]) {
        const edge = off(t + (side * step * 0.36) / len, depthMid);
        kit.box(
          edge.x,
          ceiling - 0.45,
          edge.z,
          step * 0.14,
          0.3,
          ARCADE_DEPTH / 2,
          yaw,
          STONE_SHADE,
        );
      }
      // Lime plaster over the gallery's back wall, so every surface inside the
      // arcade belongs to this mesh and takes its sky-view shading.
      const plaster = off(t, -ARCADE_DEPTH + 0.04);
      kit.box(
        plaster.x,
        front + clear / 2,
        plaster.z,
        step / 2 - pier * 0.7,
        clear / 2,
        0.035,
        yaw,
        "#e6d9bb",
      );
      // A shopfront in every bay on the gallery's back wall: a limestone
      // surround, a timber door and warm shop glazing that lights at night.
      const shopWidth = Math.min(3.4, step - pier * 1.4 - 0.7);
      const shopHeight = Math.min(4.4, clear - 1.3);
      if (shopWidth > 1.2 && shopHeight > 2.6) {
        const wall = -ARCADE_DEPTH;
        const frame = off(t, wall + 0.05);
        kit.box(
          frame.x,
          front + shopHeight / 2 + 0.1,
          frame.z,
          shopWidth / 2 + 0.28,
          shopHeight / 2 + 0.2,
          0.06,
          yaw,
          "#efe6cf",
        );
        const glass = off(t, wall + 0.12);
        shops.box(
          glass.x,
          front + 0.7 + (shopHeight - 0.6) / 2,
          glass.z,
          shopWidth / 2,
          (shopHeight - 0.6) / 2,
          0.02,
          yaw,
          k % 3 === 1 ? "#d8b47c" : "#caa775",
        );
        // Stall riser under the glass and the door on one side.
        kit.box(glass.x, front + 0.38, glass.z, shopWidth / 2, 0.32, 0.03, yaw, "#7a6a52");
        const door = off(t + (shopWidth / 2 - 0.62) / len, wall + 0.16);
        kit.box(door.x, front + 1.25, door.z, 0.55, 1.15, 0.03, yaw, "#4a3426");
        kit.box(door.x, front + 2.48, door.z, 0.6, 0.08, 0.035, yaw, "#efe6cf");
        // Mullions over the glazing.
        for (const f of [-0.33, 0.0, 0.33]) {
          const m = off(t + (f * shopWidth) / len, wall + 0.15);
          kit.box(
            m.x,
            front + 0.7 + (shopHeight - 0.6) / 2,
            m.z,
            0.04,
            (shopHeight - 0.6) / 2,
            0.02,
            yaw,
            "#3d3026",
          );
        }
      }
      // A lantern hangs in every other bay.
      if (k % 2 === 0) {
        const lantern = off(t, depthMid + 0.3);
        kit.box(lantern.x, ceiling - 1.1, lantern.z, 0.015, 0.75, 0.015, 0, "#2b2a27");
        lamps.box(lantern.x, ceiling - 2.05, lantern.z, 0.2, 0.28, 0.2, yaw, "#ffe2a8");
        kit.box(lantern.x, ceiling - 1.72, lantern.z, 0.26, 0.05, 0.26, yaw, "#2b2a27");
        lanterns++;
      }
    }
    // Entablature over the arcade and the cornice at the eaves.
    const band = off(0.5, 0.18);
    kit.box(band.x, ceiling + 0.3, band.z, len / 2, 0.3, 0.2, yaw, "#f4ecd6");
    const cornice = off(0.5, 0.3);
    // The cornice runs at the eaves: a pitched roof's tagged height sits above them.
    const resolved = resolveBuildingHeight(
      { footprint: building.footprint, tags: building.tags },
      { sampler },
    );
    const pitched = (building.tags["roof:shape"] ?? "flat") !== "flat";
    const roofHeight = pitched ? Number.parseFloat(building.tags["roof:height"] ?? "0") || 0 : 0;
    const eaves = resolved.topY - Math.max(0, Math.min(roofHeight, resolved.topY - ceiling - 3));
    kit.box(cornice.x, eaves - 0.35, cornice.z, len / 2 + 0.3, 0.42, 0.45, yaw, "#f4ecd6");
  }
  const group = new THREE.Group();
  group.name = "praca-arcades";
  const geometry = kit.build();
  // Inside the gallery only part of the sky and of the sunlit square is in
  // view. Bake that into the stone so the arcade reads darker than the square.
  const recessView = (x: number, y: number, z: number, normalY: number) => {
    for (const recess of recesses) {
      const rx = x - recess.a.x;
      const rz = z - recess.a.z;
      const u = rx * recess.along.x + rz * recess.along.z;
      const depth = -(rx * recess.normal.x + rz * recess.normal.z);
      if (u < -1 || u > recess.length + 1 || depth < 0.05 || depth > ARCADE_DEPTH + 0.5) continue;
      if (y > recess.ceiling + 0.05) continue;
      return normalY < -0.5 && y > recess.ceiling - 1
        ? soffitSkyView(depth, ARCADE_DEPTH)
        : recessSkyView(depth, y - recess.front, recess.opening);
    }
    return 1;
  };
  setSkyView(geometry, recessView);
  const lampGeometry = lamps.build();
  const shopGeometry = shops.build();
  setSkyView(shopGeometry, recessView);

  group.add(
    kitMesh(geometry, materials.recessStone, "praca:arcades"),
    kitMesh(lampGeometry, materials.glow, "praca:lanterns", false),
    kitMesh(shopGeometry, materials.recessShop, "praca:shopfronts", false),
  );
  const wallGeometry = walls.build();
  return {
    group,
    walls: wallGeometry,
    parts: facades.length,
    lanterns,
    dispose() {
      geometry.dispose();
      lampGeometry.dispose();
      shopGeometry.dispose();
      wallGeometry.dispose();
    },
  };
}
