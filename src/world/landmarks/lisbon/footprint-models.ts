import * as THREE from "three";
import type { GeoArea, TerrainSampler, Vec2 } from "../../../contracts";
import { MeshKit, centroid, kitMesh, samePoint, signedArea, type KitMaterials } from "./kit";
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

function ringOf(area: GeoArea) {
  const ring = area.footprint.outer;
  return ring.length > 1 && samePoint(ring[0]!, ring.at(-1)!) ? ring.slice(0, -1) : ring;
}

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

export interface JeronimosPortal {
  readonly x: number;
  readonly z: number;
  readonly nx: number;
  readonly nz: number;
  readonly yaw: number;
}

export interface BuiltFootprintLandmark {
  readonly group: THREE.Group;
  /** World-space collision surfaces (walls). */
  readonly walls: THREE.BufferGeometry;
  readonly parts: number;
  /** Jerónimos: the mapped south portal, for the enterable interior. */
  readonly portal?: JeronimosPortal;
  /** Castle: the keep tower and the courtyard entrance beside it. */
  readonly keep?: { readonly x: number; readonly z: number; readonly top: number };
  readonly entrance?: { readonly x: number; readonly z: number; readonly heading: number };
  dispose(): void;
}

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
  const sculptedCore = sculpts?.has("castelo") ? sculpts.model("castelo", 900) : undefined;
  const pieces: THREE.Object3D[] = [];
  const isCore = (id: string) =>
    id === "relation/19072300" || id.startsWith("relation/19072300#") || id === "way/27022973";
  const towerParts = parts.filter((part) => part.tags.man_made === "tower");
  const keepPart = parts.find((part) => /menagem/i.test(part.tags.name ?? "")) ?? towerParts[0];
  const keepWorld = { x: CASTLE_CENTRE.x - 2, z: CASTLE_CENTRE.z - 18.3 };
  const samples: number[] = [];
  for (const point of [CASTLE_CENTRE, ...parts.flatMap((part) => part.footprint.outer)]) {
    const height = sampler.getHeightAt(point.x, point.z);
    if (height !== undefined && Number.isFinite(height)) samples.push(height);
  }
  samples.sort((a, b) => a - b);
  const baseY = samples.length ? samples[Math.floor(samples.length / 2)]! : 90;
  let keep: { x: number; z: number; top: number } | undefined;
  if (sculptedCore) {
    sculptedCore.position.set(CASTLE_CENTRE.x, baseY, CASTLE_CENTRE.z);
    pieces.push(sculptedCore);
    keep = { x: keepWorld.x, z: keepWorld.z, top: baseY + 23.4 };
  }
  parts.forEach((part, index) => {
    const ring = ringOf(part);
    if (ring.length < 3) return;
    const ground = groundRange(ring, sampler, 90);
    const tower = part.tags.man_made === "tower";
    const keepHere = part === keepPart;
    const height = keepHere ? 24 : tower ? 17 : 11;
    const top = ground.max + height;
    const colour = CASTLE_STONE[index % CASTLE_STONE.length]!;
    walls.prism(ring, ground.min - 4, top, colour, null, part.footprint.holes);
    if (sculptedCore && (isCore(part.id) || keepHere)) {
      if (keepHere) walls.box(keepWorld.x, baseY + 10, keepWorld.z, 5.5, 12, 5.5, 0, colour);
      return;
    }
    if (tower && sculpts) {
      const bell = part.tags["tower:type"] === "bell_tower";
      const name = bell ? "castelo-belltower" : "castelo-tower";
      if (sculpts.has(name)) {
        const c = centroid(ring);
        const xs = ring.map((p) => p.x);
        const zs = ring.map((p) => p.z);
        const extent = Math.max(
          Math.max(...xs) - Math.min(...xs),
          Math.max(...zs) - Math.min(...zs),
        );
        const scale = Math.min(1.8, Math.max(0.55, extent / (bell ? 6.2 : 10.2)));
        let longest = 0;
        let yaw = 0;
        for (let i = 0; i < ring.length; i++) {
          const a = ring[i]!;
          const b = ring[(i + 1) % ring.length]!;
          const len = Math.hypot(b.x - a.x, b.z - a.z);
          if (len > longest) {
            longest = len;
            yaw = Math.atan2(b.x - a.x, b.z - a.z) - Math.PI / 2;
          }
        }
        const model = sculpts.model(name, 800);
        model.position.set(c.x, ground.max - 0.2, c.z);
        model.rotation.y = yaw;
        model.scale.setScalar(scale);
        pieces.push(model);
        if (!keep) keep = { x: c.x, z: c.z, top: ground.max + (bell ? 17.4 : 14.5) * scale };
        return;
      }
    }
    kit.prism(ring, ground.min - 4, top, colour, "#8f8574", part.footprint.holes);
    // Parapet lip, then merlons around the whole top.
    kit.merlons(ring, top, "#c9bea8", tower ? 2.2 : 2.6, 1, 1.3);
    for (const hole of part.footprint.holes)
      kit.merlons(hole, top, "#c9bea8", tower ? 2.2 : 2.6, 1, 1.3);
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
    if (keepHere || (!keep && tower)) {
      const c = centroid(ring);
      keep = { x: c.x, z: c.z, top: top + 1.3 };
    }
  });
  let entrance: { x: number; z: number; heading: number } | undefined;
  if (keep) {
    const ring = keepPart ? ringOf(keepPart) : [];
    const dx = CASTLE_CENTRE.x - keep.x;
    const dz = CASTLE_CENTRE.z - keep.z;
    const length = Math.hypot(dx, dz) || 1;
    const dir = { x: dx / length, z: dz / length };
    let reach = 0;
    for (const p of ring) reach = Math.max(reach, (p.x - keep.x) * dir.x + (p.z - keep.z) * dir.z);
    const distance = Math.max(reach, 3.5) + 2.5;
    const x = keep.x + dir.x * distance;
    const z = keep.z + dir.z * distance;
    entrance = { x, z, heading: Math.atan2(dir.x, dir.z) };
  }
  // Flag on the keep: an original two-field banner on a pole (the sculpt carries its own).
  const flag = new MeshKit();
  if (keep && !sculptedCore) {
    flag.box(keep.x, keep.top + 5, keep.z, 0.08, 5, 0.08, 0, "#d8d3c6");
    flag.box(keep.x + 1.25, keep.top + 8.6, keep.z, 1.25, 1.2, 0.04, 0, "#1f6b3a");
    flag.box(keep.x + 3.6, keep.top + 8.6, keep.z, 1.1, 1.2, 0.04, 0, "#c22c2c");
  }
  const group = new THREE.Group();
  group.name = "castelo-de-sao-jorge";
  const geometry = kit.build();
  const flagGeometry = flag.build();
  group.add(
    kitMesh(geometry, materials.matte, "castelo:stone"),
    ...pieces,
    kitMesh(flagGeometry, materials.matte, "castelo:flag", false),
  );
  const wallGeometry = walls.build();
  return {
    group,
    walls: wallGeometry,
    parts: parts.length,
    keep,
    entrance,
    dispose() {
      sculpts?.dispose();
      geometry.dispose();
      flagGeometry.dispose();
      wallGeometry.dispose();
    },
  };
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
  const sculpted = sculpts?.has("jeronimos-bay") ? sculpts : undefined;
  const bays: { ring: readonly Vec2[]; church: boolean; ground: number }[] = [];
  let church: { ring: readonly Vec2[]; top: number; ground: number } | undefined;
  let portal: JeronimosPortal | undefined;
  for (const part of parts) {
    const ring = ringOf(part);
    if (ring.length < 3) continue;
    const ground = groundRange(ring, sampler, 8);
    const isChurch = part.tags.building === "church" || part.id === "relation/11318402";
    const top = ground.max + (sculpted ? (isChurch ? 24 : 16.1) : isChurch ? 25 : 17);
    kit.prism(ring, ground.min - 3, top, sculpted ? "#ddd3bb" : LIMESTONE, "#b9a98a");
    walls.prism(ring, ground.min - 3, top, LIMESTONE, null);
    if (isChurch) church = { ring, top, ground: ground.max };
    if (sculpted) {
      bays.push({ ring, church: isChurch, ground: ground.max });
      continue;
    }
    // Cornice band.
    const area = signedArea(ring);
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!;
      const b = ring[(i + 1) % ring.length]!;
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      if (len < 2) continue;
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
  }
  // Domed bell tower at the church's west end and the south portal.
  if (church && !sculpted) {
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
      const yaw = Math.atan2(b.x - a.x, b.z - a.z) - Math.PI / 2;
      portal = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, nx: n.x, nz: n.z, yaw };
      const x = (a.x + b.x) / 2 + n.x * 0.8;
      const z = (a.z + b.z) / 2 + n.z * 0.8;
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
  const geometry = kit.build();
  group.add(kitMesh(geometry, materials.matte, "jeronimos:stone"));
  if (sculpted) {
    const dressed = dressJeronimos(bays, sampler, sculpted, walls);
    group.add(...dressed.parts);
    portal = dressed.portal;
  }
  const wallGeometry = walls.build();
  return {
    group,
    walls: wallGeometry,
    parts: parts.length,
    portal,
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
  readonly yaw: number;
  readonly length: number;
}

