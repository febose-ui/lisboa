import { describe, expect, it } from "vitest";
import {
  containsHalfOpen,
  containsInclusive,
  prepareHeightGrid,
  preparedHeightGrid,
  sampleAt,
  sampleHeight,
  sampleNormal,
  samplePosition,
} from "./height-grid";
import { flatGrid, makeGrid, rampGrid } from "./test-helpers";

const bounds = { minX: 0, minZ: 0, maxX: 10, maxZ: 10 };

describe("HeightGrid preparation and sampling", () => {
  it("validates the grid shape and bounds", () => {
    expect(() => prepareHeightGrid(makeGrid(bounds, 1, 2, [1, 2]))).toThrow(/2x2/);
    expect(() => prepareHeightGrid(makeGrid(bounds, 2, 2, [1, 2, 3]))).toThrow(/sample count/);
    expect(() =>
      prepareHeightGrid(makeGrid({ minX: 10, minZ: 0, maxX: 10, maxZ: 10 }, 2, 2, [0, 0, 0, 0])),
    ).toThrow(/positive width/);
  });

  it("fills null source samples from valid neighbours and exposes spacing", () => {
    const grid = makeGrid(bounds, 3, 3, [0, 1, null, 3, 4, 5, 6, 7, null]);
    const prepared = prepareHeightGrid(grid);
    expect(prepared.filledSamples).toBe(2);
    expect(prepared.spacingX).toBe(5);
    expect(prepared.spacingZ).toBe(5);
    // (2,0) is filled from its left and below neighbours: (1 + 5) / 2 = 3.
    expect(sampleAt(prepared, 2, 0)).toBe(3);
    // (2,2) is filled from its left and above neighbours: (7 + 5) / 2 = 6.
    expect(sampleAt(prepared, 2, 2)).toBe(6);
    expect(preparedHeightGrid(grid)).toBe(preparedHeightGrid(grid));
  });

  it("falls back to the grid mean when a missing sample has no valid neighbour", () => {
    const grid = makeGrid(bounds, 3, 3, [null, null, null, null, 10, null, null, null, null]);
    const prepared = prepareHeightGrid(grid);
    expect(prepared.filledSamples).toBe(8);
    expect(sampleAt(prepared, 0, 0)).toBe(10);
    expect(sampleAt(prepared, 2, 2)).toBe(10);
  });

  it("interpolates the same triangles that the mesh builder emits", () => {
    const grid = prepareHeightGrid(makeGrid(bounds, 2, 2, [0, 10, 20, 30]));
    expect(sampleHeight(grid, 0, 0)).toBe(0);
    expect(sampleHeight(grid, 10, 10)).toBe(30);
    // North-east triangle: h = 0 + tx * 10 + tz * 20.
    expect(sampleHeight(grid, 7.5, 2.5)).toBeCloseTo(12.5, 10);
    // South-west triangle: h = 0 + tz * 20 + tx * 10.
    expect(sampleHeight(grid, 2.5, 7.5)).toBeCloseTo(17.5, 10);
    // The shared diagonal is continuous from both triangles.
    expect(sampleHeight(grid, 5, 5)).toBeCloseTo(15, 10);
  });

  it("returns undefined outside the sample bounds and clamps sample positions", () => {
    const grid = prepareHeightGrid(flatGrid(bounds, 3, 3, 4));
    expect(sampleHeight(grid, -0.001, 5)).toBeUndefined();
    expect(sampleHeight(grid, 10.001, 5)).toBeUndefined();
    expect(sampleHeight(grid, 10, 10)).toBe(4);
    expect(sampleAt(grid, -4, 99)).toBe(4);
    expect(samplePosition(grid, 2, 2)).toEqual({ x: 10, y: 4, z: 10 });
  });

  it("derives unit normals that follow the slope and stay flat on a plateau", () => {
    const flat = prepareHeightGrid(flatGrid(bounds, 3, 3, 12));
    const flatNormal = sampleNormal(flat, 5, 5);
    expect(flatNormal?.x).toBeCloseTo(0, 10);
    expect(flatNormal?.y).toBeCloseTo(1, 10);
    expect(flatNormal?.z).toBeCloseTo(0, 10);

    const sloped = prepareHeightGrid(rampGrid(bounds, 5, 5, (x) => x));
    const normal = sampleNormal(sloped, 4, 4);
    expect(normal).toBeDefined();
    expect(normal?.x).toBeLessThan(-0.5);
    expect(normal?.y).toBeGreaterThan(0);
    expect(Math.hypot(normal?.x ?? 0, normal?.y ?? 0, normal?.z ?? 0)).toBeCloseTo(1, 6);
    expect(normal?.z).toBeCloseTo(0, 10);
  });

  it("uses matching one-sided normals on a shared seam for smooth data", () => {
    // Two 3x3 grids sharing their east/west edge with a continuous slope.
    const left = prepareHeightGrid(
      makeGrid({ minX: 0, minZ: 0, maxX: 10, maxZ: 10 }, 3, 3, [1, 2, 3, 1, 2, 3, 1, 2, 3]),
    );
    const right = prepareHeightGrid(
      makeGrid({ minX: 10, minZ: 0, maxX: 20, maxZ: 10 }, 3, 3, [3, 4, 4, 3, 4, 4, 3, 4, 4]),
    );
    for (let z = 0; z <= 10; z += 2.5) {
      expect(sampleNormal(left, 10, z)).toEqual(sampleNormal(right, 10, z));
    }
  });

  it("tests closed and half-open containment as documented", () => {
    expect(containsInclusive(bounds, 10, 10)).toBe(true);
    expect(containsHalfOpen(bounds, 10, 5)).toBe(false);
    expect(containsHalfOpen(bounds, 9.999, 5)).toBe(true);
  });
});
