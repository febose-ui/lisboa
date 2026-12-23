import type { BoundsXZ, ChunkId, Vec2, Vec3 } from "./coordinates";
import type { GeoArea, GeoPoint, GeoSource, HeightGrid } from "./geo";
import type { RoadEdge, RoadGraphData } from "./roads";

export type WorldLod = 0 | 1 | 2;

export interface AssetRef {
  readonly url: string;
  readonly format: "glb" | "gltf" | "binary";
}

export interface ChunkTerrain {
  readonly mesh: AssetRef | null;
  readonly heightmap: HeightGrid;
}

export interface WalkLink {
  readonly from: string;
  readonly to: string;
  readonly crossing?: boolean;
}

export interface NavData {
  readonly nodes: readonly { readonly id: string; readonly position: Vec3 }[];
  readonly links: readonly WalkLink[];
}

export interface WorldChunk {
  readonly id: ChunkId;
  readonly bounds: BoundsXZ;
  readonly lod: WorldLod;
  readonly terrain: ChunkTerrain;
  readonly roads: readonly RoadEdge[];
  readonly buildings: readonly GeoArea[];
  readonly props: readonly GeoPoint[];
  readonly landuse: readonly GeoArea[];
  readonly water: readonly GeoArea[];
  readonly navData: NavData;
}

export interface ChunkManifestEntry {
  readonly id: ChunkId;
  readonly bounds: BoundsXZ;
  /** Index is the LOD. Null falls back to the closest available level. */
  readonly lods: readonly [AssetRef, AssetRef | null, AssetRef | null];
}

export interface ChunkManifest {
  readonly contractVersion: string;
  readonly tileSize: 250;
  readonly bounds: BoundsXZ;
  readonly sources: readonly GeoSource[];
  readonly roadGraphUrl: string;
  readonly chunks: readonly ChunkManifestEntry[];
}

export type ChunkLoader = (
  entry: ChunkManifestEntry,
  lod: WorldLod,
  signal: AbortSignal,
) => Promise<WorldChunk>;

export interface GroundHit {
  readonly position: Vec3;
  readonly normal: Vec3;
  readonly distance: number;
  readonly chunkId: ChunkId;
}

export interface TerrainSampler {
  getHeightAt(x: number, z: number): number | undefined;
  raycastGround(origin: Vec3, direction: Vec3, maxDistance: number): GroundHit | undefined;
}

export interface ChunkStreamer extends TerrainSampler {
  readonly loaded: ReadonlyMap<ChunkId, WorldChunk>;
  update(focus: Vec2): Promise<void>;
  onLoad(listener: (chunk: WorldChunk) => void): () => void;
  onUnload(listener: (chunk: WorldChunk) => void): () => void;
  dispose(): void;
}

export interface ChunkBuildResult {
  readonly manifest: ChunkManifest;
  readonly roadGraph: RoadGraphData;
  readonly chunks: readonly WorldChunk[];
}
