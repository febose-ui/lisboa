import { chunkIdAt } from "../contracts";
import type { TerrainSampler, Vec3 } from "../contracts";

/** Ground height and surface normal at a world position. */
export interface GroundSample {
  readonly height: number;
  /** Unit upward normal. */
  readonly normal: Vec3;
}

/** Axis-aligned obstacle in world space, used for walls and camera occlusion. */
export interface AabbObstacle {
  readonly min: Vec3;
  readonly max: Vec3;
}

/** Where a vault over a low wall lands, reported only when asked for. */
export interface VaultTarget {
  /** World height of the wall top. */
  readonly top: number;
  /** Clear standing point on the far side, on the ground. */
  readonly landing: Vec3;
}

/** Walls up to this height above the ground can be vaulted. */
export const VAULT_MAX_HEIGHT = 1.7;
/** Vaults never land more than this far below the take-off ground. */
export const VAULT_MAX_DROP = 3;

export interface MoveBlock {
  readonly kind: "terrain" | "obstacle";
  /** Obstruction height above the current feet position, in metres. */
  readonly height: number;
  readonly obstacle?: AabbObstacle;
  readonly vault?: VaultTarget;
}

export interface HorizontalMoveResult {
  /** Furthest allowed horizontal position. `y` is unchanged. */
  readonly position: Vec3;
  readonly blocked: boolean;
  readonly block: MoveBlock | null;
}

export interface CharacterMoveOptions {
  readonly radius: number;
  readonly height: number;
  readonly stepHeight: number;
  readonly grounded: boolean;
  /** Ask for a `vault` target when a low wall blocks the move (the player jumped). */
  readonly probeVault?: boolean;
}

/**
 * Narrow physics seam for the player. A Rapier-backed implementation can satisfy
 * the same interface: sample ground under a point and resolve a proposed
 * horizontal displacement. The controller owns gravity, jumping and slope
 * response, so injection only has to describe collision.
 */
export interface CharacterPhysics {
  sampleGround(x: number, z: number): GroundSample | undefined;
  move(from: Vec3, displacement: Vec3, options: CharacterMoveOptions): HorizontalMoveResult;
}

export interface TerrainPhysicsOptions {
  /** Extra static walls the character must slide around. */
  readonly obstacles?: readonly AabbObstacle[];
  /** Finite-difference step for the surface normal. Defaults to 0.5 m. */
  readonly normalEpsilon?: number;
}

const EPSILON = 1e-5;

function clampNormal(normal: Vec3): Vec3 {
  const length = Math.hypot(normal.x, normal.y, normal.z);
  if (!Number.isFinite(length) || length < EPSILON) return { x: 0, y: 1, z: 0 };
  return {
    x: normal.x / length,
    y: Math.max(0.05, normal.y / length),
    z: normal.z / length,
  };
}

function insideExpandedBox(x: number, z: number, box: AabbObstacle, radius: number): boolean {
  return (
    x >= box.min.x - radius &&
    x <= box.max.x + radius &&
    z >= box.min.z - radius &&
    z <= box.max.z + radius
  );
}

function overlapsVertically(from: Vec3, box: AabbObstacle, options: CharacterMoveOptions): boolean {
  const stepTop = from.y + options.stepHeight;
  const headTop = from.y + options.height;
  return box.max.y > stepTop + EPSILON && box.min.y < headTop;
}

function firstObstacle(
  from: Vec3,
  to: Vec3,
  obstacles: readonly AabbObstacle[],
  options: CharacterMoveOptions,
): AabbObstacle | undefined {
  let hit: AabbObstacle | undefined;
  for (const box of obstacles) {
    if (!overlapsVertically(from, box, options)) continue;
    // Already overlapping: allow escape rather than freezing the capsule.
    if (insideExpandedBox(from.x, from.z, box, options.radius)) continue;
    if (insideExpandedBox(to.x, to.z, box, options.radius)) {
      if (!hit || box.max.y > hit.max.y) hit = box;
    }
  }
  return hit;
}

/**
 * Terrain-and-box collision used by the player controller. It is deliberately
 * conservative: the capsule is treated as a vertical cylinder, which is exact
 * enough for kerbs, stairs and building walls at gameplay speeds.
 */
