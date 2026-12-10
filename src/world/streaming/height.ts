import type { BoundsXZ, HeightGrid } from "../../contracts";

export const HEIGHT_EPSILON = 1e-6;

export function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

/** Bilinear sample on a regular grid. Returns null when no valid sample is reachable. */
export function sampleGrid(grid: HeightGrid, x: number, z: number): number | null {
  const { bounds, columns, rows, samples } = grid;
  if (columns < 1 || rows < 1 || samples.length < columns * rows) return null;
  const width = bounds.maxX - bounds.minX;
  const depth = bounds.maxZ - bounds.minZ;
  const u = width > 0 ? clamp((x - bounds.minX) / width, 0, 1) : 0;
  const v = depth > 0 ? clamp((z - bounds.minZ) / depth, 0, 1) : 0;
  const fx = u * (columns - 1);
  const fz = v * (rows - 1);
  const x0 = Math.min(Math.floor(fx), columns - 1);
  const z0 = Math.min(Math.floor(fz), rows - 1);
  const x1 = Math.min(x0 + 1, columns - 1);
  const z1 = Math.min(z0 + 1, rows - 1);
  const tx = fx - x0;
  const tz = fz - z0;

  let total = 0;
  let weight = 0;
  for (const [column, row, cornerWeight] of [
    [x0, z0, (1 - tx) * (1 - tz)],
    [x1, z0, tx * (1 - tz)],
    [x0, z1, (1 - tx) * tz],
    [x1, z1, tx * tz],
  ] as const) {
    if (cornerWeight <= 0) continue;
    const sample = samples[row * columns + column];
    if (sample === null || sample === undefined || !Number.isFinite(sample)) continue;
    total += sample * cornerWeight;
    weight += cornerWeight;
  }
  return weight > 0 ? total / weight : null;
}

/** Builds the inclusive sample lattice for one tile, sharing edge samples with neighbours. */
export function tileHeightGrid(source: HeightGrid, bounds: BoundsXZ, columns: number): HeightGrid {
  const safeColumns = Math.max(2, Math.floor(columns));
  const rows = safeColumns;
  const samples: (number | null)[] = [];
  for (let row = 0; row < rows; row += 1) {
    const z = bounds.minZ + ((bounds.maxZ - bounds.minZ) * row) / (rows - 1);
    for (let column = 0; column < safeColumns; column += 1) {
      const x = bounds.minX + ((bounds.maxX - bounds.minX) * column) / (safeColumns - 1);
      samples.push(sampleGrid(source, x, z));
    }
  }
  return { bounds, columns: safeColumns, rows, samples };
}

/** Reads one edge sample from a tile heightmap by global coordinate. */
export function sampleTile(grid: HeightGrid, x: number, z: number): number | null {
  return sampleGrid(grid, x, z);
}

export function heightNormal(
  grid: HeightGrid,
  x: number,
  z: number,
  step = 0.5,
): { x: number; y: number; z: number } {
  const left = sampleGrid(grid, x - step, z) ?? sampleGrid(grid, x, z) ?? 0;
  const right = sampleGrid(grid, x + step, z) ?? sampleGrid(grid, x, z) ?? 0;
  const back = sampleGrid(grid, x, z - step) ?? sampleGrid(grid, x, z) ?? 0;
  const front = sampleGrid(grid, x, z + step) ?? sampleGrid(grid, x, z) ?? 0;
  const nx = left - right;
  const nz = back - front;
  const ny = 2 * step;
  const length = Math.hypot(nx, ny, nz) || 1;
  return { x: nx / length, y: ny / length, z: nz / length };
}
