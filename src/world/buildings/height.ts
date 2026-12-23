import type { PolygonFootprint, TerrainSampler, Vec2 } from "../../contracts";
import { footprintCentroid, footprintSamplePoints } from "./footprint";

export type DistrictName = "pombaline" | "chiado" | "alfama" | "monsanto" | "alfragide" | "urban";

export type Tint = readonly [number, number, number];

export interface DistrictProfile {
  readonly id: DistrictName;
  readonly label: string;
  /** Floors used when a building has neither `height` nor `building:levels`. */
  readonly defaultLevels: number;
  readonly groundFloorHeight: number;
  readonly storeyHeight: number;
  readonly roofLevelHeight: number;
  /** Round 1 wall and roof values stay grey; pastel palettes arrive in M2. */
  readonly wallTint: Tint;
  readonly roofTint: Tint;
}

/**
 * District defaults are deliberately conservative. Explicit OSM tags always
 * win; these only fill the many footprints that carry no height information.
 */
export const DISTRICT_PROFILES: Readonly<Record<DistrictName, DistrictProfile>> = {
  pombaline: {
    id: "pombaline",
    label: "Baixa Pombalina",
    defaultLevels: 4,
    groundFloorHeight: 4.2,
    storeyHeight: 3.2,
    roofLevelHeight: 2.8,
    wallTint: [0.7, 0.69, 0.67],
    roofTint: [0.46, 0.45, 0.43],
  },
  chiado: {
    id: "chiado",
    label: "Chiado",
    defaultLevels: 4,
    groundFloorHeight: 4,
    storeyHeight: 3.3,
    roofLevelHeight: 2.8,
    wallTint: [0.68, 0.67, 0.65],
    roofTint: [0.44, 0.43, 0.42],
  },
  alfama: {
    id: "alfama",
    label: "Alfama",
    defaultLevels: 3,
    groundFloorHeight: 3.6,
    storeyHeight: 2.9,
    roofLevelHeight: 2.4,
    wallTint: [0.65, 0.64, 0.61],
    roofTint: [0.42, 0.4, 0.38],
  },
  monsanto: {
    id: "monsanto",
    label: "Monsanto",
    defaultLevels: 1,
    groundFloorHeight: 3.4,
    storeyHeight: 3.1,
    roofLevelHeight: 2.2,
    wallTint: [0.64, 0.63, 0.6],
    roofTint: [0.4, 0.38, 0.36],
  },
  alfragide: {
    id: "alfragide",
    label: "Alfragide",
    defaultLevels: 2,
    groundFloorHeight: 3.6,
    storeyHeight: 3,
    roofLevelHeight: 2.4,
    wallTint: [0.67, 0.66, 0.64],
    roofTint: [0.43, 0.42, 0.4],
  },
  urban: {
    id: "urban",
    label: "Lisbon",
    defaultLevels: 3,
    groundFloorHeight: 3.8,
    storeyHeight: 3.1,
    roofLevelHeight: 2.6,
    wallTint: [0.68, 0.67, 0.65],
    roofTint: [0.45, 0.44, 0.42],
  },
};

interface DistrictBox {
  readonly id: DistrictName;
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

/**
 * Very coarse district fallbacks around the contract origin at Praça do
 * Comércio. X is east and Z is south, in metres. These are only used to pick a
 * default floor count; explicit OSM tags still decide every resolved height.
 */
const DISTRICT_BOXES: readonly DistrictBox[] = [
  { id: "pombaline", minX: -520, maxX: 430, minZ: -620, maxZ: 240 },
  { id: "chiado", minX: -640, maxX: 160, minZ: -1240, maxZ: -620 },
  { id: "alfama", minX: 430, maxX: 1250, minZ: -340, maxZ: 760 },
  { id: "monsanto", minX: -4200, maxX: -1400, minZ: -2000, maxZ: 1000 },
  { id: "alfragide", minX: -7800, maxX: -4200, minZ: -1700, maxZ: 1700 },
];

export function classifyDistrict(
  point: Vec2,
  boxes: readonly DistrictBox[] = DISTRICT_BOXES,
): DistrictProfile {
  for (const box of boxes) {
    if (point.x >= box.minX && point.x <= box.maxX && point.z >= box.minZ && point.z <= box.maxZ) {
      return DISTRICT_PROFILES[box.id];
    }
  }
  return DISTRICT_PROFILES.urban;
}

/**
 * Parse an OSM length tag. Values are metres unless a feet suffix is present.
 * A comma decimal separator is accepted because hand-authored fixtures often
 * use one.
 */
export function parseLengthTag(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const text = value.trim().replace(",", ".").toLowerCase();
  if (text === "") return undefined;
  const feet = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*(?:'|ft|feet|foot)$/.exec(text);
  if (feet) {
    const metres = Number(feet[1]) * 0.3048;
    return Number.isFinite(metres) ? metres : undefined;
  }
  const match = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))/.exec(text);
  if (!match) return undefined;
  const metres = Number(match[1]);
  return Number.isFinite(metres) ? metres : undefined;
}