/** Where a tile boundary cut a footprint: no wall stands there. */
const onTileEdge = (a: number, b: number) =>
  Math.abs(a - b) < 0.05 && Math.abs(a - Math.round(a / 250) * 250) < 0.05;

/** The church's south side, which the map cuts into short walls at every buttress. */
function southFront(edges: readonly WallEdge[]) {
  const walls = edges.filter(({ n, length }) => n.z > 0.8 && length > 1);
  if (!walls.length) return undefined;
  const ends = walls.flatMap(({ a, b }) => [a, b]);
  const west = ends.reduce((best, p) => (p.x < best.x ? p : best));
  const east = ends.reduce((best, p) => (p.x > best.x ? p : best));
  const x = west.x + (east.x - west.x) * 0.36;
  const spans = walls.filter(({ a, b }) => Math.min(a.x, b.x) <= x && Math.max(a.x, b.x) >= x);
  const south = (wall: WallEdge) => Math.max(wall.a.z, wall.b.z);
  const wall = spans.sort((p, q) => south(q) - south(p))[0] ?? walls[0]!;
  const t = Math.min(1, Math.max(0, (x - wall.a.x) / (wall.b.x - wall.a.x || 1)));
  return {
    door: {
      x: wall.a.x + (wall.b.x - wall.a.x) * t,
      z: wall.a.z + (wall.b.z - wall.a.z) * t,
    },
    west,
    n: wall.n,
    yaw: wall.yaw,
  };
}

