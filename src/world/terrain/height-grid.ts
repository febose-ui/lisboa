import type { BoundsXZ, HeightGrid, Vec3 } from "../../contracts";

/**
 * A HeightGrid with missing source samples filled in and per-vertex normals
 * precomputed. Sampling and mesh building both use this representation so the
 * rendered surface, `getHeightAt` and `raycastGround` agree.
 */
export interface PreparedHeightGrid {
  readonly bounds: BoundsXZ;
  readonly columns: number;
  readonly rows: number;
  /** Metres between adjacent columns. */
  readonly spacingX: number;
  /** Metres between adjacent rows. */
  readonly spacingZ: number;
  /** Row-major from minZ/minX, metres. Missing source samples are filled. */
  readonly heights: Float64Array;
  /** Unit normals, three components per sample, row-major. */
  readonly normals: Float32Array;
  /** Number of source samples that were null and had to be filled. */
  readonly filledSamples: number;
}

export function heightGridBounds(grid: HeightGrid): BoundsXZ {
  return grid.bounds;
}

const preparedCache = new WeakMap<HeightGrid, PreparedHeightGrid>();

/**
 * Cached `prepareHeightGrid`. Height grids are immutable contract data, so a
 * weak cache is safe and avoids re-preparing a tile for every ray sample.
 */
export function preparedHeightGrid(grid: HeightGrid): PreparedHeightGrid {
  const cached = preparedCache.get(grid);
  if (cached) return cached;
  const prepared = prepareHeightGrid(grid);
  preparedCache.set(grid, prepared);
  return prepared;
}

export function containsInclusive(bounds: BoundsXZ, x: number, z: number): boolean {
  return x >= bounds.minX && x <= bounds.maxX && z >= bounds.minZ && z <= bounds.maxZ;
}

export function containsHalfOpen(bounds: BoundsXZ, x: number, z: number): boolean {
  return x >= bounds.minX && x < bounds.maxX && z >= bounds.minZ && z < bounds.maxZ;
}

/**
 * Validate the serialized grid, fill null source samples with the average of
 * their valid 4-neighbours (global mean when no neighbour exists) and derive
 * smooth normals.
 *
 * Normals at the outer row and column use a one-sided difference. Adjacent
 * tiles see the same slope for smooth data, and every LOD keeps the same edge
 * samples, so shading is continuous across seams.
 */
export function prepareHeightGrid(grid: HeightGrid): PreparedHeightGrid {
  const { bounds, columns, rows, samples } = grid;
  if (!Number.isInteger(columns) || !Number.isInteger(rows) || columns < 2 || rows < 2) {
    throw new Error(`HeightGrid needs at least 2x2 samples, received ${columns}x${rows}`);
  }
  if (samples.length !== columns * rows) {
    throw new Error(
      `HeightGrid sample count ${samples.length} does not match ${columns}x${rows}=${columns * rows}`,
    );
  }
  if (!Number.isFinite(bounds.minX) || !Number.isFinite(bounds.maxX)) {
    throw new Error("HeightGrid bounds need finite X values");
  }
  if (!Number.isFinite(bounds.minZ) || !Number.isFinite(bounds.maxZ)) {
    throw new Error("HeightGrid bounds need finite Z values");
  }
  if (!(bounds.maxX > bounds.minX) || !(bounds.maxZ > bounds.minZ)) {
    throw new Error("HeightGrid bounds must have positive width and depth");
  }

  const heights = new Float64Array(columns * rows);
  let sum = 0;
  let valid = 0;
  for (let i = 0; i < samples.length; i++) {
    const value = samples[i];
    if (typeof value === "number" && Number.isFinite(value)) {
      heights[i] = value;
      sum += value;
      valid++;
    }
  }
  const fallback = valid > 0 ? sum / valid : 0;

  // Fill in two passes so the result does not depend on sample order.
  const filled = new Float64Array(columns * rows);
  let filledSamples = 0;
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const index = row * columns + column;
      const value = samples[index];
      if (typeof value === "number" && Number.isFinite(value)) {
        filled[index] = value;
        continue;
      }
      filledSamples++;
      let neighbourSum = 0;
      let neighbours = 0;
      if (column > 0) {
        const other = samples[index - 1];
        if (typeof other === "number" && Number.isFinite(other)) {
          neighbourSum += other;
          neighbours++;
        }
      }
      if (column + 1 < columns) {
        const other = samples[index + 1];
        if (typeof other === "number" && Number.isFinite(other)) {
          neighbourSum += other;
          neighbours++;
        }
      }
      if (row > 0) {
        const other = samples[index - columns];
        if (typeof other === "number" && Number.isFinite(other)) {
          neighbourSum += other;
          neighbours++;
        }
      }
      if (row + 1 < rows) {
        const other = samples[index + columns];
        if (typeof other === "number" && Number.isFinite(other)) {
          neighbourSum += other;
          neighbours++;
        }
      }
      filled[index] = neighbours > 0 ? neighbourSum / neighbours : fallback;
    }
  }

  const spacingX = (bounds.maxX - bounds.minX) / (columns - 1);
  const spacingZ = (bounds.maxZ - bounds.minZ) / (rows - 1);
  const normals = computeNormals(filled, columns, rows, spacingX, spacingZ);
  return {
    bounds,
    columns,
    rows,
    spacingX,
    spacingZ,
    heights: filled,
    normals,
    filledSamples,
  };
}

