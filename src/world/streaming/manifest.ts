import {
  CONTRACT_VERSION,
  type AssetRef,
  type BoundsXZ,
  type ChunkManifest,
  type WorldLod,
} from "../../contracts";

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isBounds(value: unknown): value is BoundsXZ {
  if (!value || typeof value !== "object") return false;
  const bounds = value as Partial<BoundsXZ>;
  return (
    isFiniteNumber(bounds.minX) &&
    isFiniteNumber(bounds.maxX) &&
    isFiniteNumber(bounds.minZ) &&
    isFiniteNumber(bounds.maxZ) &&
    bounds.minX < bounds.maxX &&
    bounds.minZ < bounds.maxZ
  );
}

function isAssetRef(value: unknown): value is AssetRef {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<AssetRef>;
  return (
    typeof candidate.url === "string" &&
    candidate.url.length > 0 &&
    (candidate.format === "binary" || candidate.format === "glb" || candidate.format === "gltf")
  );
}

/** Validates manifest JSON that crossed a network boundary. */
export function parseChunkManifest(value: unknown): ChunkManifest {
  if (!value || typeof value !== "object") throw new Error("Chunk manifest must be an object");
  const candidate = value as Partial<ChunkManifest>;
  if (candidate.contractVersion !== CONTRACT_VERSION) {
    throw new Error(
      `Chunk manifest contract ${String(candidate.contractVersion)} does not match ${CONTRACT_VERSION}`,
    );
  }
  if (candidate.tileSize !== 250) throw new Error("Chunk manifest must use 250 m tiles");
  if (!candidate.bounds || typeof candidate.bounds !== "object") {
    throw new Error("Chunk manifest bounds are missing");
  }
  if (!isBounds(candidate.bounds)) throw new Error("Chunk manifest bounds are invalid");
  if (!Array.isArray(candidate.chunks) || candidate.chunks.length === 0) {
    throw new Error("Chunk manifest has no chunks");
  }
  if (typeof candidate.roadGraphUrl !== "string") {
    throw new Error("Chunk manifest road graph URL is missing");
  }
  if (!Array.isArray(candidate.sources)) throw new Error("Chunk manifest sources are missing");
  for (const entry of candidate.chunks) {
    if (!entry || typeof entry.id !== "string" || !/^-?\d+,-?\d+$/.test(entry.id)) {
      throw new Error("Chunk manifest has an invalid chunk id");
    }
    if (!isBounds(entry.bounds)) throw new Error(`Chunk ${entry.id} has invalid bounds`);
    if (!Array.isArray(entry.lods) || entry.lods.length !== 3) {
      throw new Error(`Chunk ${entry.id} must publish three LOD slots`);
    }
    if (!isAssetRef(entry.lods[0])) throw new Error(`Chunk ${entry.id} has no LOD0 asset`);
    for (const lod of entry.lods) {
      if (lod !== null && !isAssetRef(lod)) {
        throw new Error(`Chunk ${entry.id} has an invalid LOD asset`);
      }
    }
  }
  return candidate as ChunkManifest;
}

/** Picks the closest available LOD when the manifest leaves a slot empty. */
export function resolveManifestLod(
  entry: ChunkManifest["chunks"][number],
  lod: WorldLod,
): WorldLod {
  const preferences: WorldLod[] = lod === 0 ? [0, 1, 2] : lod === 1 ? [1, 0, 2] : [2, 1, 0];
  for (const candidate of preferences) {
    if (entry.lods[candidate]) return candidate;
  }
  return 0;
}

export function resolveManifestAsset(
  entry: ChunkManifest["chunks"][number],
  lod: WorldLod,
): AssetRef | null {
  const resolved = resolveManifestLod(entry, lod);
  return entry.lods[resolved] ?? entry.lods[0];
}