/** Hangs the sculpted bays, south portal and bell tower on the mapped walls. */
function dressJeronimos(
  outlines: readonly { ring: readonly Vec2[]; church: boolean; ground: number }[],
  sampler: TerrainSampler,
  sculpts: SculptSource,
  walls: MeshKit,
): { parts: THREE.Object3D[]; portal?: JeronimosPortal } {
  const parts: THREE.Object3D[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  const pieces = outlines.map(({ ring, church, ground }) => {
    const area = signedArea(ring);
    const edges = ring.flatMap((a, i): WallEdge[] => {
      const b = ring[(i + 1) % ring.length]!;
      if (onTileEdge(a.x, b.x) || onTileEdge(a.z, b.z)) return [];
      const n = outwardNormal(a, b, area);
      // The sculpts face −Z.
      const yaw = Math.atan2(-n.x, -n.z);
      return [{ a, b, n, yaw, length: Math.hypot(b.x - a.x, b.z - a.z) }];
    });
    return { church, ground, edges };
  });
  // Tiles cut the church in two; its south front is judged as a whole.
  const south = southFront(pieces.flatMap(({ church, edges }) => (church ? edges : [])));
  const door = south?.door;
  for (const { church, ground, edges } of pieces) {
    const width = church ? 6.4 : 5.2;
    const places: THREE.Matrix4[] = [];
    for (const edge of edges) {
      const { a, b, yaw, length } = edge;
      if (length < width * 0.6) continue;
      const count = Math.max(1, Math.round(length / width));
      const turn = new THREE.Quaternion().setFromAxisAngle(up, yaw);
      const scale = new THREE.Vector3(length / count / width, 1, 1);
      for (let k = 0; k < count; k++) {
        const t = (k + 0.5) / count;
        const at = new THREE.Vector3(a.x + (b.x - a.x) * t, ground, a.z + (b.z - a.z) * t);
        if (church && door && edge.n.z > 0.5 && Math.hypot(at.x - door.x, at.z - door.z) < 8.4)
          continue;
        places.push(new THREE.Matrix4().compose(at, turn, scale));
      }
    }
    parts.push(...sculpts.rows(church ? "jeronimos-church" : "jeronimos-bay", places, 75));
  }
  if (south && door) {
    const ground = Math.max(...pieces.filter(({ church }) => church).map((piece) => piece.ground));
    const { n, yaw, west } = south;
    const portal = sculpts.model("jeronimos-portal", 170);
    const foot = sampler.getHeightAt(door.x + n.x * 2, door.z + n.z * 2) ?? ground;
    portal.position.set(door.x, Math.min(foot, ground), door.z);
    portal.rotation.y = yaw;
    // The tower stands at the west end of the south front, a little proud of it.
    const x = west.x + n.z * 4 - n.x * 4.6;
    const z = west.z - n.x * 4 - n.z * 4.6;
    const tower = sculpts.model("jeronimos-tower", 240);
    tower.position.set(x, ground, z);
    tower.rotation.y = yaw;
    walls.box(x, ground + 18, z, 5.6, 18, 5.6, yaw, LIMESTONE);
    parts.push(portal, tower);
  }
  return {
    parts,
    portal:
      south && door
        ? { x: door.x, z: door.z, nx: south.n.x, nz: south.n.z, yaw: south.yaw }
        : undefined,
  };
}

/**
 * Praça do Comércio arcades: ground-floor arch rows and an attic cornice laid
 * along the plaza-facing facades of the mapped yellow Pombaline wings.
 */
export const PRACA_CENTRE: Vec2 = { x: -24.15, z: -9.15 };

export interface ArcadeFacade {
  readonly a: Vec2;
  readonly b: Vec2;
  readonly normal: Vec2;
  readonly height: number;
}

export function pracaFacades(buildings: Iterable<GeoArea>): ArcadeFacade[] {
  const result: ArcadeFacade[] = [];
  for (const building of buildings) {
    if ((building.tags["building:colour"] ?? "").toLowerCase() !== "#dbbe39") continue;
    const ring = ringOf(building);
    const area = signedArea(ring);
    const height = Number.parseFloat(building.tags.height ?? "17") || 17;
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
      result.push({ a, b, normal: n, height });
    }
  }
  return result;
}