function computeNormals(
  heights: Float64Array,
  columns: number,
  rows: number,
  spacingX: number,
  spacingZ: number,
): Float32Array {
  const normals = new Float32Array(columns * rows * 3);
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const index = row * columns + column;
      let slopeX = 0;
      if (column > 0 && column + 1 < columns) {
        slopeX = ((heights[index + 1] as number) - (heights[index - 1] as number)) / (2 * spacingX);
      } else if (column > 0) {
        slopeX = ((heights[index] as number) - (heights[index - 1] as number)) / spacingX;
      } else if (column + 1 < columns) {
        slopeX = ((heights[index + 1] as number) - (heights[index] as number)) / spacingX;
      }
      let slopeZ = 0;
      if (row > 0 && row + 1 < rows) {
        slopeZ =
          ((heights[index + columns] as number) - (heights[index - columns] as number)) /
          (2 * spacingZ);
      } else if (row > 0) {
        slopeZ = ((heights[index] as number) - (heights[index - columns] as number)) / spacingZ;
      } else if (row + 1 < rows) {
        slopeZ = ((heights[index + columns] as number) - (heights[index] as number)) / spacingZ;
      }
      const length = Math.hypot(slopeX, 1, slopeZ);
      normals[index * 3] = -slopeX / length;
      normals[index * 3 + 1] = 1 / length;
      normals[index * 3 + 2] = -slopeZ / length;
    }
  }
  return normals;
}

/**
 * Height at a grid sample. Indices are clamped, which keeps edge sampling
 * forgiving during bilinear interpolation.
 */
export function sampleAt(grid: PreparedHeightGrid, column: number, row: number): number {
  const c = Math.max(0, Math.min(grid.columns - 1, column));
  const r = Math.max(0, Math.min(grid.rows - 1, row));
  return grid.heights[r * grid.columns + c] as number;
}

/**
 * Piecewise-linear height of the terrain surface at a world position. The
 * triangulation matches `buildTerrainGeometry`: every cell is split along its
 * north-west to south-east diagonal. Both triangles share the diagonal, so the
 * surface is continuous and adjacent tiles agree exactly on shared samples.
 */
export function sampleHeight(grid: PreparedHeightGrid, x: number, z: number): number | undefined {
  if (!containsInclusive(grid.bounds, x, z)) return undefined;
  const fx = (x - grid.bounds.minX) / grid.spacingX;
  const fz = (z - grid.bounds.minZ) / grid.spacingZ;
  const column = Math.min(grid.columns - 2, Math.max(0, Math.floor(fx)));
  const row = Math.min(grid.rows - 2, Math.max(0, Math.floor(fz)));
  const tx = Math.min(1, Math.max(0, fx - column));
  const tz = Math.min(1, Math.max(0, fz - row));

  const h00 = sampleAt(grid, column, row);
  const h10 = sampleAt(grid, column + 1, row);
  const h01 = sampleAt(grid, column, row + 1);
  const h11 = sampleAt(grid, column + 1, row + 1);

  if (tx >= tz) {
    return h00 + tx * (h10 - h00) + tz * (h11 - h10);
  }
  return h00 + tz * (h01 - h00) + tx * (h11 - h01);
}

/**
 * Smooth surface normal at a world position. Interpolates the precomputed
 * per-vertex normals, so normals match the mesh's smooth shading.
 */
export function sampleNormal(grid: PreparedHeightGrid, x: number, z: number): Vec3 | undefined {
  if (!containsInclusive(grid.bounds, x, z)) return undefined;
  const fx = (x - grid.bounds.minX) / grid.spacingX;
  const fz = (z - grid.bounds.minZ) / grid.spacingZ;
  const column = Math.min(grid.columns - 2, Math.max(0, Math.floor(fx)));
  const row = Math.min(grid.rows - 2, Math.max(0, Math.floor(fz)));
  const tx = Math.min(1, Math.max(0, fx - column));
  const tz = Math.min(1, Math.max(0, fz - row));

  const n = grid.normals;
  const at = (c: number, r: number): [number, number, number] => {
    const i = (r * grid.columns + c) * 3;
    return [n[i] as number, n[i + 1] as number, n[i + 2] as number];
  };
  const n00 = at(column, row);
  const n10 = at(column + 1, row);
  const n01 = at(column, row + 1);
  const n11 = at(column + 1, row + 1);

  const nx = (n00[0] * (1 - tx) + n10[0] * tx) * (1 - tz) + (n01[0] * (1 - tx) + n11[0] * tx) * tz;
  const ny = (n00[1] * (1 - tx) + n10[1] * tx) * (1 - tz) + (n01[1] * (1 - tx) + n11[1] * tx) * tz;
  const nz = (n00[2] * (1 - tx) + n10[2] * tx) * (1 - tz) + (n01[2] * (1 - tx) + n11[2] * tx) * tz;
  const length = Math.hypot(nx, ny, nz) || 1;
  return { x: nx / length, y: ny / length, z: nz / length };
}

/** World position of a grid sample. */
export function samplePosition(grid: PreparedHeightGrid, column: number, row: number): Vec3 {
  return {
    x: grid.bounds.minX + column * grid.spacingX,
    y: sampleAt(grid, column, row),
    z: grid.bounds.minZ + row * grid.spacingZ,
  };
}
