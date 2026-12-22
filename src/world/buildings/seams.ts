import type { BoundsXZ, PolygonFootprint, Vec2 } from "../../contracts";
import { pointInRing } from "./footprint";

export const CHUNK_SEAM_EPSILON = 1e-4;

export function isBoundaryEdge(a: Vec2, b: Vec2, bounds: BoundsXZ): boolean {
  const onMinX =
    Math.abs(a.x - bounds.minX) <= CHUNK_SEAM_EPSILON &&
    Math.abs(b.x - bounds.minX) <= CHUNK_SEAM_EPSILON;
  const onMaxX =
    Math.abs(a.x - bounds.maxX) <= CHUNK_SEAM_EPSILON &&
    Math.abs(b.x - bounds.maxX) <= CHUNK_SEAM_EPSILON;
  const onMinZ =
    Math.abs(a.z - bounds.minZ) <= CHUNK_SEAM_EPSILON &&
    Math.abs(b.z - bounds.minZ) <= CHUNK_SEAM_EPSILON;
  const onMaxZ =
    Math.abs(a.z - bounds.maxZ) <= CHUNK_SEAM_EPSILON &&
    Math.abs(b.z - bounds.maxZ) <= CHUNK_SEAM_EPSILON;
  return onMinX || onMaxX || onMinZ || onMaxZ;
}

/**
 * A footprint touching a tile edge was clipped by W02. A roof planned from one
 * part would not meet the other, so without the whole outline it stays flat.
 */
export function footprintTouchesChunkBoundary(
  footprint: { readonly outer: readonly Vec2[]; readonly holes: readonly (readonly Vec2[])[] },
  bounds: BoundsXZ,
): boolean {
  for (const ring of [footprint.outer, ...footprint.holes]) {
    for (const point of ring) {
      if (
        Math.abs(point.x - bounds.minX) <= CHUNK_SEAM_EPSILON ||
        Math.abs(point.x - bounds.maxX) <= CHUNK_SEAM_EPSILON ||
        Math.abs(point.z - bounds.minZ) <= CHUNK_SEAM_EPSILON ||
        Math.abs(point.z - bounds.maxZ) <= CHUNK_SEAM_EPSILON
      ) {
        return true;
      }
    }
  }
  return false;
}

/** Whether a wall on the tile edge is only the cut through a building, not a real wall. */
export function isCutThrough(a: Vec2, b: Vec2, whole: PolygonFootprint): boolean {
  const length = Math.hypot(b.x - a.x, b.z - a.z) || 1;
  const nx = (-(b.z - a.z) / length) * 0.05;
  const nz = ((b.x - a.x) / length) * 0.05;
  return [-1, 1].every((side) => {
    const point = { x: (a.x + b.x) / 2 + nx * side, z: (a.z + b.z) / 2 + nz * side };
    return pointInRing(point, whole.outer) && !whole.holes.some((hole) => pointInRing(point, hole));
  });
}