export function createTerrainPhysics(
  terrain: TerrainSampler,
  options: TerrainPhysicsOptions = {},
): CharacterPhysics {
  const obstacles = options.obstacles ?? [];
  const epsilon = options.normalEpsilon ?? 0.5;

  function heightOr(x: number, z: number, fallback: number): number {
    const height = terrain.getHeightAt(x, z);
    return height !== undefined && Number.isFinite(height) ? height : fallback;
  }

  function sampleGround(x: number, z: number): GroundSample | undefined {
    const height = terrain.getHeightAt(x, z);
    if (height === undefined || !Number.isFinite(height)) return undefined;
    const east = heightOr(x + epsilon, z, height);
    const west = heightOr(x - epsilon, z, height);
    const south = heightOr(x, z + epsilon, height);
    const north = heightOr(x, z - epsilon, height);
    const slopeX = (east - west) / (2 * epsilon);
    const slopeZ = (south - north) / (2 * epsilon);
    return { height, normal: clampNormal({ x: -slopeX, y: 1, z: -slopeZ }) };
  }

  function move(from: Vec3, displacement: Vec3, moveOptions: CharacterMoveOptions) {
    const start = { x: from.x, y: from.y, z: from.z };
    const target = {
      x: from.x + displacement.x,
      y: from.y,
      z: from.z + displacement.z,
    };
    const obstacle = firstObstacle(start, target, obstacles, moveOptions);

    let position = target;
    let block: MoveBlock | null = null;

    if (obstacle) {
      const vault = moveOptions.probeVault
        ? vaultOver(start, displacement, obstacle, moveOptions)
        : undefined;
      block = {
        kind: "obstacle",
        height: Math.max(0, obstacle.max.y - from.y),
        obstacle,
        ...(vault ? { vault } : {}),
      };
      // Slide along axis-aligned walls: try each component separately.
      const xOnly = { x: target.x, y: from.y, z: from.z };
      if (!firstObstacle(start, xOnly, obstacles, moveOptions)) {
        position = xOnly;
      } else {
        position = start;
      }
      const zOnly = { x: position.x, y: from.y, z: target.z };
      if (!firstObstacle(position, zOnly, obstacles, moveOptions)) {
        position = zOnly;
      }
    }

    if (moveOptions.grounded) {
      const ground = sampleGround(position.x, position.z);
      const rise = ground ? ground.height - from.y : 0;
      if (ground && rise > moveOptions.stepHeight + 1e-4) {
        block = block ?? { kind: "terrain", height: rise };
        position = start;
      }
    }

    return {
      position,
      blocked: block !== null,
      block,
    } satisfies HorizontalMoveResult;
  }

  function vaultOver(
    from: Vec3,
    displacement: Vec3,
    box: AabbObstacle,
    moveOptions: CharacterMoveOptions,
  ): VaultTarget | undefined {
    const length = Math.hypot(displacement.x, displacement.z);
    if (length < EPSILON) return undefined;
    const dirX = displacement.x / length;
    const dirZ = displacement.z / length;
    const takeoff = heightOr(from.x, from.z, from.y);
    if (box.max.y - takeoff > VAULT_MAX_HEIGHT) return undefined;
    // Far side of the radius-expanded box along the move direction.
    const radius = moveOptions.radius;
    let exit = Number.POSITIVE_INFINITY;
    for (const [origin, dir, min, max] of [
      [from.x, dirX, box.min.x - radius, box.max.x + radius],
      [from.z, dirZ, box.min.z - radius, box.max.z + radius],
    ] as const) {
      if (Math.abs(dir) < EPSILON) continue;
      const far = ((dir > 0 ? max : min) - origin) / dir;
      exit = Math.min(exit, far);
    }
    if (!Number.isFinite(exit) || exit > 3) return undefined;
    const reach = exit + 0.08;
    const landingX = from.x + dirX * reach;
    const landingZ = from.z + dirZ * reach;
    const ground = sampleGround(landingX, landingZ);
    if (!ground || ground.height < takeoff - VAULT_MAX_DROP) return undefined;
    if (ground.height > box.max.y) return undefined;
    const landing = { x: landingX, y: ground.height, z: landingZ };
    for (const other of obstacles) {
      if (other === box) continue;
      if (!overlapsVertically(landing, other, moveOptions)) continue;
      if (insideExpandedBox(landing.x, landing.z, other, radius)) return undefined;
    }
    return { top: box.max.y, landing };
  }

  return { sampleGround, move };
}

/** Analytic sampler over a deterministic height function, for tests and demos. */
export function createAnalyticTerrain(height: (x: number, z: number) => number): TerrainSampler {
  function sampleNormal(x: number, z: number): Vec3 {
    const e = 0.5;
    const slopeX = (height(x + e, z) - height(x - e, z)) / (2 * e);
    const slopeZ = (height(x, z + e) - height(x, z - e)) / (2 * e);
    return clampNormal({ x: -slopeX, y: 1, z: -slopeZ });
  }

  return {
    getHeightAt: (x, z) => {
      const value = height(x, z);
      return Number.isFinite(value) ? value : undefined;
    },
    raycastGround(origin, direction, maxDistance) {
      const length = Math.hypot(direction.x, direction.y, direction.z);
      if (!Number.isFinite(length) || length < EPSILON) return undefined;
      const dir = { x: direction.x / length, y: direction.y / length, z: direction.z / length };
      if (origin.y < height(origin.x, origin.z)) {
        return {
          position: origin,
          normal: sampleNormal(origin.x, origin.z),
          distance: 0,
          chunkId: chunkIdAt(origin),
        };
      }
      const step = 0.4;
      let previous = 0;
      for (let distance = step; distance <= maxDistance + EPSILON; distance += step) {
        const x = origin.x + dir.x * distance;
        const y = origin.y + dir.y * distance;
        const z = origin.z + dir.z * distance;
        if (y <= height(x, z)) {
          let low = previous;
          let high = distance;
          for (let i = 0; i < 20; i++) {
            const mid = (low + high) / 2;
            const my = origin.y + dir.y * mid;
            if (my <= height(origin.x + dir.x * mid, origin.z + dir.z * mid)) high = mid;
            else low = mid;
          }
          const hitDistance = high;
          const hx = origin.x + dir.x * hitDistance;
          const hz = origin.z + dir.z * hitDistance;
          return {
            position: { x: hx, y: height(hx, hz), z: hz },
            normal: sampleNormal(hx, hz),
            distance: hitDistance,
            chunkId: chunkIdAt({ x: hx, z: hz }),
          };
        }
        previous = distance;
      }
      return undefined;
    },
  };
}