export function buildPracaArcadeSkins(
  facades: readonly ArcadeFacade[],
  sampler: TerrainSampler,
  materials: KitMaterials,
): BuiltFootprintLandmark {
  const kit = new MeshKit();
  for (const { a, b, normal: n } of facades) {
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const yaw = Math.atan2(b.x - a.x, b.z - a.z) - Math.PI / 2;
    const ground = sampler.getHeightAt((a.x + b.x) / 2 + n.x * 3, (a.z + b.z) / 2 + n.z * 3) ?? 3;
    const bay = 5.6;
    const bays = Math.max(1, Math.floor(len / bay));
    const off = (t: number, out: number) => ({
      x: a.x + (b.x - a.x) * t + n.x * out,
      z: a.z + (b.z - a.z) * t + n.z * out,
    });
    // Arcade gallery: piers with round arches, dark gallery behind.
    const mid = off(0.5, 0.05);
    kit.box(mid.x, ground + 3.1, mid.z, len / 2, 3.1, 0.04, yaw, "#3b352b");
    for (let k = 0; k <= bays; k++) {
      const p = off(k / bays, 0.55);
      kit.box(p.x, ground + 2.6, p.z, 0.75, 2.6, 0.55, yaw, "#e9dcb0");
    }
    for (let k = 0; k < bays; k++) {
      const p = off((k + 0.5) / bays, 0.55);
      // Stepped round arch head.
      for (let s = 0; s < 4; s++) {
        const w = (bay / 2 - 0.75) * Math.cos((s / 4) * (Math.PI / 2));
        kit.box(p.x, ground + 5.25 + s * 0.42, p.z, bay / 2 - w, 0.21, 0.5, yaw, "#e9dcb0");
      }
    }
    // Entablature over the arcade and a white cornice at the eaves.
    const band = off(0.5, 0.6);
    kit.box(band.x, ground + 7.3, band.z, len / 2, 0.55, 0.62, yaw, "#f1e7cc");
    const cornice = off(0.5, 0.35);
    kit.box(cornice.x, ground + 16.4, cornice.z, len / 2 + 0.3, 0.45, 0.5, yaw, "#f4ecd6");
  }
  const group = new THREE.Group();
  group.name = "praca-arcades";
  const geometry = kit.build();
  group.add(kitMesh(geometry, materials.matte, "praca:arcades"));
  return {
    group,
    walls: new THREE.BufferGeometry(),
    parts: facades.length,
    dispose() {
      geometry.dispose();
    },
  };
}
