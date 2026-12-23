import type { GeoArea, RoadClass, Vec2, Vec3, WorldChunk } from "../../contracts";

/** The five ground materials blended by the terrain shader. */
export type TerrainSurface = "asphalt" | "calcada" | "grass" | "forest" | "dirt";

export const TERRAIN_SURFACES: readonly TerrainSurface[] = [
  "asphalt",
  "calcada",
  "grass",
  "forest",
  "dirt",
];

export interface TerrainSplatWeights {
  readonly asphalt: number;
  readonly calcada: number;
  readonly grass: number;
  readonly forest: number;
  readonly dirt: number;
}

/** How far from a building the ground still takes after it. */
export const BUILDING_REACH_M = 36;

export interface Box2 {
  readonly minX: number;
  readonly minZ: number;
  readonly maxX: number;
  readonly maxZ: number;
}

interface SplatRoad {
  readonly points: readonly Vec2[];
  readonly box: Box2;
  readonly halfWidth: number;
  readonly sidewalkWidth: number;
  readonly surface: "asphalt" | "calcada" | "dirt";
}

interface SplatArea {
  readonly area: GeoArea;
  readonly box: Box2;
  readonly surface: TagSurface | undefined;
  readonly size: number;
}

export interface SplatContext {
  readonly roads: readonly SplatRoad[];
  readonly areas: readonly SplatArea[];
  /** Building outlines whose surroundings are paved; empty keeps open ground green. */
  readonly buildings?: readonly Box2[];
  /** Leave land away from buildings unpaved inside built-up land use. */
  readonly openPlots?: boolean;
}

/** What stands just outside a chunk and still colours the ground within it. */
export interface SplatSurroundings {
  readonly buildings: readonly Box2[];
  readonly roads: readonly { readonly class: RoadClass; readonly points: readonly Vec2[] }[];
}

const GRASS: TerrainSplatWeights = {
  asphalt: 0,
  calcada: 0,
  grass: 1,
  forest: 0,
  dirt: 0,
};

/** Unmapped ground between city buildings: worn limestone, not lawn. */
const OPEN_PLOT: TerrainSplatWeights = {
  asphalt: 0,
  calcada: 0.04,
  grass: 0.72,
  forest: 0.02,
  dirt: 0.22,
};
const COURTYARD: TerrainSplatWeights = {
  asphalt: 0.05,
  calcada: 0.85,
  grass: 0,
  forest: 0,
  dirt: 0.1,
};

function mix(
  from: TerrainSplatWeights,
  to: TerrainSplatWeights,
  amount: number,
): TerrainSplatWeights {
  const t = clamp01(amount);
  return {
    asphalt: lerp(from.asphalt, to.asphalt, t),
    calcada: lerp(from.calcada, to.calcada, t),
    grass: lerp(from.grass, to.grass, t),
    forest: lerp(from.forest, to.forest, t),
    dirt: lerp(from.dirt, to.dirt, t),
  };
}

function normalize(weights: TerrainSplatWeights): TerrainSplatWeights {
  const total = weights.asphalt + weights.calcada + weights.grass + weights.forest + weights.dirt;
  if (!(total > 1e-6)) return GRASS;
  return {
    asphalt: weights.asphalt / total,
    calcada: weights.calcada / total,
    grass: weights.grass / total,
    forest: weights.forest / total,
    dirt: weights.dirt / total,
  };
}

