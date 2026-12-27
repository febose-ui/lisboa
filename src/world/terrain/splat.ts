import type { GeoArea, RoadClass, Vec2, Vec3, WorldChunk } from "../../contracts";
import { DISTRICTS } from "../districts";
import { streetsBeside } from "./roadworks";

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

interface Box2 {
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
  readonly surface: TagSurface;
  readonly size: number;
}

export interface SplatContext {
  readonly roads: readonly SplatRoad[];
  readonly areas: readonly SplatArea[];
  /** The tile's own square. */
  readonly bounds?: Box2;
  /**
   * Footprints of building masses lifted off the ground (`min_height`), such as
   * the Praça arcade galleries. The ground under them is seen and walked on, and
   * often lies in no landuse polygon at all, which used to leave it as grass.
   */
  readonly lifted?: readonly { readonly ring: readonly Vec2[]; readonly box: Box2 }[];
}

const GRASS: TerrainSplatWeights = {
  asphalt: 0,
  calcada: 0,
  grass: 1,
  forest: 0,
  dirt: 0,
};

/** Dense Lisbon streets missing a landuse polygon are paved courts and gaps,
 * not lawns. Only the close urban core uses this fallback; Monsanto and the
 * rural fringe still default to grass. */
const URBAN_FALLBACK: TerrainSplatWeights = {
  asphalt: 0.18,
  calcada: 0.62,
  grass: 0.06,
  forest: 0.02,
  dirt: 0.12,
};
const GREEN_DISTRICTS = new Set(["monsanto"]);
function urbanFallbackAt(x: number, z: number): TerrainSplatWeights {
  for (const district of DISTRICTS) {
    if (GREEN_DISTRICTS.has(district.id)) continue;
    const score = Math.hypot(x - district.centre.x, z - district.centre.z) / district.radius;
    if (score < 1.05) return URBAN_FALLBACK;
  }
  return GRASS;
}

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
  if (lengthSquared < 1e-12) return Math.hypot(x - a.x, z - a.z) < 1e-7;
  const t = ((x - a.x) * dx + (z - a.z) * dz) / lengthSquared;
  if (t < 0 || t > 1) return false;
  return Math.hypot(x - (a.x + dx * t), z - (a.z + dz * t)) < 1e-7;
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
    const distance = Math.hypot(x - (a.x + dx * t), z - (a.z + dz * t));
    if (distance < best) best = distance;
  }
  return best;
}

function tagValue(tags: Readonly<Record<string, string>>, key: string): string | undefined {
  const value = tags[key];
  return value ? value.toLowerCase() : undefined;
}

interface TagSurface {
  readonly weights: TerrainSplatWeights;
  readonly priority: number;
  readonly strength: number;
  /**
   * Ground well away from any street inside the area. A residential polygon
   * covers whole blocks; the gaps that stay open there are back gardens,
   * courtyards and the planted slopes below walls, not more pavement.
   */
  readonly open?: TerrainSplatWeights;
}

