import type { BoundsXZ, TerrainSampler, Vec3 } from "../../contracts";

/**
 * Small read-through cache around the injected terrain sampler. Road meshes sample
 * every cross-section corner, so the same ground point is often requested several
 * times while neighbouring edges are built.
 */
export interface TerrainHeights {
  /** Returns a finite ground height, falling back to the supplied elevation. */
  at(x: number, z: number, fallback: number): number;
}

/**
 * `home` is the chunk being built. A road cross-section near a tile seam reaches a
 * metre or two into the neighbouring tile, which may not be loaded yet: those
 * samples read the home tile's edge instead of falling back to the edge's raw
 * elevation, which can sit metres above the ground and leave a spike at the seam.
 * With `graded`, the elevations are finished ones, so they take over further out.
 */
export function createTerrainHeights(
  sampler: TerrainSampler,
  home?: BoundsXZ,
  graded = false,
): TerrainHeights {
  const cache = new Map<number, number>();
  const sample = (x: number, z: number) => {
    try {
      const height = sampler.getHeightAt(x, z);
      return height !== undefined && Number.isFinite(height) ? height : undefined;
    } catch {
      return undefined;
    }
  };
  return {
    at(x, z, fallback) {
      const key = Math.round(x * 100) * 0x8000000 + Math.round(z * 100);
      const cached = cache.get(key);
      if (cached !== undefined) return cached;
      let height = sample(x, z);
      if (height === undefined && home) {
        const inset = 0.01;
        const edgeX = Math.min(home.maxX - inset, Math.max(home.minX + inset, x));
        const edgeZ = Math.min(home.maxZ - inset, Math.max(home.minZ + inset, z));
        height = sample(edgeX, edgeZ);
        if (graded && height !== undefined) {
          const share = Math.min(1, Math.hypot(x - edgeX, z - edgeZ) / 5);
          return height + (fallback - height) * share;
        }
      }
      if (height === undefined) return fallback;
      cache.set(key, height);
      return height;
    },
  };
}

/** A sampler backed by a constant plane, used by fixtures and tests. */
export function createConstantTerrainSampler(height: number): TerrainSampler {
  return {
    getHeightAt: () => height,
    raycastGround: (origin: Vec3, direction: Vec3, maxDistance: number) => {
      if (Math.abs(direction.y) < 1e-6) return undefined;
      const distance = (height - origin.y) / direction.y;
      if (distance < 0 || distance > maxDistance) return undefined;
      return {
        position: {
          x: origin.x + direction.x * distance,
          y: height,
          z: origin.z + direction.z * distance,
        },
        normal: { x: 0, y: 1, z: 0 },
        distance,
        chunkId: "0,0",
      };
    },
  };
}

/** Analytic hill sampler for the visible road demo. Deterministic and asset-free. */
export function createFixtureTerrainSampler(
  height: (x: number, z: number) => number,
  chunkId = "0,0",
): TerrainSampler {
  return {
    getHeightAt: (x, z) => height(x, z),
    raycastGround: (origin, direction, maxDistance) => {
      if (Math.abs(direction.y) < 1e-6) return undefined;
      // March down in 2 m steps; the fixture height field is smooth enough.
      for (let distance = 0; distance <= maxDistance; distance += 2) {
        const x = origin.x + direction.x * distance;
        const y = origin.y + direction.y * distance;
        const z = origin.z + direction.z * distance;
        const ground = height(x, z);
        if (y <= ground) {
          return {
            position: { x, y: ground, z },
            normal: { x: 0, y: 1, z: 0 },
            distance,
            chunkId: chunkId as `${number},${number}`,
          };
        }
      }
      return undefined;
    },
  };
}
