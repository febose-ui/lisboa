import type { BoundsXZ } from "../../src/contracts/coordinates";
import type { GeoArea, GeoPoint, HeightGrid, NormalizedWorldData } from "../../src/contracts/geo";
import { simplifyLine, simplifyRing } from "./geometry";
import type { NormalizeStats } from "./normalize";

/**
 * Lightweight, simplified view of a normalized world for the browser demo.
 * Generated files stay outside Git; this is not a contract type.
 */
export interface PreviewArea {
  readonly id: string;
  readonly tags: Readonly<Record<string, string>>;
  readonly outer: readonly { readonly x: number; readonly z: number }[];
}

export interface PreviewRoad {
  readonly id: string;
  readonly class: string;
  readonly oneway: string;
  readonly points: readonly { readonly x: number; readonly z: number }[];
}

export interface PreviewWorld {
  readonly kind: "lisboa-w01-preview";
  readonly contractVersion: string;
  readonly generatedAt: string;
  readonly bounds: BoundsXZ;
  readonly sources: NormalizedWorldData["sources"];
  readonly note: string;
  readonly counts: NormalizeStats;
  readonly roads: readonly PreviewRoad[];
  readonly buildings: readonly PreviewArea[];
  readonly landuse: readonly PreviewArea[];
  readonly water: readonly PreviewArea[];
  readonly rail: readonly PreviewRoad[];
  readonly pois: readonly GeoPoint[];
  readonly heightmap: {
    readonly bounds: BoundsXZ;
    readonly columns: number;
    readonly rows: number;
    readonly stride: number;
    readonly samples: readonly (number | null)[];
    readonly minMetres: number | null;
    readonly maxMetres: number | null;
  };
}

export interface PreviewOptions {
  readonly generatedAt: string;
  readonly buildingLimit?: number;
  readonly heightmapStride?: number;
}

const PREVIEW_TAG_KEYS = [
  "name",
  "name:en",
  "building",
  "building:levels",
  "height",
  "landuse",
  "natural",
  "leisure",
  "water",
  "amenity",
  "tourism",
  "historic",
  "railway",
  "shop",
  "public_transport",
] as const;

function compactTags(tags: Readonly<Record<string, string>>): Readonly<Record<string, string>> {
  const compact: Record<string, string> = {};
  for (const key of PREVIEW_TAG_KEYS) {
    const value = tags[key];
    if (value !== undefined) compact[key] = value;
  }
  return compact;
}

function simplifyArea(area: GeoArea, tolerance: number): PreviewArea {
  return {
    id: area.id,
    tags: compactTags(area.tags),
    outer: simplifyRing(area.footprint.outer, tolerance),
  };
}

function simplifiedHeightmap(heightmap: HeightGrid, stride: number): PreviewWorld["heightmap"] {
  const samples: (number | null)[] = [];
  let min: number | null = null;
  let max: number | null = null;
  for (let row = 0; row < heightmap.rows; row += stride) {
    for (let column = 0; column < heightmap.columns; column += stride) {
      const value = heightmap.samples[row * heightmap.columns + column] ?? null;
      samples.push(value);
      if (value !== null) {
        min = min === null ? value : Math.min(min, value);
        max = max === null ? value : Math.max(max, value);
      }
    }
  }
  return {
    bounds: heightmap.bounds,
    columns: Math.ceil(heightmap.columns / stride),
    rows: Math.ceil(heightmap.rows / stride),
    stride,
    samples,
    minMetres: min,
    maxMetres: max,
  };
}

export function buildPreview(
  world: NormalizedWorldData,
  counts: NormalizeStats,
  options: PreviewOptions,
): PreviewWorld {
  const buildingLimit = options.buildingLimit ?? 12_000;
  const buildingStride = Math.max(1, Math.ceil(world.buildings.length / buildingLimit));
  const buildings: PreviewArea[] = [];
  for (let index = 0; index < world.buildings.length; index += buildingStride) {
    const building = world.buildings[index];
    if (building !== undefined) buildings.push(simplifyArea(building, 2.5));
  }
  return {
    kind: "lisboa-w01-preview",
    contractVersion: world.contractVersion,
    generatedAt: options.generatedAt,
    bounds: world.bounds,
    sources: world.sources,
    note: "Simplified preview: buildings are sampled and rings simplified. The full NormalizedWorldData JSON is the authoritative output.",
    counts,
    roads: world.roads.map((road) => ({
      id: road.id,
      class: road.class,
      oneway: road.oneway,
      points: simplifyLine(road.points, 0.25),
    })),
    buildings,
    landuse: world.landuse.map((area) => simplifyArea(area, 4)),
    water: world.water.map((area) => simplifyArea(area, 4)),
    rail: world.rail.map((line) => ({
      id: line.id,
      class: line.tags.railway ?? "rail",
      oneway: "both",
      points: simplifyLine(line.points, 0.5),
    })),
    pois: world.pois,
    heightmap: simplifiedHeightmap(world.heightmap, options.heightmapStride ?? 4),
  };
}
