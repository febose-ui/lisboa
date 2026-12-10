import type {
  BoundsXZ,
  ChunkId,
  GeoArea,
  GeoSource,
  HeightGrid,
  RoadEdge,
  WorldChunk,
  WorldLod,
} from "../../contracts";
import { preparedHeightGrid, sampleHeight } from "./height-grid";
import alfamaJson from "./fixtures/alfama-2x2.json";
import monsantoJson from "./fixtures/monsanto-2x2.json";

export interface TerrainFixtureTileJson {
  readonly id: string;
  readonly bounds: BoundsXZ;
  readonly columns: number;
  readonly rows: number;
  readonly encoding: string;
  readonly minHeight: number;
  readonly maxHeight: number;
  readonly samples: string;
}

export interface TerrainFixtureJson {
  readonly contractVersion: string;
  readonly name: string;
  readonly source: GeoSource;
  readonly horizontalCrs: string;
  readonly resample: string;
  readonly tiles: readonly TerrainFixtureTileJson[];
}

export interface TerrainFixture {
  readonly key: TerrainFixtureName;
  readonly name: string;
  readonly source: GeoSource;
  readonly resample: string;
  readonly chunks: readonly WorldChunk[];
  readonly heightmaps: readonly HeightGrid[];
  readonly minHeight: number;
  readonly maxHeight: number;
}

export type TerrainFixtureName = "alfama" | "monsanto";

export const TERRAIN_FIXTURE_DATA: Readonly<Record<TerrainFixtureName, TerrainFixtureJson>> = {
  alfama: alfamaJson as TerrainFixtureJson,
  monsanto: monsantoJson as TerrainFixtureJson,
};

export interface TerrainFixtureOptions {
  /** Add the authored demo surface layout (roads and landuse). Default false. */
  readonly overlay?: boolean;
  readonly lod?: WorldLod;
}

/**
 * Real elevation fixtures for the two Round 1 reference areas. Heights are NASA
 * Mapzen Skadi 1 arc-second samples resampled to a 10 m, 26x26 grid per 250 m tile, including
 * both edges so adjacent tile grids share their seam samples exactly.
 */
export function loadTerrainFixture(
  name: TerrainFixtureName,
  options: TerrainFixtureOptions = {},
): TerrainFixture {
  const data = TERRAIN_FIXTURE_DATA[name];
  const chunks: WorldChunk[] = [];
  const heightmaps: HeightGrid[] = [];
  let minHeight = Number.POSITIVE_INFINITY;
  let maxHeight = Number.NEGATIVE_INFINITY;

  for (const tile of data.tiles) {
    const heightmap = decodeFixtureTile(tile);
    heightmaps.push(heightmap);
    if (tile.minHeight < minHeight) minHeight = tile.minHeight;
    if (tile.maxHeight > maxHeight) maxHeight = tile.maxHeight;
    chunks.push(
      createTerrainChunk(tile.id as ChunkId, heightmap, {
        lod: options.lod ?? 0,
        overlay: options.overlay ? name : undefined,
      }),
    );
  }

  return {
    key: name,
    name: data.name,
    source: data.source,
    resample: data.resample,
    chunks,
    heightmaps,
    minHeight,
    maxHeight,
  };
}

export function decodeFixtureTile(tile: TerrainFixtureTileJson): HeightGrid {
  if (tile.encoding !== "int16-decimetres-base64") {
    throw new Error(`Unsupported terrain fixture encoding: ${tile.encoding}`);
  }
  const binary = atob(tile.samples);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  if (bytes.length !== tile.columns * tile.rows * 2) {
    throw new Error(`Terrain fixture ${tile.id} has an unexpected sample byte length`);
  }
  const view = new DataView(bytes.buffer);
  const samples: number[] = new Array(tile.columns * tile.rows);
  for (let i = 0; i < samples.length; i++) {
    samples[i] = view.getInt16(i * 2, true) / 10;
  }
  return {
    bounds: tile.bounds,
    columns: tile.columns,
    rows: tile.rows,
    samples,
  };
}

export interface TerrainChunkOptions {
  readonly lod?: WorldLod;
  /** Authored demo roads and landuse; not OSM data. */
  readonly overlay?: TerrainFixtureName;
}

/**
 * Wrap a height grid in a WorldChunk. Buildings, water, props and nav data are
 * left to the owning workers; the terrain builder only needs the surface,
 * landuse for splat and roads for the asphalt and calçada bands.
 */
export function createTerrainChunk(
  id: ChunkId,
  heightmap: HeightGrid,
  options: TerrainChunkOptions = {},
): WorldChunk {
  const overlay = options.overlay;
  const roads = overlay ? demoRoads(id, heightmap, overlay) : [];
  const landuse = overlay ? demoLanduse(id, heightmap, overlay) : [];
  return {
    id,
    bounds: heightmap.bounds,
    lod: options.lod ?? 0,
    terrain: { mesh: null, heightmap },
    roads,
    buildings: [],
    props: [],
    landuse,
    water: [],
    navData: { nodes: [], links: [] },
  };
}