export function parseLevelsTag(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const text = value.trim().replace(",", ".");
  if (!/^\d+(?:\.\d+)?$/.test(text)) return undefined;
  const levels = Number(text);
  return Number.isFinite(levels) && levels >= 0 ? levels : undefined;
}

export interface BuildingHeightInput {
  readonly footprint: PolygonFootprint;
  readonly tags: Readonly<Record<string, string>>;
}

export interface BuildingHeightOptions {
  /** When supplied, foundations follow the lowest sampled ground under the footprint. */
  readonly sampler?: TerrainSampler;
  readonly district?: DistrictProfile;
  readonly clampMinHeight?: number;
  readonly clampMaxHeight?: number;
  /** Walls extend below ground by this much when the building is not elevated. */
  readonly foundationDepth?: number;
}

export interface ResolvedBuildingHeight {
  /** Lowest wall vertex. Includes the foundation skirt. */
  readonly baseY: number;
  /** Wall height above `baseY`. */
  readonly height: number;
  readonly topY: number;
  readonly levels: number;
  readonly district: DistrictProfile;
  readonly source: "height" | "levels" | "district";
  readonly clamped: boolean;
  /** Roof-only height for future facade work; already included where tagged. */
  readonly roofHeight: number;
  /** Lowest terrain sample under the footprint (0 when no sampler is injected). */
  readonly groundY: number;
  /** Highest terrain sample under the footprint. */
  readonly uphillY: number;
  /** `min_height` tag, in metres above ground. */
  readonly elevationAboveGround: number;
}

export const DEFAULT_FOUNDATION_DEPTH = 0.25;
export const DEFAULT_MIN_BUILDING_HEIGHT = 2.5;
export const DEFAULT_MAX_BUILDING_HEIGHT = 300;

function groundRange(
  footprint: PolygonFootprint,
  sampler: TerrainSampler,
): { low: number; high: number } | undefined {
  let low: number | undefined;
  let high: number | undefined;
  for (const point of footprintSamplePoints(footprint)) {
    const height = sampler.getHeightAt(point.x, point.z);
    if (height === undefined || !Number.isFinite(height)) continue;
    if (low === undefined || height < low) low = height;
    if (high === undefined || height > high) high = height;
  }
  return low === undefined || high === undefined ? undefined : { low, high };
}

/** Untagged civic buildings are taller than a district's houses. A nave or
 * a market hall with the default four storeys of a Baixa block read as a
 * squat shed under a large roof. Heights in metres, wall plus roof. */
export const BUILDING_TYPE_HEIGHTS: Readonly<Record<string, number>> = {
  cathedral: 26,
  basilica: 22,
  church: 18,
  chapel: 9,
  monastery: 16,
  convent: 16,
  palace: 18,
  civic: 16,
  government: 16,
  public: 14,
  train_station: 14,
  hospital: 18,
};

/** Share of a civic building's height that must stay above the uphill
 * ground. On Lisbon's slopes a height measured from the lowest corner buried
 * the uphill frontage of churches and palaces, leaving roofs at street level
 * (Basílica dos Mártires, Chiado). Houses keep their height from the lowest
 * corner: the terrain is a smooth elevation model with no retaining walls,
 * so lifting every sloped house pushed the Alfama rows below Santa Luzia and
 * Santa Catarina up into the miradouro views. Their eaves are still kept
 * clear of the uphill street by the roof resolver. */
export const UPHILL_HEIGHT_SHARE = 0.75;

