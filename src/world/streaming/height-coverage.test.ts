import { describe, expect, it } from "vitest";
import type { HeightGrid } from "../../contracts";
import { clamp, heightNormal, sampleGrid, sampleTile, tileHeightGrid } from "./height";

const flat = (value: number): HeightGrid => ({
  bounds: { minX: 0, minZ: 0, maxX: 10, maxZ: 10 },
  columns: 2,
  rows: 2,
  samples: [value, value, value, value],
});

describe("streaming height coverage", () => {
  it("clamps values and keeps NaN", () => {
    expect(clamp(5, 0, 10)).toBe(5);
    expect(clamp(-1, 0, 10)).toBe(0);
    expect(clamp(11, 0, 10)).toBe(10);
    expect(Number.isNaN(clamp(Number.NaN, 0, 10))).toBe(true);
  });

  it("bilinearly interpolates grid corners and clamps queries to the bounds", () => {
    const grid: HeightGrid = {
      bounds: { minX: 0, minZ: 0, maxX: 10, maxZ: 10 },
      columns: 2,
      rows: 2,
      samples: [0, 10, 20, 30],
    };
    expect(sampleGrid(grid, 0, 0)).toBe(0);
    expect(sampleGrid(grid, 10, 10)).toBe(30);
    expect(sampleGrid(grid, 5, 5)).toBe(15);
    expect(sampleGrid(grid, 5, 0)).toBe(5);
    expect(sampleGrid(grid, 0, 5)).toBe(10);
    expect(sampleGrid(grid, -100, -100)).toBe(0);
    expect(sampleGrid(grid, 100, 100)).toBe(30);
  });

  it("renormalises missing corners and returns null when none are usable", () => {
    const grid: HeightGrid = {
      bounds: { minX: 0, minZ: 0, maxX: 10, maxZ: 10 },
      columns: 2,
      rows: 2,
      samples: [null, 10, null, null],
    };
    expect(sampleGrid(grid, 0, 0)).toBeNull();
    expect(sampleGrid(grid, 5, 0)).toBe(10);
    const threeCorners: HeightGrid = {
      bounds: { minX: 0, minZ: 0, maxX: 10, maxZ: 10 },
      columns: 2,
      rows: 2,
      samples: [null, 10, 20, 30],
    };
    expect(sampleGrid(threeCorners, 5, 5)).toBeCloseTo(20, 6);
    expect(sampleGrid({ ...grid, samples: [null, null, null, null] }, 5, 5)).toBeNull();
  });

  it("rejects malformed grids and handles single-sample grids", () => {
    expect(sampleGrid({ ...flat(1), columns: 0 }, 1, 1)).toBeNull();
    expect(sampleGrid({ ...flat(1), samples: [1, 2] }, 1, 1)).toBeNull();
    const single: HeightGrid = {
      bounds: { minX: 0, minZ: 0, maxX: 0, maxZ: 0 },
      columns: 1,
      rows: 1,
      samples: [42],
    };
    expect(sampleGrid(single, 5, 5)).toBe(42);
  });

  it("builds an inclusive lattice and shares edge samples", () => {
    const source: HeightGrid = {
      bounds: { minX: 0, minZ: 0, maxX: 100, maxZ: 100 },
      columns: 2,
      rows: 2,
      samples: [0, 100, 100, 200],
    };
    const tile = tileHeightGrid(source, { minX: 0, minZ: 0, maxX: 100, maxZ: 100 }, 1);
    expect(tile.columns).toBe(2);
    expect(tile.rows).toBe(2);
    expect(tile.samples).toEqual([0, 100, 100, 200]);
    const half = tileHeightGrid(source, { minX: 0, minZ: 0, maxX: 100, maxZ: 100 }, 3);
    expect(half.columns).toBe(3);
    expect(half.samples[0]).toBe(0);
    expect(half.samples[2]).toBe(100);
    expect(half.samples[8]).toBe(200);
    expect(sampleTile(tile, 100, 100)).toBe(200);
  });

  it("computes unit normals with the correct slope sign", () => {
    const ramp: HeightGrid = {
      bounds: { minX: 0, minZ: 0, maxX: 10, maxZ: 10 },
      columns: 2,
      rows: 2,
      samples: [0, 10, 0, 10],
    };
    const normal = heightNormal(ramp, 5, 5, 1);
    expect(Math.hypot(normal.x, normal.y, normal.z)).toBeCloseTo(1, 9);
    expect(normal.x).toBeLessThan(0);
    expect(normal.z).toBeCloseTo(0, 9);
    expect(heightNormal(flat(5), 5, 5)).toEqual({ x: 0, y: 1, z: 0 });
    expect(heightNormal(flat(5), 5, 5, 2).y).toBe(1);
  });
});
