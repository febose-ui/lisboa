import type { HeightGrid, Vec2, Vec3 } from "../../contracts";

type Axis = "x" | "z";

interface Volume {
  readonly min: Vec3;
  readonly max: Vec3;
}

/**
 * Accept a terrain occluder only when a continuous height-grid row blocks
 * the projection of the entire box. Rows containing missing data never occlude.
 */
export function behindTerrain(
  eye: Vec3,
  box: Volume,
  nearestGrid: (point: Vec2) => HeightGrid | undefined,
): boolean {
  const centreX = (box.min.x + box.max.x) * 0.5;
  const centreZ = (box.min.z + box.max.z) * 0.5;
  const dx = centreX - eye.x;
  const dz = centreZ - eye.z;
  const wide = Math.abs(dx) >= Math.abs(dz);
  const along: Axis = wide ? "x" : "z";
  const across: Axis = wide ? "z" : "x";

  for (const fraction of [0.24, 0.43, 0.61]) {
    const point = { x: eye.x + dx * fraction, z: eye.z + dz * fraction };
    const grid = nearestGrid(point);
    if (!grid) continue;
    const { bounds, columns, rows, samples } = grid;
    const count = wide ? columns : rows;
    const length = wide ? rows : columns;
    const start = wide ? bounds.minX : bounds.minZ;
    const end = wide ? bounds.maxX : bounds.maxZ;
    if (count < 3 || length < 2 || start >= end) continue;
    const step = (end - start) / (count - 1);
    const row = Math.round((point[along] - start) / step);
    if (row <= 0 || row >= count - 1) continue;
    const plane = start + step * row;
    let min = Infinity;
    let max = -Infinity;
    let highest = -Infinity;
    for (const edge of [box.min, box.max]) {
      const t = (plane - eye[along]) / (edge[along] - eye[along]);
      if (!(t > 0 && t < 1)) {
        highest = Infinity;
        break;
      }
      min = Math.min(min, eye[across] + t * (box.min[across] - eye[across]));
      max = Math.max(max, eye[across] + t * (box.max[across] - eye[across]));
      highest = Math.max(highest, eye.y + t * (box.max.y - eye.y));
    }

    const lateralStart = wide ? bounds.minZ : bounds.minX;
    const lateralEnd = wide ? bounds.maxZ : bounds.maxX;
    if (
      lateralStart >= lateralEnd ||
      min < lateralStart ||
      max > lateralEnd ||
      !Number.isFinite(highest)
    )
      continue;
    const lateralStep = (lateralEnd - lateralStart) / (length - 1);
    const first = Math.floor((min - lateralStart) / lateralStep);
    const last = Math.min(length - 1, Math.ceil((max - lateralStart) / lateralStep));
    let blocksBox = true;
    for (let index = first; index <= last; index++) {
      const height = samples[wide ? index * columns + row : row * columns + index];
      if (height == null || height < highest + 1) {
        blocksBox = false;
        break;
      }
    }
    if (blocksBox) return true;
  }
  return false;
}
