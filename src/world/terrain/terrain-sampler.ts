import { chunkIdAt } from "../../contracts";
import type { ChunkId, GroundHit, TerrainSampler, Vec3, WorldChunk } from "../../contracts";
import {
  containsHalfOpen,
  containsInclusive,
  preparedHeightGrid,
  sampleHeight,
  sampleNormal,
  type PreparedHeightGrid,
} from "./height-grid";

export interface TerrainSamplerOptions {
  /** Metres between ray march samples. Defaults to 0.5. */
  readonly rayStep?: number;
  /** Safety bound for very long rays. Defaults to 8192 samples. */
  readonly maxRaySteps?: number;
  /** Bisection refinement iterations for ray hits. Defaults to 24. */
  readonly bisectionIterations?: number;
}

/**
 * A terrain sampler over tiles that someone else owns. This is the shape W02's
 * `ChunkStreamer` and the runtime can consume: pass `streamer.loaded` and the
 * sampler always sees the current set of tiles.
 */
export interface TerrainTileSampler extends TerrainSampler {
  readonly chunks: ReadonlyMap<ChunkId, WorldChunk>;
  /** Loaded chunk covering a world position, if any. */
  getChunkAt(x: number, z: number): WorldChunk | undefined;
  /** Smoothed surface normal at a world position. */
  getNormalAt(x: number, z: number): Vec3 | undefined;
}

/** Sampler that owns its tile registry, useful for tests and standalone demos. */
export interface MutableTerrainSampler extends TerrainTileSampler {
  addChunk(chunk: WorldChunk): void;
  removeChunk(id: ChunkId): boolean;
  clear(): void;
  dispose(): void;
}

function chunksIterable(
  chunks: Iterable<WorldChunk> | ReadonlyMap<ChunkId, WorldChunk>,
): Iterable<WorldChunk> {
  return typeof (chunks as ReadonlyMap<ChunkId, WorldChunk>).values === "function"
    ? (chunks as ReadonlyMap<ChunkId, WorldChunk>).values()
    : (chunks as Iterable<WorldChunk>);
}

/**
 * Read-only sampler over an externally managed tile map. The map is read live,
 * so a streamer can load and evict tiles without re-creating the sampler.
 */