function typeHeight(tags: Readonly<Record<string, string>>) {
  const kind = tags["building"];
  if (tags["basilica"] && kind === "church") return BUILDING_TYPE_HEIGHTS.basilica;
  return kind ? BUILDING_TYPE_HEIGHTS[kind] : undefined;
}

/**
 * Resolve a building's foundation and top elevation from OSM tags. Explicit
 * `height` wins over `building:levels`, and district defaults only apply when
 * both are absent. Result tags are advisory; malformed values fall through.
 */
export function resolveBuildingHeight(
  input: BuildingHeightInput,
  options: BuildingHeightOptions = {},
): ResolvedBuildingHeight {
  const centre = footprintCentroid(input.footprint);
  const district = options.district ?? classifyDistrict(centre);
  const range = options.sampler ? groundRange(input.footprint, options.sampler) : undefined;
  const groundY = range?.low ?? 0;
  const uphillY = range?.high ?? groundY;

  const groundFloorHeight = district.groundFloorHeight;
  const storeyHeight = district.storeyHeight;
  const roofLevelHeight = district.roofLevelHeight;

  const heightTag = parseLengthTag(input.tags["height"]);
  const roofHeightTag = parseLengthTag(input.tags["roof:height"]);
  const levelsTag = parseLevelsTag(input.tags["building:levels"]);
  const roofLevels = parseLevelsTag(input.tags["roof:levels"]) ?? 0;

  let height: number;
  let levels: number;
  let source: ResolvedBuildingHeight["source"];
  let roofHeight: number;

  if (heightTag !== undefined && heightTag > 0) {
    height = heightTag;
    levels = levelsTag ?? Math.max(1, Math.round(heightTag / Math.max(1, storeyHeight)));
    source = "height";
    roofHeight = roofHeightTag ?? 0;
  } else if (levelsTag === undefined && typeHeight(input.tags) !== undefined) {
    height = typeHeight(input.tags)!;
    levels = Math.max(1, Math.round(height / Math.max(1, storeyHeight)));
    source = "district";
    roofHeight = roofHeightTag ?? 0;
  } else {
    levels = levelsTag ?? district.defaultLevels;
    height =
      groundFloorHeight + Math.max(0, levels - 1) * storeyHeight + roofLevels * roofLevelHeight;
    source = levelsTag !== undefined ? "levels" : "district";
    roofHeight = roofHeightTag ?? roofLevels * roofLevelHeight;
  }

  const minHeight = options.clampMinHeight ?? DEFAULT_MIN_BUILDING_HEIGHT;
  const maxHeight = Math.max(minHeight, options.clampMaxHeight ?? DEFAULT_MAX_BUILDING_HEIGHT);
  const clamped = height < minHeight || height > maxHeight;
  height = Math.min(maxHeight, Math.max(minHeight, height));
  const taggedBase = Math.max(0, parseLengthTag(input.tags["min_height"]) ?? 0);
  const elevationAboveGround = taggedBase < height ? taggedBase : 0;
  const foundationDepth =
    elevationAboveGround > 0 ? 0 : Math.max(0, options.foundationDepth ?? DEFAULT_FOUNDATION_DEPTH);

  return {
    baseY: groundY + elevationAboveGround - foundationDepth,
    height,
    topY:
      typeHeight(input.tags) === undefined
        ? groundY + height
        : Math.max(groundY + height, uphillY + height * UPHILL_HEIGHT_SHARE),
    levels,
    district,
    source,
    clamped,
    roofHeight,
    groundY,
    uphillY,
    elevationAboveGround,
  };
}

function hashString(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index++) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/**
 * Deterministic grey tint per building. The hash keeps neighbouring masses
 * distinguishable without introducing random rebuild differences.
 */
export function tintForBuilding(
  id: string,
  district: DistrictProfile,
  kind: "wall" | "roof",
): Tint {
  const hash = hashString(id);
  const variation = ((hash % 1000) / 1000 - 0.5) * 0.09;
  const warm = (((hash >>> 10) % 1000) / 1000 - 0.5) * 0.025;
  const base = kind === "wall" ? district.wallTint : district.roofTint;
  return [
    clamp01((base[0] as number) + variation + warm),
    clamp01((base[1] as number) + variation),
    clamp01((base[2] as number) + variation - warm),
  ];
}
