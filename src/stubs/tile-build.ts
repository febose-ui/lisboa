import { Box3, BufferAttribute, BufferGeometry, Sphere, type TypedArray } from "three";
import type { ChunkId, WorldChunk } from "../contracts";
import {
  buildChunkBuildingGeometry,
  shopPlaces,
  type ChunkBuildingsStats,
  type NameBoard,
  type RoofItem,
  type WholeBuilding,
} from "../world/buildings";
import {
  buildTerrainGeometry,
  createTerrainSampler,
  type SplatSurroundings,
} from "../world/terrain";
import { loadCutBuildings } from "./lisbon-cut-buildings";
import { loadTileMargins } from "./lisbon-tile-margins";
import { takeDressing, type Front } from "./lisbon-frontages";
import { addLisbonFacadeCoordinates, surveyedBuildingPaint } from "./lisbon-style";

/** Everything about a tile that can be worked out away from the renderer. */
export interface TileGeometry {
  readonly ground: BufferGeometry;
  readonly buildings?: { readonly geometry: BufferGeometry; readonly stats: ChunkBuildingsStats };
  readonly fronts?: Front[];
  readonly items?: RoofItem[];
  readonly boards?: NameBoard[];
}

export interface TileBuildSettings {
  /** The Lisbon build, as opposed to the streamed fixture. */
  readonly real: boolean;
  readonly whole?: (id: string) => WholeBuilding | undefined;
  readonly margins?: (id: ChunkId) => SplatSurroundings | undefined;
}

/** Fetches what the build scripts worked out across tile lines. */
export async function loadTileSettings(real: boolean, base: URL): Promise<TileBuildSettings> {
  if (!real) return { real };
  const [whole, margins] = await Promise.all([loadCutBuildings(base), loadTileMargins(base)]);
  return { real, whole, margins };
}

/**
 * Builds one tile. `around` holds the tiles beside it, whose ground meets this
 * one. Runs in the tile worker, so it must not touch the document.
 */
export function buildTileGeometry(
  chunk: WorldChunk,
  around: readonly WorldChunk[],
  { real, whole, margins }: TileBuildSettings,
): TileGeometry {
  const near = new Map<ChunkId, WorldChunk>(around.map((tile) => [tile.id, tile]));
  const sampler = createTerrainSampler(near.set(chunk.id, chunk));
  // The streamer already selects the tile's height-grid resolution.
  const ground = buildTerrainGeometry(chunk, {
    lod: 0,
    skirt: 2.5,
    meshedRoads: real,
    beyond: margins?.(chunk.id),
  }).geometry;
  if (!chunk.buildings.length) return { ground };
  const { geometry, stats } = buildChunkBuildingGeometry(chunk, {
    sampler,
    skipSeamWalls: false,
    pitchedRoofs: real,
    ...(real ? { paint: surveyedBuildingPaint } : {}),
    ...(whole ? { whole } : {}),
    ...(real ? { places: shopPlaces(chunk.props) } : {}),
  });
  if (real) addLisbonFacadeCoordinates(geometry);
  const dressing = real && chunk.lod === 0 ? takeDressing(geometry) : undefined;
  return {
    ground,
    buildings: { geometry, stats },
    ...dressing,
  };
}

interface PackedGeometry {
  readonly attributes: readonly (readonly [
    name: string,
    array: TypedArray,
    itemSize: number,
    normalized: boolean,
  ])[];
  readonly index?: TypedArray;
  /** Bounding box corners, then the bounding sphere's centre and radius. */
  readonly bounds: readonly number[];
  readonly userData: Record<string, unknown>;
}

export interface PackedTile {
  readonly ground: PackedGeometry;
  readonly buildings?: { readonly geometry: PackedGeometry; readonly stats: ChunkBuildingsStats };
  readonly fronts?: Front[];
  readonly items?: RoofItem[];
  readonly boards?: NameBoard[];
}

/** Splits a geometry into arrays that can change threads without a copy. */
export function packGeometry(geometry: BufferGeometry): PackedGeometry {
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  if (!geometry.boundingSphere) geometry.computeBoundingSphere();
  const { min, max } = geometry.boundingBox!;
  const { center, radius } = geometry.boundingSphere!;
  return {
    attributes: Object.entries(geometry.attributes).map(
      ([name, { array, itemSize, normalized }]) => [name, array, itemSize, normalized] as const,
    ),
    index: geometry.index?.array,
    bounds: [...min, ...max, ...center, radius],
    userData: geometry.userData,
  };
}

export function unpackGeometry({
  attributes,
  index,
  bounds,
  userData,
}: PackedGeometry): BufferGeometry {
  const geometry = new BufferGeometry();
  for (const [name, array, itemSize, normalized] of attributes)
    geometry.setAttribute(name, new BufferAttribute(array, itemSize, normalized));
  if (index) geometry.setIndex(new BufferAttribute(index, 1));
  geometry.userData = userData;
  geometry.boundingBox = new Box3();
  geometry.boundingBox.min.fromArray(bounds, 0);
  geometry.boundingBox.max.fromArray(bounds, 3);
  geometry.boundingSphere = new Sphere();
  geometry.boundingSphere.center.fromArray(bounds, 6);
  geometry.boundingSphere.radius = bounds[9]!;
  return geometry;
}

export function packTile({ ground, buildings, fronts, items, boards }: TileGeometry): PackedTile {
  return {
    ground: packGeometry(ground),
    ...(buildings
      ? { buildings: { geometry: packGeometry(buildings.geometry), stats: buildings.stats } }
      : {}),
    ...(fronts ? { fronts } : {}),
    ...(items ? { items } : {}),
    ...(boards ? { boards } : {}),
  };
}

export function unpackTile({ ground, buildings, fronts, items, boards }: PackedTile): TileGeometry {
  return {
    ground: unpackGeometry(ground),
    ...(buildings
      ? { buildings: { geometry: unpackGeometry(buildings.geometry), stats: buildings.stats } }
      : {}),
    ...(fronts ? { fronts } : {}),
    ...(items ? { items } : {}),
    ...(boards ? { boards } : {}),
  };
}

/** The buffers to hand over with a packed tile, each listed once. */
export function tileBuffers({ ground, buildings }: PackedTile): ArrayBuffer[] {
  const buffers = new Set<ArrayBuffer>();
  for (const part of [ground, buildings?.geometry]) {
    if (!part) continue;
    for (const [, array] of part.attributes) buffers.add(array.buffer as ArrayBuffer);
    if (part.index) buffers.add(part.index.buffer as ArrayBuffer);
  }
  return [...buffers];
}