function rectangle(bounds: BoundsXZ): GeoArea["footprint"]["outer"] {
  return [
    { x: bounds.minX, z: bounds.minZ },
    { x: bounds.maxX, z: bounds.minZ },
    { x: bounds.maxX, z: bounds.maxZ },
    { x: bounds.minX, z: bounds.maxZ },
  ];
}

function insetRectangle(bounds: BoundsXZ, fraction: number): GeoArea["footprint"]["outer"] {
  const width = bounds.maxX - bounds.minX;
  const depth = bounds.maxZ - bounds.minZ;
  const dx = width * fraction;
  const dz = depth * fraction;
  return [
    { x: bounds.minX + dx, z: bounds.minZ + dz },
    { x: bounds.maxX - dx, z: bounds.minZ + dz },
    { x: bounds.maxX - dx, z: bounds.maxZ - dz },
    { x: bounds.minX + dx, z: bounds.maxZ - dz },
  ];
}

function surfacePoint(
  heightmap: HeightGrid,
  x: number,
  z: number,
): { x: number; y: number; z: number } {
  const grid = preparedHeightGrid(heightmap);
  return { x, y: sampleHeight(grid, x, z) ?? 0, z };
}

/**
 * Demo road layout: one east-west and one north-south road per tile. Edges meet
 * at tile borders, mimicking the clipping W02 performs on real OSM ways.
 */
function demoRoads(id: ChunkId, heightmap: HeightGrid, region: TerrainFixtureName): RoadEdge[] {
  const bounds = heightmap.bounds;
  const makeRoad = (
    suffix: string,
    classOf: RoadEdge["class"],
    from: [number, number],
    to: [number, number],
  ): RoadEdge => ({
    id: `demo:${region}:${id}:${suffix}`,
    from: `demo:${region}:${id}:${suffix}:a`,
    to: `demo:${region}:${id}:${suffix}:b`,
    points: [surfacePoint(heightmap, from[0], from[1]), surfacePoint(heightmap, to[0], to[1])],
    class: classOf,
    lanes: classOf === "path" || classOf === "pedestrian" ? 0 : 2,
    oneway: "both",
    speedKph: classOf === "path" || classOf === "pedestrian" ? 0 : 40,
    layer: 0,
    bridge: false,
    tunnel: false,
  });

  if (region === "monsanto") {
    const z = bounds.minZ + 140;
    return [
      makeRoad("path", "path", [bounds.minX, z], [bounds.maxX, z]),
      makeRoad(
        "trail",
        "path",
        [bounds.minX + 70, bounds.minZ + 200],
        [bounds.maxX - 45, bounds.minZ + 55],
      ),
    ];
  }

  const z = bounds.minZ + 150;
  const x = bounds.minX + 120;
  return [
    makeRoad("east-west", "residential", [bounds.minX, z], [bounds.maxX, z]),
    makeRoad("north-south", "tertiary", [x, bounds.minZ], [x, bounds.maxZ]),
  ];
}

/**
 * Demo landuse: a forest block and grass clearing for Monsanto, an urban block
 * with a garden and square for Alfama. This is authored demo content, not OSM.
 */
function demoLanduse(id: ChunkId, heightmap: HeightGrid, region: TerrainFixtureName): GeoArea[] {
  const bounds = heightmap.bounds;
  const base: GeoArea = {
    id: `demo:${region}:${id}:base`,
    tags: region === "monsanto" ? { natural: "wood" } : { landuse: "residential" },
    footprint: { outer: rectangle(bounds), holes: [] },
  };
  if (region === "monsanto") {
    return [
      base,
      {
        id: `demo:${region}:${id}:clearing`,
        tags: { landuse: "meadow" },
        footprint: { outer: insetRectangle(bounds, 0.28), holes: [] },
      },
    ];
  }
  return [
    base,
    {
      id: `demo:${region}:${id}:garden`,
      tags: { leisure: "garden" },
      footprint: { outer: insetRectangle(bounds, 0.34), holes: [] },
    },
    {
      id: `demo:${region}:${id}:square`,
      tags: { place: "square" },
      footprint: {
        outer: [
          { x: bounds.minX + 40, z: bounds.minZ + 40 },
          { x: bounds.minX + 105, z: bounds.minZ + 40 },
          { x: bounds.minX + 105, z: bounds.minZ + 105 },
          { x: bounds.minX + 40, z: bounds.minZ + 105 },
        ],
        holes: [],
      },
    },
  ];
}
