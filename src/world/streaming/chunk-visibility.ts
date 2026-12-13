import { Box3 } from "three";
import type { BoundsXZ } from "../../contracts";

/**
 * Conservative world-space culling volume for one generated tile. Geometry is
 * clipped to the XZ tile boundary but hills, roofs, trees, wires and the bridge
 * need generous vertical slack. The small horizontal margin covers bevels and
 * props whose pivots sit just outside the source chunk.
 */
export function chunkVisibilityBox(bounds: BoundsXZ, out = new Box3()) {
  out.min.set(bounds.minX - 3, -80, bounds.minZ - 3);
  out.max.set(bounds.maxX + 3, 260, bounds.maxZ + 3);
  return out;
}