/** Packed vertex attribute: asphalt, calçada, grass, forest. Dirt is the remainder. */
export function packSplatWeights(weights: TerrainSplatWeights): [number, number, number, number] {
  const w = normalize(weights);
  const packed: [number, number, number, number] = [w.asphalt, w.calcada, w.grass, w.forest];
  for (let i = 0; i < packed.length; i++) packed[i] = clamp01(packed[i] as number);
  return packed;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

export function smoothstep(edge0: number, edge1: number, value: number): number {
  if (edge0 === edge1) return value < edge0 ? 0 : 1;
  const t = clamp01((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/** Half-width in metres of the paved carriageway for a road class. */
export function roadHalfWidth(roadClass: RoadClass): number {
  switch (roadClass) {
    case "motorway":
      return 8;
    case "trunk":
      return 7.5;
    case "primary":
      return 6.5;
    case "secondary":
      return 5.5;
    case "tertiary":
      return 4.5;
    case "residential":
      return 3.5;
    case "unclassified":
      return 3.2;
    case "service":
      return 2.5;
    case "living_street":
      return 2.75;
    case "pedestrian":
      return 2.5;
    case "path":
      return 1.1;
  }
}

/** Width of the calçada band beside the carriageway. */
export function roadSidewalkWidth(roadClass: RoadClass): number {
  switch (roadClass) {
    case "motorway":
    case "trunk":
      return 1.2;
    case "primary":
    case "secondary":
      return 2.2;
    case "tertiary":
    case "residential":
    case "unclassified":
      return 1.8;
    case "service":
    case "living_street":
      return 1.2;
    case "pedestrian":
      return 1;
    case "path":
      return 0.6;
  }
}

function pointsBox(points: readonly Vec2[]): Box2 {
  let minX = Number.POSITIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;
  for (const point of points) {
    if (point.x < minX) minX = point.x;
    if (point.x > maxX) maxX = point.x;
    if (point.z < minZ) minZ = point.z;
    if (point.z > maxZ) maxZ = point.z;
  }
  return { minX, minZ, maxX, maxZ };
}

function boxContains(box: Box2, x: number, z: number, padding = 0): boolean {
  return (
    x >= box.minX - padding &&
    x <= box.maxX + padding &&
    z >= box.minZ - padding &&
    z <= box.maxZ + padding
  );
}

function ringArea(ring: readonly Vec2[]): number {
  let area = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i] as Vec2;
    const b = ring[j] as Vec2;
    area += a.x * b.z - b.x * a.z;
  }
  return Math.abs(area) / 2;
}

/** Even-odd point-in-polygon test over an outer ring plus holes. */
export function pointInFootprint(
  outer: readonly Vec2[],
  holes: readonly (readonly Vec2[])[],
  x: number,
  z: number,
): boolean {
  if (!pointInRing(outer, x, z)) return false;
  for (const hole of holes) {
    if (pointInRing(hole, x, z)) return false;
  }
  return true;
}

function pointOnSegment(a: Vec2, b: Vec2, x: number, z: number): boolean {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const lengthSquared = dx * dx + dz * dz;
  if (lengthSquared < 1e-12) {
    const px = x - a.x;
    const pz = z - a.z;
    return px * px + pz * pz < 1e-14;
  }
  const t = ((x - a.x) * dx + (z - a.z) * dz) / lengthSquared;
  if (t < 0 || t > 1) return false;
  const px = x - (a.x + dx * t);
  const pz = z - (a.z + dz * t);
  return px * px + pz * pz < 1e-14;
}

function pointInRing(ring: readonly Vec2[], x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i] as Vec2;
    const b = ring[j] as Vec2;
    // A polygon that tiles the world shares its edge with the neighbouring
    // polygon. Treat the boundary as inside so both tiles classify seam
    // vertices the same way.
    if (pointOnSegment(a, b, x, z)) return true;
    const straddles = a.z > z !== b.z > z;
    if (straddles && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

/** Shortest distance in the XZ plane from a point to a polyline. */
export function distanceToPolyline(points: readonly Vec2[], x: number, z: number): number {
  if (points.length === 0) return Number.POSITIVE_INFINITY;
  if (points.length === 1) {
    const only = points[0] as Vec2;
    return Math.hypot(x - only.x, z - only.z);
  }
  let best = Number.POSITIVE_INFINITY;
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i] as Vec2;
    const b = points[i + 1] as Vec2;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const lengthSquared = dx * dx + dz * dz;
    const t =
      lengthSquared > 1e-12 ? clamp01(((x - a.x) * dx + (z - a.z) * dz) / lengthSquared) : 0;
    const px = x - (a.x + dx * t);
    const pz = z - (a.z + dz * t);
    const distanceSquared = px * px + pz * pz;
    if (distanceSquared < best) best = distanceSquared;
  }
  return Math.sqrt(best);
}

function tagValue(tags: Readonly<Record<string, string>>, key: string): string | undefined {
  const value = tags[key];
  return value ? value.toLowerCase() : undefined;
}

interface TagSurface {
  readonly weights: TerrainSplatWeights;
  readonly priority: number;
  readonly strength: number;
}

function classifyAreaTags(tags: Readonly<Record<string, string>>): TagSurface | undefined {
  const surface = tagValue(tags, "surface");
  if (surface) {
    if (["asphalt", "paved", "concrete", "concrete:plates"].includes(surface)) {
      return { weights: { ...GRASS, asphalt: 1, grass: 0 }, priority: 5, strength: 0.95 };
    }
    if (["cobblestone", "sett", "paving_stones", "unhewn_cobblestone"].includes(surface)) {
      return { weights: { ...GRASS, calcada: 1, grass: 0 }, priority: 5, strength: 0.95 };
    }
    if (surface === "fine_gravel") {
      return { weights: { ...GRASS, grass: 0, dirt: 1 }, priority: 5, strength: 0.98 };
    }
    if (["grass", "ground", "earth", "dirt", "gravel", "compacted"].includes(surface)) {
      const weights = surface === "grass" ? { ...GRASS } : { ...GRASS, grass: 0.4, dirt: 0.6 };
      return { weights, priority: 5, strength: 0.9 };
    }
  }

  const landuse = tagValue(tags, "landuse");
  const natural = tagValue(tags, "natural");
  const leisure = tagValue(tags, "leisure");
  const place = tagValue(tags, "place");
  const amenity = tagValue(tags, "amenity");

  if (natural === "wood" || natural === "scrub" || landuse === "forest") {
    return {
      weights: { ...GRASS, grass: 0.1, forest: 0.9 },
      priority: 4,
      strength: 0.9,
    };
  }
  if (
    natural === "bare_rock" ||
    natural === "scree" ||
    natural === "sand" ||
    natural === "shingle" ||
    landuse === "quarry"
  ) {
    return {
      weights: { ...GRASS, grass: 0.1, dirt: 0.9 },
      priority: 4,
      strength: 0.9,
    };
  }
  if (
    landuse === "farmland" ||
    landuse === "orchard" ||
    landuse === "vineyard" ||
    landuse === "allotments"
  ) {
    return {
      weights: { ...GRASS, grass: 0.35, dirt: 0.65 },
      priority: 3,
      strength: 0.8,
    };
  }
  if (
    landuse === "grass" ||
    landuse === "meadow" ||
    landuse === "village_green" ||
    landuse === "recreation_ground" ||
    natural === "grassland" ||
    natural === "heath" ||
    leisure === "park" ||
    leisure === "garden" ||
    leisure === "playground" ||
    leisure === "pitch" ||
    leisure === "golf_course"
  ) {
    return { weights: { ...GRASS }, priority: 4, strength: 0.7 };
  }
  if (place === "square" || amenity === "parking") {
    return {
      weights: { ...GRASS, asphalt: 0.2, calcada: 0.66, grass: 0.1, dirt: 0.04 },
      priority: 3,
      strength: 0.85,
    };
  }
  if (
    landuse === "residential" ||
    landuse === "commercial" ||
    landuse === "retail" ||
    landuse === "industrial" ||
    landuse === "railway" ||
    landuse === "construction" ||
    landuse === "harbour" ||
    landuse === "port"
  ) {
    return {
      weights: { ...GRASS, asphalt: 0.24, calcada: 0.68, grass: 0.06, dirt: 0.02 },
      priority: 2,
      strength: 0.75,
    };
  }
  return undefined;
}

/**
 * Build the per-chunk surface classification context. `beyond` holds what stands
 * just outside the tile, so the ground does not change colour along its edge.
 */
export function createSplatContext(
  chunk: WorldChunk,
  options: { readonly meshedRoads?: boolean; readonly beyond?: SplatSurroundings } = {},
): SplatContext {
  const roads: SplatRoad[] = [];
  // Bridges and tunnels do not paint the terrain beneath them.
  const painted = chunk.roads.filter((road) => !road.bridge && !road.tunnel);
  for (const road of [...painted, ...(options.beyond?.roads ?? [])]) {
    if (road.points.length < 2) continue;
    const points = road.points;
    const surface: SplatRoad["surface"] =
      road.class === "pedestrian" || (options.meshedRoads && road.class !== "path")
        ? "calcada"
        : road.class === "path"
          ? "dirt"
          : "asphalt";
    roads.push({
      points,
      box: pointsBox(points),
      halfWidth: roadHalfWidth(road.class),
      sidewalkWidth: roadSidewalkWidth(road.class),
      surface,
    });
  }

  const areas: SplatArea[] = [];
  for (const area of chunk.landuse) {
    const outer = area.footprint.outer;
    if (outer.length < 3) continue;
    areas.push({
      area,
      box: pointsBox(outer),
      surface: classifyAreaTags(area.tags),
      size: ringArea(outer),
    });
  }
  const buildings = options.meshedRoads
    ? chunk.buildings
        .filter((building) => building.footprint.outer.length > 2)
        .map((building) => pointsBox(building.footprint.outer))
        .concat(options.beyond?.buildings ?? [])
    : [];
  return { roads, areas, buildings, openPlots: options.meshedRoads ?? false };
}

function hash2(x: number, z: number): number {
  const value = Math.sin(x * 127.1 + z * 311.7) * 43758.5453123;
  return value - Math.floor(value);
}

/** 1 beside a building, fading to 0 over the width of a yard. */
function builtUpAt(buildings: readonly Box2[], x: number, z: number, near = 4, far = 13): number {
  let closest = far;
  let closestSquared = far * far;
  const nearSquared = near * near;
  for (const box of buildings) {
    if (!boxContains(box, x, z, closest)) continue;
    const dx = Math.max(box.minX - x, 0, x - box.maxX);
    const dz = Math.max(box.minZ - z, 0, z - box.maxZ);
    const distanceSquared = dx * dx + dz * dz;
    if (distanceSquared >= closestSquared) continue;
    if (distanceSquared <= nearSquared) return 1;
    closestSquared = distanceSquared;
    closest = Math.sqrt(distanceSquared);
  }
  return 1 - smoothstep(near, far, closest);
}

/**
 * Surface weights at a point. Priority is: authored polygon surface tags, then
 * slope shaping, then carriageways (asphalt) and their calçada margins, then a
 * deterministic variation so large areas are not uniform.
 */
export function splatWeightsAt(
  context: SplatContext,
  x: number,
  z: number,
  normal: Vec3 = { x: 0, y: 1, z: 0 },
): TerrainSplatWeights {
  let weights = GRASS;

  let bestArea: TagSurface | undefined;
  let bestAreaSize = Number.POSITIVE_INFINITY;
  for (const entry of context.areas) {
    const classified = entry.surface;
    if (!classified || !boxContains(entry.box, x, z)) continue;
    if (!pointInFootprint(entry.area.footprint.outer, entry.area.footprint.holes, x, z)) {
      continue;
    }
    if (
      !bestArea ||
      classified.priority > bestArea.priority ||
      (classified.priority === bestArea.priority && entry.size < bestAreaSize)
    ) {
      bestArea = classified;
      bestAreaSize = entry.size;
    }
  }
  // Mapped greenery stays green up to the wall; everything else is paved there.
  const builtUp = bestArea && bestArea.priority > 3 ? 0 : builtUpAt(context.buildings ?? [], x, z);
  weights = mix(weights, COURTYARD, builtUp);
  if (bestArea) weights = mix(weights, bestArea.weights, bestArea.strength);
  // "Residential" or "commercial" describes the block, not the ground. Land well
  // clear of any building is a verge or an empty plot, so it is not paved.
  if (context.openPlots && bestArea?.priority === 2) {
    const plot = 1 - builtUpAt(context.buildings ?? [], x, z, 14, BUILDING_REACH_M);
    weights = mix(weights, OPEN_PLOT, plot * 0.9);
  }

  const slope = Math.acos(Math.min(1, Math.max(-1, normal.y)));
  let asphalt = 0;
  let calcada = 0;
  let dirtPath = 0;
  for (const road of context.roads) {
    if (!boxContains(road.box, x, z, road.halfWidth + road.sidewalkWidth + 1)) continue;
    const distance = distanceToPolyline(road.points, x, z);
    if (road.surface === "asphalt") {
      const core = 1 - smoothstep(road.halfWidth, road.halfWidth + 0.55, distance);
      if (core > asphalt) asphalt = core;
      const sidewalk =
        (1 - smoothstep(road.halfWidth + 0.2, road.halfWidth + road.sidewalkWidth, distance)) *
        (1 - core);
      if (sidewalk > calcada) calcada = sidewalk;
    } else if (road.surface === "calcada") {
      const core = 1 - smoothstep(road.halfWidth, road.halfWidth + 0.9, distance);
      if (core > calcada) calcada = core;
    } else {
      const core = 1 - smoothstep(road.halfWidth, road.halfWidth + 0.8, distance);
      if (core > dirtPath) dirtPath = core;
    }
  }

  if (asphalt > 0) {
    const scale = 1 - asphalt;
    weights = {
      asphalt: weights.asphalt * scale + asphalt,
      calcada: weights.calcada * scale,
      grass: weights.grass * scale,
      forest: weights.forest * scale,
      dirt: weights.dirt * scale,
    };
  }
  if (calcada > 0) {
    const scale = 1 - calcada;
    weights = {
      asphalt: weights.asphalt * scale,
      calcada: weights.calcada * scale + calcada,
      grass: weights.grass * scale,
      forest: weights.forest * scale,
      dirt: weights.dirt * scale,
    };
  }
  if (dirtPath > 0) {
    const scale = 1 - dirtPath;
    weights = {
      asphalt: weights.asphalt * scale,
      calcada: weights.calcada * scale,
      grass: weights.grass * scale,
      forest: weights.forest * scale,
      dirt: weights.dirt * scale + dirtPath,
    };
  }

  if (asphalt === 0 && calcada === 0 && dirtPath === 0) {
    const steep = smoothstep(0.26, 0.7, slope) * (1 - builtUp);
    if (steep > 0) {
      weights = mix(
        weights,
        { asphalt: 0, calcada: 0, grass: 0.15, forest: 0.6, dirt: 0.25 },
        steep * 0.55,
      );
    }
  }

  const grain = hash2(x * 0.37, z * 0.37);
  const speckle = hash2(x * 1.71 + 9.3, z * 1.71 - 4.1);
  weights = {
    asphalt: weights.asphalt,
    calcada: weights.calcada * (0.92 + grain * 0.08),
    grass: weights.grass * (0.88 + grain * 0.16),
    forest: weights.forest * (0.9 + speckle * 0.14),
    dirt: weights.dirt * (0.85 + speckle * 0.3),
  };

  return normalize(weights);
}

/** Build the packed vec4 splat attribute for a mesh's vertex positions. */
export function buildSplatAttribute(
  context: SplatContext,
  positions: Float32Array,
  normals: Float32Array,
): Float32Array {
  const count = Math.floor(positions.length / 3);
  const attribute = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const normal: Vec3 = {
      x: normals[i * 3] as number,
      y: normals[i * 3 + 1] as number,
      z: normals[i * 3 + 2] as number,
    };
    const packed = packSplatWeights(
      splatWeightsAt(context, positions[i * 3] as number, positions[i * 3 + 2] as number, normal),
    );
    attribute[i * 4] = packed[0];
    attribute[i * 4 + 1] = packed[1];
    attribute[i * 4 + 2] = packed[2];
    attribute[i * 4 + 3] = packed[3];
  }
  return attribute;
}