export function createTerrainSampler(
  loaded: ReadonlyMap<ChunkId, WorldChunk> = new Map(),
  options: TerrainSamplerOptions = {},
): TerrainTileSampler {
  let lastChunk: WorldChunk | undefined;
  const rayStep = Math.max(0.05, options.rayStep ?? 0.5);
  const maxRaySteps = Math.max(1, Math.floor(options.maxRaySteps ?? 8192));
  const bisectionIterations = Math.max(4, Math.floor(options.bisectionIterations ?? 24));

  const gridOf = (chunk: WorldChunk): PreparedHeightGrid =>
    preparedHeightGrid(chunk.terrain.heightmap);

  function getChunkAt(x: number, z: number): WorldChunk | undefined {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return undefined;

    const ownerId = chunkIdAt({ x, z });
    if (lastChunk) {
      const current = loaded.get(lastChunk.id);
      const bounds = gridOf(current ?? lastChunk).bounds;
      const owner = loaded.get(ownerId);
      if (
        current === lastChunk &&
        containsInclusive(bounds, x, z) &&
        (!owner || owner === current || containsHalfOpen(bounds, x, z))
      ) {
        return current;
      }
    }

    const direct = loaded.get(ownerId);
    if (direct && containsInclusive(gridOf(direct).bounds, x, z)) {
      lastChunk = direct;
      return direct;
    }

    // Seams and the outer map edge: an exact-boundary point can belong to two
    // tiles. Prefer the half-open owner, then the closest tile centre.
    let best: WorldChunk | undefined;
    let bestBoundaryScore = -1;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const chunk of loaded.values()) {
      const bounds = gridOf(chunk).bounds;
      if (!containsInclusive(bounds, x, z)) continue;
      const boundaryScore = containsHalfOpen(bounds, x, z) ? 2 : 1;
      const distance =
        Math.abs(x - (bounds.minX + bounds.maxX) / 2) +
        Math.abs(z - (bounds.minZ + bounds.maxZ) / 2);
      if (
        boundaryScore > bestBoundaryScore ||
        (boundaryScore === bestBoundaryScore && distance < bestDistance)
      ) {
        best = chunk;
        bestBoundaryScore = boundaryScore;
        bestDistance = distance;
      }
    }
    if (best) lastChunk = best;
    return best;
  }

  return {
    chunks: loaded,
    getChunkAt,
    getHeightAt(x, z) {
      const chunk = getChunkAt(x, z);
      if (!chunk) return undefined;
      return sampleHeight(gridOf(chunk), x, z);
    },
    getNormalAt(x, z) {
      const chunk = getChunkAt(x, z);
      if (!chunk) return undefined;
      return sampleNormal(gridOf(chunk), x, z);
    },
    raycastGround(origin, direction, maxDistance) {
      const length = Math.hypot(direction.x, direction.y, direction.z);
      if (!Number.isFinite(length) || length < 1e-9) return undefined;
      if (!Number.isFinite(maxDistance) || maxDistance <= 0) return undefined;
      if (!Number.isFinite(origin.x) || !Number.isFinite(origin.z) || !Number.isFinite(origin.y)) {
        return undefined;
      }

      const dx = direction.x / length;
      const dy = direction.y / length;
      const dz = direction.z / length;

      function hitAt(t: number): GroundHit | undefined {
        const x = origin.x + dx * t;
        const z = origin.z + dz * t;
        const height = sampleHeightAt(x, z);
        if (height === undefined) return undefined;
        const chunk = getChunkAt(x, z);
        if (!chunk) return undefined;
        const normal = sampleNormal(gridOf(chunk), x, z) ?? { x: 0, y: 1, z: 0 };
        return { position: { x, y: height, z }, normal, distance: t, chunkId: chunk.id };
      }

      function sampleHeightAt(x: number, z: number): number | undefined {
        const chunk = getChunkAt(x, z);
        return chunk ? sampleHeight(gridOf(chunk), x, z) : undefined;
      }

      const startHeight = sampleHeightAt(origin.x, origin.z);

      // Vertical rays have exactly one heightfield intersection; solve directly.
      if (Math.hypot(dx, dz) < 1e-9) {
        if (startHeight === undefined) return undefined;
        if (origin.y <= startHeight) return hitAt(0);
        if (dy >= 0) return undefined;
        const verticalT = (origin.y - startHeight) / -dy;
        return verticalT <= maxDistance ? hitAt(verticalT) : undefined;
      }

      // A ray that starts on or under the surface snaps to the surface.
      if (startHeight !== undefined && origin.y <= startHeight) {
        return hitAt(0);
      }

      let previousT = 0;
      let previousAbove = startHeight === undefined ? undefined : origin.y > startHeight;
      let t = 0;
      for (let step = 0; step < maxRaySteps; step++) {
        t = Math.min(maxDistance, t + rayStep);
        const x = origin.x + dx * t;
        const z = origin.z + dz * t;
        const height = sampleHeightAt(x, z);
        if (height === undefined) {
          // No loaded terrain here; never interpolate a crossing over a gap.
          previousAbove = undefined;
          previousT = t;
          if (t >= maxDistance) return undefined;
          continue;
        }
        const difference = origin.y + dy * t - height;
        if (difference === 0) return hitAt(t);
        const above = difference > 0;
        if (previousAbove !== undefined && previousAbove !== above) {
          let low = previousT;
          let high = t;
          for (let i = 0; i < bisectionIterations; i++) {
            const middle = (low + high) / 2;
            const middleHeight = sampleHeightAt(origin.x + dx * middle, origin.z + dz * middle);
            if (middleHeight === undefined) return undefined;
            const middleAbove = origin.y + dy * middle > middleHeight;
            if (middleAbove === previousAbove) {
              low = middle;
            } else {
              high = middle;
            }
          }
          const refined = (low + high) / 2;
          const hit = hitAt(refined);
          if (hit) return hit;
          // Fall back to the last known sample on the starting side.
          return hitAt(low);
        }
        previousAbove = above;
        previousT = t;
        if (t >= maxDistance) return undefined;
      }
      return undefined;
    },
  };
}

/**
 * Sampler that owns its tile set. `addChunk` and `removeChunk` mirror streamer
 * load/unload events; `dispose` clears the registry.
 */
export function createMutableTerrainSampler(
  chunks: Iterable<WorldChunk> | ReadonlyMap<ChunkId, WorldChunk> = [],
  options: TerrainSamplerOptions = {},
): MutableTerrainSampler {
  const owned = new Map<ChunkId, WorldChunk>();
  for (const chunk of chunksIterable(chunks)) owned.set(chunk.id, chunk);
  const sampler = createTerrainSampler(owned, options);
  return {
    ...sampler,
    addChunk(chunk) {
      owned.set(chunk.id, chunk);
    },
    removeChunk(id) {
      return owned.delete(id);
    },
    clear() {
      owned.clear();
    },
    dispose() {
      owned.clear();
    },
  };
}

/**
 * Convenience overload matching a loaded tile list. Useful for offline tools
 * and tests that never mutate their tile set.
 */
export function createStaticTerrainSampler(
  chunks: readonly WorldChunk[],
  options: TerrainSamplerOptions = {},
): TerrainTileSampler {
  const map = new Map<ChunkId, WorldChunk>();
  for (const chunk of chunks) map.set(chunk.id, chunk);
  return createTerrainSampler(map, options);
}
