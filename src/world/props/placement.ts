import type { GeoArea, RoadEdge, TerrainSampler, Vec2, WorldChunk } from "../../contracts";
import { roadProfile, sourceWayOf } from "../roads";
import { headingToRoad, isCarriageway } from "./roadside";
import type { TreeInstance, TreeSpecies } from "./vegetation";

/** Municipal inventory entry: game position and category. */
export type InventoryPoint = readonly [x: number, z: number, type: number];

export interface PlacedLamp extends Vec2 {
  readonly y: number;
  readonly heading: number;
  readonly kind: number;
}

type Box = readonly [minX: number, minZ: number, maxX: number, maxZ: number];

interface Strip {
  readonly a: Vec2;
  readonly b: Vec2;
  readonly half: number;
  readonly drivable: boolean;
}

interface Zone {
  readonly box: Box;
  readonly area: GeoArea;
}

function boxOf(points: readonly Vec2[]): Box {
  let box: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { x, z } of points) {
    box = [Math.min(box[0], x), Math.min(box[1], z), Math.max(box[2], x), Math.max(box[3], z)];
  }
  return box;
}

function insideRing(x: number, z: number, ring: readonly Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!;
    const b = ring[j]!;
    if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

function covers({ box, area }: Zone, x: number, z: number): boolean {
  if (x < box[0] || z < box[1] || x > box[2] || z > box[3]) return false;
  const { outer, holes } = area.footprint;
  return insideRing(x, z, outer) && !holes.some((hole) => insideRing(x, z, hole));
}

const zonesOf = (areas: readonly GeoArea[]): Zone[] =>
  areas.map((area) => ({ area, box: boxOf(area.footprint.outer) }));

/** Repeatable 0..1 value for a grid cell or position. */
export function scatterHash(x: number, z: number, salt = 0): number {
  let value =
    Math.imul(Math.round(x) ^ 0x5bd1e995, 0x27d4eb2d) ^ Math.imul(Math.round(z), 0x165667b1);
  value = Math.imul(value ^ (value >>> 15) ^ Math.imul(salt + 1, 0x9e3779b1), 0x85ebca6b);
  value = Math.imul(value ^ (value >>> 13), 0xc2b2ae35);
  return ((value ^ (value >>> 16)) >>> 0) / 4294967296;
}

/** Reach of the grid that finds the streets beside a point. */
const CELL = 16;

export type Placer = ReturnType<typeof createPlacer>;

/** Answers, for one tile, where a prop can stand. */
export function createPlacer(
  chunk: WorldChunk,
  terrain: TerrainSampler,
  mappedWidths?: ReadonlyMap<string, number>,
) {
  const buildings = zonesOf(chunk.buildings);
  const water = zonesOf(chunk.water);
  const streets = new Map<string, Strip[]>();
  const key = (x: number, z: number) => `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
  const addStrip = (strip: Strip) => {
    const pad = strip.half + 1.5;
    const { a, b } = strip;
    const first = [Math.min(a.x, b.x) - pad, Math.min(a.z, b.z) - pad].map((v) =>
      Math.floor(v / CELL),
    );
    const end = [Math.max(a.x, b.x) + pad, Math.max(a.z, b.z) + pad].map((v) =>
      Math.floor(v / CELL),
    );
    for (let i = first[0]!; i <= end[0]!; i++) {
      for (let j = first[1]!; j <= end[1]!; j++) {
        const cell = `${i},${j}`;
        const known = streets.get(cell);
        if (known) known.push(strip);
        else streets.set(cell, [strip]);
      }
    }
  };
  for (const road of chunk.roads) {
    if (road.tunnel) continue;
    const way = sourceWayOf(road);
    const half =
      roadProfile(road, way === undefined ? undefined : mappedWidths?.get(way)).width / 2;
    for (let i = 1; i < road.points.length; i++) {
      // A deck overhead still needs its supports and ramps kept clear.
      addStrip({ a: road.points[i - 1]!, b: road.points[i]!, half, drivable: isCarriageway(road) });
    }
  }

  /** Overlap with the nearest offending street and the way out of it. */
  function intrusion(x: number, z: number, clearance: number, paths: boolean) {
    let worst: { depth: number; outX: number; outZ: number } | undefined;
    for (const { a, b, half, drivable } of streets.get(key(x, z)) ?? []) {
      if (!drivable && !paths) continue;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const squared = dx * dx + dz * dz;
      if (!squared) continue;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / squared));
      const outX = x - a.x - dx * t;
      const outZ = z - a.z - dz * t;
      const distance = Math.hypot(outX, outZ);
      const depth = half + clearance - distance;
      if (depth <= 0.001 || (worst && depth <= worst.depth)) continue;
      const length = Math.sqrt(squared);
      worst =
        distance > 1e-3
          ? { depth, outX: outX / distance, outZ: outZ / distance }
          : { depth, outX: -dz / length, outZ: dx / length };
    }
    return worst;
  }

  const built = (x: number, z: number) => buildings.some((zone) => covers(zone, x, z));
  const wet = (x: number, z: number) => water.some((zone) => covers(zone, x, z));
  const { bounds } = chunk;
  const onTile = (x: number, z: number) =>
    x >= bounds.minX && x <= bounds.maxX && z >= bounds.minZ && z <= bounds.maxZ;

  return {
    chunk,
    terrain,
    built,
    /** Clear of streets, walls and water without moving. */
    free(x: number, z: number, clearance: number) {
      return !intrusion(x, z, clearance, true) && !built(x, z) && !wet(x, z);
    },
    /**
     * The surveyed point, or the nearest kerb when the drawn street is wider
     * than the real one. Undefined when nothing within `reach` is free.
     */
    settle(point: Vec2, clearance: number, reach = 3.5): Vec2 | undefined {
      let { x, z } = point;
      for (let attempt = 0; attempt < 5; attempt++) {
        const bad = intrusion(x, z, clearance, false);
        if (!bad) break;
        x += bad.outX * (bad.depth + 0.02);
        z += bad.outZ * (bad.depth + 0.02);
      }
      if (Math.hypot(x - point.x, z - point.z) > reach || !onTile(x, z)) return undefined;
      if (intrusion(x, z, clearance, false) || wet(x, z)) return undefined;
      for (const [dx, dz] of [
        [0, 0],
        [clearance, 0],
        [-clearance, 0],
        [0, clearance],
        [0, -clearance],
      ] as const) {
        if (built(x + dx, z + dz)) return undefined;
      }
      return { x, z };
    },
    /** Lowest ground under a base of this radius, so no side of it floats. */
    footing(x: number, z: number, radius: number): number | undefined {
      const middle = terrain.getHeightAt(x, z);
      if (middle === undefined) return undefined;
      let low = middle;
      for (const [dx, dz] of [
        [radius, 0],
        [-radius, 0],
        [0, radius],
        [0, -radius],
      ] as const) {
        low = Math.min(low, terrain.getHeightAt(x + dx, z + dz) ?? middle);
      }
      return Math.max(low, middle - 0.3);
    },
  };
}

const streetSpecies: readonly TreeSpecies[] = [
  "broadleaf",
  "jacaranda",
  "stone-pine",
  "eucalyptus",
];

/** Half the crown width of each species at scale 1. */
const CROWN: Readonly<Record<TreeSpecies, number>> = {
  jacaranda: 3.5,
  broadleaf: 3.1,
  "stone-pine": 4.6,
  eucalyptus: 2.6,
};

/** Most trees one tile plants from the inventory; a handful of parks list more. */
const MOST_STREET_TREES = 220;

/** Surveyed trees, moved off the drawn carriageway and pruned back from walls. */
export function placeStreetTrees(
  points: readonly InventoryPoint[],
  placer: Placer,
): TreeInstance[] {
  const step = Math.max(1, points.length / MOST_STREET_TREES);
  const trees: TreeInstance[] = [];
  for (let index = 0; index < points.length; index += step) {
    const [pointX, pointZ, kind] = points[Math.floor(index)]!;
    const spot = placer.settle({ x: pointX, z: pointZ }, 0.65);
    if (!spot) continue;
    const y = placer.footing(spot.x, spot.z, 0.3);
    if (y === undefined) continue;
    const variation = scatterHash(pointX * 10, pointZ * 10);
    const species = streetSpecies[kind] ?? "broadleaf";
    let scale = 0.66 + 0.42 * variation;
    for (let around = 0; around < 8; around++) {
      const a = (around / 8) * Math.PI * 2;
      const reach = CROWN[species] * scale * 0.8;
      if (placer.built(spot.x + Math.cos(a) * reach, spot.z + Math.sin(a) * reach))
        scale = Math.max(0.46, scale * 0.86);
    }
    trees.push({ species, ...spot, y, heading: variation * Math.PI * 2, scale });
  }
  return trees;
}

const isWood = ({ tags }: GeoArea) =>
  tags.natural === "wood" || tags.natural === "scrub" || tags.landuse === "forest";

/** Mapped uses that stay open even inside a wooded reserve. */
const isOpen = ({ tags }: GeoArea) =>
  !isWood({ tags } as GeoArea) &&
  (!!tags.landuse ||
    !!tags.natural ||
    /^(?:pitch|garden|playground|sports_centre|golf_course|track|stadium|swimming_pool)$/u.test(
      tags.leisure ?? "",
    ));

/** Metres between neighbouring woodland trees before each is shifted at random. */
const WOOD_SPACING = 8;

/**
 * Even woodland over every mapped wood, thicket and nature reserve. One grid
 * covers the whole city, so stands continue across tiles and a tile grows the
 * same trees whatever its level of detail.
 */
export function placeWoodland(placer: Placer, taken: readonly Vec2[] = []): TreeInstance[] {
  const { landuse, bounds } = placer.chunk;
  const woods = zonesOf(landuse.filter(isWood));
  const reserves = zonesOf(landuse.filter(({ tags }) => tags.leisure === "nature_reserve"));
  if (!woods.length && !reserves.length) return [];
  const open = zonesOf(landuse.filter(isOpen));
  const trees: TreeInstance[] = [];
  const first = [bounds.minX, bounds.minZ].map((v) => Math.floor(v / WOOD_SPACING) - 1);
  const end = [bounds.maxX, bounds.maxZ].map((v) => Math.ceil(v / WOOD_SPACING) + 1);
  for (let i = first[0]!; i <= end[0]!; i++) {
    for (let j = first[1]!; j <= end[1]!; j++) {
      const x = (i + 0.5 + (scatterHash(i, j, 1) - 0.5) * 0.72) * WOOD_SPACING;
      const z = (j + 0.5 + (scatterHash(i, j, 2) - 0.5) * 0.72) * WOOD_SPACING;
      if (x < bounds.minX || x >= bounds.maxX || z < bounds.minZ || z >= bounds.maxZ) continue;
      const wood = woods.find((zone) => covers(zone, x, z));
      if (!wood) {
        if (!reserves.some((zone) => covers(zone, x, z))) continue;
        if (open.some((zone) => covers(zone, x, z))) continue;
      }
      const thicket = wood?.area.tags.natural === "scrub";
      const chance = scatterHash(i, j, 3);
      if (chance > (thicket ? 0.45 : 0.93)) continue;
      if (!placer.free(x, z, 1.3)) continue;
      if (taken.some((tree) => (tree.x - x) ** 2 + (tree.z - z) ** 2 < 25)) continue;
      const y = placer.footing(x, z, 0.3);
      if (y === undefined) continue;
      // Stands of one species some 60 m across, with strays between them.
      const stand = scatterHash(
        Math.floor(i / 7 + scatterHash(i, j, 4) * 0.8),
        Math.floor(j / 7 + scatterHash(i, j, 5) * 0.8),
        6,
      );
      const species: TreeSpecies =
        stand < 0.46 ? "stone-pine" : stand < 0.72 ? "broadleaf" : "eucalyptus";
      const size = scatterHash(i, j, 7);
      trees.push({
        species,
        x,
        y,
        z,
        heading: scatterHash(i, j, 8) * Math.PI * 2,
        scale: thicket ? 0.45 + 0.25 * size : 0.78 + 0.4 * size,
      });
    }
  }
  return trees;
}

/** Surveyed street lights at the kerb, their arms over the street. */
export function placeLamps(
  points: readonly InventoryPoint[],
  placer: Placer,
  roads: readonly RoadEdge[],
): PlacedLamp[] {
  return points.flatMap(([pointX, pointZ, kind]) => {
    const spot = placer.settle({ x: pointX, z: pointZ }, 0.35);
    if (!spot) return [];
    const y = placer.footing(spot.x, spot.z, 0.15);
    if (y === undefined) return [];
    // A lamp in a park may face anywhere.
    const heading =
      headingToRoad(spot, roads) ?? Math.floor(scatterHash(pointX, pointZ, 9) * 4) * (Math.PI / 2);
    return [{ ...spot, y, heading, kind }];
  });
}
