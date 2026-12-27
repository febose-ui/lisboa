import type { Vec3 } from "../contracts";

/** A solid wall from the actual render mesh, starting at its lower left. */
export interface Wall extends Vec3 {
  readonly nx: number;
  readonly nz: number;
  readonly width: number;
  readonly height: number;
}
interface Bounds {
  readonly min: Vec3;
  readonly max: Vec3;
}

/**
 * Test a whole distant box against one opaque rectangular wall. The shadow
 * volume behind the wall is convex. If all eight corner rays pass through
 * the inset rectangle before they reach the box, so does every interior ray.
 * Never join disjoint walls across an alley or use an approximate skyline.
 */
export function behindWall(eye: Vec3, box: Bounds, wall: Wall) {
  const { nx, nz, x, z, y, width, height } = wall;
  const ex = eye.x - x,
    ez = eye.z - z;
  const front = ex * nx + ez * nz;
  if (front <= 0.5) return false;
  const along = ez * nx - ex * nz;
  for (let i = 0; i < 4; i++) {
    const dx = (i & 1 ? box.max.x : box.min.x) - eye.x;
    const dz = (i & 2 ? box.max.z : box.min.z) - eye.z;
    const depth = -(dx * nx + dz * nz);
    if (depth <= front + 0.1) return false;
    const t = front / depth;
    const u = along + t * (dz * nx - dx * nz);
    if (
      u < 0.08 ||
      u > width - 0.08 ||
      eye.y + t * (box.min.y - eye.y) < y + 0.08 ||
      eye.y + t * (box.max.y - eye.y) > y + height - 0.08
    )
      return false;
  }
  return true;
}
