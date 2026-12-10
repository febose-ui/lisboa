import {
  CHUNK_SIZE,
  CONTRACT_VERSION,
  chunkBounds,
  type AssetRef,
  type BoundsXZ,
  type ChunkBuildResult,
  type ChunkId,
  type ChunkManifest,
  type ChunkManifestEntry,
  type GeoArea,
  type GeoPoint,
  type HeightGrid,
  type NormalizedWorldData,
  type RoadEdge,
  type Vec2,
  type WorldChunk,
  type WorldLod,
} from "../../contracts";
import { encodeWorldChunk } from "./binary";
import { sampleGrid, tileHeightGrid } from "./height";
import {
  buildRoadGraph,
  serializeRoadGraph,
  type BridgeDeckProfile,
  type BuiltRoadGraph,
} from "./roadGraph";

export const DEFAULT_LOD0_SAMPLES = 51;
export const DEFAULT_LOD1_SAMPLES = 26;

export interface ChunkBuildOptions {
  readonly lod0Samples?: number;
  /** Set null to omit the far LOD. Defaults to 26 (10 m spacing). */
  readonly lod1Samples?: number | null;
  readonly roadGraphUrl?: string;
  /**
   * Surveyed deck elevations for bridge ways. When a bridge has no profile, the
   * builder emits a labelled estimate above the abutments and terrain.
   */
  readonly bridgeProfiles?: readonly BridgeDeckProfile[];
  /** Estimate clearance when no profile is supplied. Defaults to 6 m. */
  readonly bridgeClearance?: number;
  /** Horizontal length of each bridge abutment connector. Defaults to 12 m. */
  readonly approachRampLength?: number;
}

export interface BuiltTile {
  readonly path: string;
  readonly lod: WorldLod;
  readonly chunk: WorldChunk;
  readonly bytes: Uint8Array;
}

export interface WorldBuild {
  readonly result: ChunkBuildResult;
  readonly graph: BuiltRoadGraph;
  readonly tiles: readonly BuiltTile[];
  readonly manifestPath: string;
  readonly manifestText: string;
  readonly roadGraphPath: string;
  readonly roadGraphText: string;
}

function assertBounds(bounds: BoundsXZ, label: string) {
  if (![bounds.minX, bounds.minZ, bounds.maxX, bounds.maxZ].every(Number.isFinite)) {
    throw new Error(`${label} bounds must be finite`);
  }
  if (bounds.maxX <= bounds.minX || bounds.maxZ <= bounds.minZ) {
    throw new Error(`${label} bounds must have positive area`);
  }
}

export function validateNormalizedWorldData(data: NormalizedWorldData): void {
  if (data.contractVersion !== CONTRACT_VERSION) {
    throw new Error(
      `Normalized data contract ${data.contractVersion} does not match ${CONTRACT_VERSION}`,
    );
  }
  assertBounds(data.bounds, "World");
  const { heightmap } = data;
  if (heightmap.columns < 2 || heightmap.rows < 2) {
    throw new Error("Heightmap needs at least two columns and rows");
  }
  if (heightmap.samples.length !== heightmap.columns * heightmap.rows) {
    throw new Error(
      `Heightmap has ${heightmap.samples.length} samples for ${heightmap.columns}x${heightmap.rows}`,
    );
  }
}

function pointInBounds(point: Vec2, bounds: BoundsXZ): boolean {
  return (
    point.x >= bounds.minX &&
    point.x < bounds.maxX &&
    point.z >= bounds.minZ &&
    point.z < bounds.maxZ
  );
}

function ringBounds(ring: readonly Vec2[]): BoundsXZ {
  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  for (const point of ring) {
    minX = Math.min(minX, point.x);
    maxX = Math.max(maxX, point.x);
    minZ = Math.min(minZ, point.z);
    maxZ = Math.max(maxZ, point.z);
  }
  return { minX, minZ, maxX, maxZ };
}

function boundsIntersect(a: BoundsXZ, b: BoundsXZ): boolean {
  return a.maxX >= b.minX && a.minX <= b.maxX && a.maxZ >= b.minZ && a.minZ <= b.maxZ;
}

function ringBboxIntersects(ring: readonly Vec2[], bounds: BoundsXZ): boolean {
  return boundsIntersect(ringBounds(ring), bounds);
}

interface IndexedArea {
  readonly area: GeoArea;
  readonly bounds: BoundsXZ;
}

function indexAreas(areas: readonly GeoArea[]): IndexedArea[] {
  return areas.map((area) => ({ area, bounds: ringBounds(area.footprint.outer) }));
}

type HalfPlane = { axis: "x" | "z"; value: number; keepGreater: boolean };