/** Open ground inside residential blocks: grass with pine litter and bare earth. */
const BLOCK_OPEN: TerrainSplatWeights = {
  asphalt: 0,
  calcada: 0.08,
  grass: 0.5,
  forest: 0.26,
  dirt: 0.16,
};
/** Metres past a street's kerb where block ground starts to turn green, and where it is fully open. */
const OPEN_FROM = 9;
const OPEN_TO = 24;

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
      // OSM marks the Praça do Comércio and similar pedestrian squares as
      // fine gravel, but their swept, compacted stone surface reads as pale
      // calçada in the city rather than as a loose park path. Keep genuinely
      // green gravel routes as dirt while pedestrian areas take stone joints.
      if (tagValue(tags, "highway") === "pedestrian" && tagValue(tags, "area") === "yes") {
        return {
          weights: { ...GRASS, grass: 0, calcada: 0.9, dirt: 0.1 },
          priority: 5,
          strength: 0.95,
        };
      }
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
  if (landuse === "residential") {
    return {
      weights: { ...GRASS, asphalt: 0.24, calcada: 0.68, grass: 0.06, dirt: 0.02 },
      priority: 2,
      strength: 0.75,
      open: BLOCK_OPEN,
    };
  }
  if (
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
 * How far past a street's pavement it still changes the ground of this tile.
 * Residential blocks turn green with distance from the nearest street.
 */
export function streetReach(chunk: WorldChunk): number {
  return chunk.landuse.some(({ tags }) => classifyAreaTags(tags)?.open) ? OPEN_TO : 1;
}

/**
 * Build the per-chunk surface classification context from this chunk's features
 * and the streets just past its edges, so the ground stays continuous along seams.
 */
export function createSplatContext(
  chunk: WorldChunk,
  options: {
    readonly meshedRoads?: boolean;
    readonly carriageway?: (road: WorldChunk["roads"][number]) => {
      readonly width: number;
      readonly surface: SplatRoad["surface"];
    };
  } = {},
): SplatContext {
  const roads: SplatRoad[] = [];
  for (const road of [...chunk.roads, ...streetsBeside(chunk)]) {
    // Bridges and tunnels do not paint the terrain beneath them.
    if (road.bridge || road.tunnel || road.points.length < 2) continue;
    const points = road.points.map((point) => ({ x: point.x, z: point.z }));
    const carriageway = options.carriageway?.(road);
    const surface: SplatRoad["surface"] =
      road.class === "pedestrian" || (options.meshedRoads && road.class !== "path")
        ? "calcada"
        : road.class === "path"
          ? "dirt"
          : "asphalt";
    roads.push({
      points,
      box: pointsBox(points),
      halfWidth: carriageway ? carriageway.width / 2 : roadHalfWidth(road.class),
      sidewalkWidth: roadSidewalkWidth(road.class),
      surface: carriageway?.surface ?? surface,
    });
  }

  const areas: SplatArea[] = [];
  for (const area of chunk.landuse) {
    const outer = area.footprint.outer;
    if (outer.length < 3) continue;
    const surface = classifyAreaTags(area.tags);
    if (surface) areas.push({ area, surface, size: ringArea(outer), box: pointsBox(outer) });
  }
  // Stable order also preserves the source winner when two polygons tie.
  areas.sort((a, b) => b.surface.priority - a.surface.priority || a.size - b.size);
  const lifted = (chunk.buildings ?? [])
    .filter(
      (building) =>
        building.footprint.outer.length >= 3 &&
        Number.parseFloat(building.tags.min_height ?? "0") >= LIFTED_MIN_HEIGHT_M,
    )
    .map((building) => ({
      ring: building.footprint.outer,
      box: pointsBox(building.footprint.outer),
    }));
  return { roads, areas, lifted, bounds: chunk.bounds };
}

/**
 * Clipping an area to its tile can leave an edge, or a ring with no width, along
 * the tile line itself. Ground on that line is looked up this far inside the tile.
 */
const TILE_LINE_INSET_M = 0.05;

function offTileLine(value: number, min: number, max: number): number {
  if (Math.abs(value - min) < TILE_LINE_INSET_M) return min + TILE_LINE_INSET_M;
  if (Math.abs(value - max) < TILE_LINE_INSET_M) return max - TILE_LINE_INSET_M;
  return value;
}

/** A mass this far off the ground leaves a paved floor under it, not ground to green. */
const LIFTED_MIN_HEIGHT_M = 2;
/** Worn limestone under a gallery: calçada with a little grime. */
const GALLERY_FLOOR: TerrainSplatWeights = {
  asphalt: 0,
  calcada: 0.9,
  grass: 0,
  forest: 0,
  dirt: 0.1,
};

function underLiftedMass(context: SplatContext, x: number, z: number) {
  for (const { ring, box } of context.lifted ?? []) {
    if (boxContains(box, x, z) && pointInFootprint(ring, [], x, z)) return true;
  }
  return false;
}

function hash2(x: number, z: number): number {
  const value = Math.sin(x * 127.1 + z * 311.7) * 43758.5453123;
  return value - Math.floor(value);
}

/**
 * Repeated tyre and foot probes visit a small part of a streamed chunk.
 * Keep at most 64 candidate lists for its lifetime. Only the broad phase
 * is shared: each wheel still samples its exact position at the kerb.
 */
export function createGroundProbe(context: SplatContext, bounds: Box2) {
  const cells: SplatContext[] = [];
  const width = (bounds.maxX - bounds.minX) / 8;
  const depth = (bounds.maxZ - bounds.minZ) / 8;
  return (x: number, z: number) => {
    if (!boxContains(bounds, x, z) || !width || !depth) return splatWeightsAt(context, x, z);
    const col = Math.min(7, Math.floor((x - bounds.minX) / width));
    const row = Math.min(7, Math.floor((z - bounds.minZ) / depth));
    const key = row * 8 + col;
    let cell = cells[key];
    if (!cell) {
      const centreX = bounds.minX + (col + 0.5) * width;
      const centreZ = bounds.minZ + (row + 0.5) * depth;
      const half = Math.max(width, depth) / 2 + 1e-6;
      const overlaps = ({ box }: { box: Box2 }) => boxContains(box, centreX, centreZ, half);
      const areas = context.areas.filter(overlaps);
      const margin = areas.some(({ surface }) => surface.open) ? OPEN_TO : 1;
      cell = {
        roads: context.roads.filter((road) =>
          boxContains(
            road.box,
            centreX,
            centreZ,
            half + road.halfWidth + road.sidewalkWidth + margin,
          ),
        ),
        areas,
        lifted: context.lifted?.filter(overlaps),
        bounds: context.bounds,
      };
      cells[key] = cell;
    }
    return splatWeightsAt(cell, x, z);
  };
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
  if (underLiftedMass(context, x, z)) return GALLERY_FLOOR;
  let weights = urbanFallbackAt(x, z);
  let open: TerrainSplatWeights | undefined;

  const { bounds } = context;
  const insideX = bounds ? offTileLine(x, bounds.minX, bounds.maxX) : x;
  const insideZ = bounds ? offTileLine(z, bounds.minZ, bounds.maxZ) : z;
  for (const { box, area, surface } of context.areas) {
    if (!boxContains(box, insideX, insideZ)) continue;
    if (!pointInFootprint(area.footprint.outer, area.footprint.holes, insideX, insideZ)) continue;
    weights = mix(weights, surface.weights, surface.strength);
    open = surface.open;
    break;
  }

  const slope = Math.acos(Math.min(1, Math.max(-1, normal.y)));
  let asphalt = 0;
  let calcada = 0;
  let dirtPath = 0;
  // Distance past the nearest kerb, only tracked out to OPEN_TO when it matters.
  let kerb = open ? OPEN_TO : 0;
  for (const road of context.roads) {
    const reach = road.halfWidth + road.sidewalkWidth;
    const tracked = open !== undefined && road.surface !== "dirt";
    if (!boxContains(road.box, x, z, tracked ? reach + Math.max(1, kerb) : reach + 1)) continue;
    const distance = distanceToPolyline(road.points, x, z);
    if (tracked && distance - reach < kerb) kerb = Math.max(0, distance - reach);
    if (distance > reach + 1) continue;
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

  if (open) {
    const openness = smoothstep(OPEN_FROM, OPEN_TO, kerb);
    if (openness > 0) weights = mix(weights, open, openness * 0.85);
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
    const steep = smoothstep(0.26, 0.7, slope);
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
