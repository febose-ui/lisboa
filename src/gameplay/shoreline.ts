import type { ChunkId, TerrainSampler, Vec2, Vec3, WorldChunk } from "../contracts";
import type { CharacterPhysics } from "../player";

/** The river surface sits at 0.35 m; ground above this is dry whatever the map says. */
const DRY_HEIGHT = 0.5;
/** Anyone standing higher than this over the river is on a bridge. */
const BRIDGE_HEIGHT = 2;
/** Seconds in the water before the river gives someone back. */
const WADE_SECONDS = 1.6;
/** Dry spots are remembered this far apart in time, so the return is off the edge. */
const MARK_SECONDS = 0.75;

function inside({ x, z }: Vec2, ring: readonly Vec2[]): boolean {
  let contained = false;
  let b = ring.at(-1);
  if (!b) return false;
  for (const a of ring) {
    if (a.z > z !== b.z > z && x < a.x + ((z - a.z) * (b.x - a.x)) / (b.z - a.z))
      contained = !contained;
    b = a;
  }
  return contained;
}

export interface Shoreline {
  isWater(point: Vec2): boolean;
  /** Stops someone on foot at the water's edge; they can slide along it. */
  guard(physics: CharacterPhysics): CharacterPhysics;
}

export interface Standing {
  readonly position: Vec3;
  readonly heading: number;
}

/** Tells land from river in the loaded tiles. */
export function createShoreline(
  loaded: ReadonlyMap<ChunkId, WorldChunk>,
  terrain: Pick<TerrainSampler, "getHeightAt">,
): Shoreline {
  const isWater = (point: Vec2) => {
    const height = terrain.getHeightAt(point.x, point.z);
    if (height === undefined || height > DRY_HEIGHT) return false;
    for (const { bounds, water } of loaded.values()) {
      if (
        point.x < bounds.minX ||
        point.x >= bounds.maxX ||
        point.z < bounds.minZ ||
        point.z >= bounds.maxZ
      )
        continue;
      return water.some(
        ({ footprint }) =>
          inside(point, footprint.outer) && !footprint.holes.some((hole) => inside(point, hole)),
      );
    }
    return false;
  };
  const wet = (at: Vec3) => at.y <= BRIDGE_HEIGHT && isWater(at);
  return {
    isWater,
    guard: (physics) => ({
      sampleGround: (x, z, feet) => physics.sampleGround(x, z, feet),
      move(from, displacement, options) {
        const result = physics.move(from, displacement, options);
        if (!wet(result.position) || wet(from)) return result;
        const block = { kind: "obstacle", height: 2 } as const;
        for (const along of [
          { x: displacement.x, y: 0, z: 0 },
          { x: 0, y: 0, z: displacement.z },
        ]) {
          const slide = physics.move(from, along, options);
          if (!wet(slide.position)) return { ...slide, blocked: true, block };
        }
        return { position: from, blocked: true, block };
      },
    }),
  };
}

/**
 * Remembers where the player was last on dry land. `update` returns that spot
 * once they have been in the river for a moment.
 */
export function createRiverRescue(isWater: Shoreline["isWater"]) {
  let marks: Standing[] = [];
  let sinceMark = 0;
  let wet = 0;
  return {
    get wading() {
      return wet > 0;
    },
    /** Forgets dry spots, for a teleport, a character switch or a route change. */
    reset() {
      marks = [];
      sinceMark = 0;
      wet = 0;
    },
    /**
     * `supported` is false while the actor is airborne (a jump or a car flying
     * off a ramp): only ground the body actually rested on is a rescue spot.
     */
    update(
      seconds: number,
      position: Vec3,
      heading: number,
      supported = true,
    ): Standing | undefined {
      if (position.y > BRIDGE_HEIGHT || !isWater(position)) {
        wet = 0;
        sinceMark += seconds;
        if (supported) {
          const last = marks.at(-1);
          if (
            !last ||
            (sinceMark >= MARK_SECONDS &&
              Math.hypot(last.position.x - position.x, last.position.z - position.z) > 1)
          ) {
            sinceMark = 0;
            marks = [...marks.slice(-2), { position: { ...position }, heading }];
          }
        }
        return undefined;
      }
      wet += seconds;
      if (wet < WADE_SECONDS) return undefined;
      // The oldest mark in the window is the furthest from the water's edge.
      const [back] = marks;
      wet = 0;
      if (!back) return undefined;
      marks = [back];
      return back;
    },
  };
}