function clipAgainst(ring: readonly Vec2[], plane: HalfPlane): Vec2[] {
  const inside = (point: Vec2) =>
    plane.keepGreater
      ? (plane.axis === "x" ? point.x : point.z) >= plane.value
      : (plane.axis === "x" ? point.x : point.z) <= plane.value;
  const output: Vec2[] = [];
  for (let index = 0; index < ring.length; index += 1) {
    const current = ring[index];
    const previous = ring[(index + ring.length - 1) % ring.length];
    if (!current || !previous) continue;
    const currentInside = inside(current);
    const previousInside = inside(previous);
    if (currentInside !== previousInside) {
      const currentValue = plane.axis === "x" ? current.x : current.z;
      const previousValue = plane.axis === "x" ? previous.x : previous.z;
      const denominator = currentValue - previousValue;
      const t = denominator === 0 ? 0 : (plane.value - previousValue) / denominator;
      output.push({
        x: previous.x + (current.x - previous.x) * t,
        z: previous.z + (current.z - previous.z) * t,
      });
    }
    if (currentInside) output.push(current);
  }
  return output;
}

function openRing(ring: readonly Vec2[]): Vec2[] {
  if (ring.length > 1) {
    const first = ring[0];
    const last = ring[ring.length - 1];
    if (first && last && first.x === last.x && first.z === last.z) return ring.slice(0, -1);
  }
  return [...ring];
}

function closeRing(ring: Vec2[]): Vec2[] {
  if (ring.length === 0) return ring;
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (first && last && (first.x !== last.x || first.z !== last.z)) ring.push({ ...first });
  return ring;
}

/** Clips a polygon to a tile. Adjacent tiles receive complementary halves of features on the seam. */
export function clipAreaToBounds(area: GeoArea, bounds: BoundsXZ): GeoArea | null {
  if (!ringBboxIntersects(area.footprint.outer, bounds)) return null;
  let outer = openRing(area.footprint.outer);
  for (const plane of [
    { axis: "x", value: bounds.minX, keepGreater: true },
    { axis: "x", value: bounds.maxX, keepGreater: false },
    { axis: "z", value: bounds.minZ, keepGreater: true },
    { axis: "z", value: bounds.maxZ, keepGreater: false },
  ] as const) {
    outer = clipAgainst(outer, plane);
    if (outer.length === 0) return null;
  }
  if (outer.length < 3) return null;

  const holes: Vec2[][] = [];
  for (const hole of area.footprint.holes) {
    let clipped = openRing(hole);
    for (const plane of [
      { axis: "x", value: bounds.minX, keepGreater: true },
      { axis: "x", value: bounds.maxX, keepGreater: false },
      { axis: "z", value: bounds.minZ, keepGreater: true },
      { axis: "z", value: bounds.maxZ, keepGreater: false },
    ] as const) {
      clipped = clipAgainst(clipped, plane);
      if (clipped.length === 0) break;
    }
    if (clipped.length >= 3) holes.push(closeRing(clipped));
  }

  return {
    id: area.id,
    tags: area.tags,
    footprint: { outer: closeRing(outer), holes },
  };
}

function navForTile(
  id: ChunkId,
  roads: readonly RoadEdge[],
  nodes: BuiltRoadGraph["nodesById"],
): WorldChunk["navData"] {
  const nodeMap = new Map<string, { id: string; position: { x: number; y: number; z: number } }>();
  for (const road of roads) {
    for (const nodeId of [road.from, road.to]) {
      const node = nodes.get(nodeId);
      if (node && !nodeMap.has(nodeId)) nodeMap.set(nodeId, node);
    }
  }
  return {
    nodes: [...nodeMap.values()].sort((a, b) => (a.id < b.id ? -1 : 1)),
    links: roads
      .map((road) => ({ from: road.from, to: road.to }))
      .sort((a, b) => (a.from === b.from ? (a.to < b.to ? -1 : 1) : a.from < b.from ? -1 : 1)),
  };
}

function assetRef(path: string): AssetRef {
  return { url: path, format: "binary" };
}

/**
 * Converts NormalizedWorldData into 250 m tiles, a manifest and a serialized road graph.
 * Deterministic: the same input and options always produce identical bytes.
 */
