import type { BoundsXZ, ChunkId, Vec2, WorldChunk } from "../contracts";

/** Closest horizontal distance to a tile, including the corners. */
export function tileDistanceSquared(point: Vec2, bounds: BoundsXZ) {
  const x = Math.max(bounds.minX - point.x, 0, point.x - bounds.maxX);
  const z = Math.max(bounds.minZ - point.z, 0, point.z - bounds.maxZ);
  return x * x + z * z;
}

/**
 * Traffic despawns past 280 m. Include a further 120 m for routes, then
 * another 64 m for movement between checks. A skyline tile changing detail
 * shouldn't rebuild the road index for all 50 tiles in the renderer.
 */
export function createTrafficWindow() {
  let centre: Vec2 | undefined;
  let previous = new Map<ChunkId, WorldChunk>();
  return (loaded: ReadonlyMap<ChunkId, WorldChunk>, focus: Vec2, changed: boolean) => {
    if (!centre || (centre.x - focus.x) ** 2 + (centre.z - focus.z) ** 2 >= 64 ** 2)
      centre = { x: focus.x, z: focus.z };
    else if (!changed) return;
    const active = new Map<ChunkId, WorldChunk>();
    let dirty = false;
    for (const [id, chunk] of loaded) {
      if (tileDistanceSquared(centre, chunk.bounds) > 464 ** 2) continue;
      active.set(id, chunk);
      if (previous.get(id) !== chunk) dirty = true;
    }
    if (!dirty && previous.size === active.size) return;
    previous = active;
    return active.values();
  };
}