export function buildWorld(data: NormalizedWorldData, options: ChunkBuildOptions = {}): WorldBuild {
  validateNormalizedWorldData(data);
  const lod0Samples = Math.max(2, Math.floor(options.lod0Samples ?? DEFAULT_LOD0_SAMPLES));
  const lod1Samples =
    options.lod1Samples === null
      ? null
      : Math.max(2, Math.floor(options.lod1Samples ?? DEFAULT_LOD1_SAMPLES));
  const roadGraphPath = options.roadGraphUrl ?? "road-graph.json";
  const graph = buildRoadGraph(data, {
    ...(options.bridgeProfiles ? { bridgeProfiles: options.bridgeProfiles } : {}),
    ...(options.bridgeClearance === undefined ? {} : { bridgeClearance: options.bridgeClearance }),
    ...(options.approachRampLength === undefined
      ? {}
      : { approachRampLength: options.approachRampLength }),
  });
  const indexedBuildings = indexAreas(data.buildings);
  const indexedLanduse = indexAreas(data.landuse);
  const indexedWater = indexAreas(data.water);

  const startColumn = Math.floor(data.bounds.minX / CHUNK_SIZE);
  const endColumn = Math.ceil(data.bounds.maxX / CHUNK_SIZE) - 1;
  const startRow = Math.floor(data.bounds.minZ / CHUNK_SIZE);
  const endRow = Math.ceil(data.bounds.maxZ / CHUNK_SIZE) - 1;
  if (endColumn < startColumn || endRow < startRow)
    throw new Error("World bounds contain no tiles");

  const chunks: WorldChunk[] = [];
  const entries: ChunkManifestEntry[] = [];
  const tiles: BuiltTile[] = [];

  for (let row = startRow; row <= endRow; row += 1) {
    for (let column = startColumn; column <= endColumn; column += 1) {
      const id = `${column},${row}` as ChunkId;
      const bounds = chunkBounds(column, row);
      const roads = graph.edgesByChunk.get(id) ?? [];

      const buildings: GeoArea[] = [];
      for (const indexed of indexedBuildings) {
        if (!boundsIntersect(indexed.bounds, bounds)) continue;
        const clipped = clipAreaToBounds(indexed.area, bounds);
        if (clipped) buildings.push(clipped);
      }
      const landuse: GeoArea[] = [];
      for (const indexed of indexedLanduse) {
        if (!boundsIntersect(indexed.bounds, bounds)) continue;
        const clipped = clipAreaToBounds(indexed.area, bounds);
        if (clipped) landuse.push(clipped);
      }
      const water: GeoArea[] = [];
      for (const indexed of indexedWater) {
        if (!boundsIntersect(indexed.bounds, bounds)) continue;
        const clipped = clipAreaToBounds(indexed.area, bounds);
        if (clipped) water.push(clipped);
      }
      const props: GeoPoint[] = data.pois.filter((poi) => pointInBounds(poi.position, bounds));

      const makeChunk = (lod: WorldLod, heightmap: HeightGrid): WorldChunk => ({
        id,
        bounds,
        lod,
        terrain: { mesh: null, heightmap },
        roads,
        buildings,
        landuse,
        water,
        props,
        navData: navForTile(id, roads, graph.nodesById),
      });

      const lod0 = makeChunk(0, tileHeightGrid(data.heightmap, bounds, lod0Samples));
      chunks.push(lod0);
      const lod0Path = `chunks/${column}_${row}.l0.bin`;
      const lod0Bytes = encodeWorldChunk(lod0);
      tiles.push({ path: lod0Path, lod: 0, chunk: lod0, bytes: lod0Bytes });

      let lod1Ref: AssetRef | null = null;
      if (lod1Samples !== null) {
        const lod1 = makeChunk(1, tileHeightGrid(data.heightmap, bounds, lod1Samples));
        const lod1Path = `chunks/${column}_${row}.l1.bin`;
        const lod1Bytes = encodeWorldChunk(lod1);
        tiles.push({ path: lod1Path, lod: 1, chunk: lod1, bytes: lod1Bytes });
        lod1Ref = assetRef(lod1Path);
      }

      entries.push({
        id,
        bounds,
        lods: [assetRef(lod0Path), lod1Ref, null],
      });
    }
  }

  const manifest: ChunkManifest = {
    contractVersion: data.contractVersion,
    tileSize: 250,
    bounds: data.bounds,
    sources: data.sources,
    roadGraphUrl: roadGraphPath,
    chunks: entries,
  };

  return {
    result: { manifest, roadGraph: graph.data, chunks },
    graph,
    tiles,
    manifestPath: "manifest.json",
    manifestText: `${JSON.stringify(manifest, null, 2)}\n`,
    roadGraphPath,
    roadGraphText: serializeRoadGraph(graph.data),
  };
}

export function worldBuildBytes(build: WorldBuild): number {
  return (
    build.tiles.reduce((total, tile) => total + tile.bytes.byteLength, 0) +
    new TextEncoder().encode(build.manifestText).byteLength +
    new TextEncoder().encode(build.roadGraphText).byteLength
  );
}

export function sampleWorldHeight(data: NormalizedWorldData, x: number, z: number): number | null {
  return sampleGrid(data.heightmap, x, z);
}
