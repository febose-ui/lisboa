import { describe, expect, it } from "vitest";
import { createPath, offsetPoint, sampleCenterline } from "./polyline";

describe("road polyline coverage", () => {
  it("returns an empty result for empty or non-finite input", () => {
    expect(sampleCenterline([], 5)).toEqual([]);
    expect(sampleCenterline([{ x: Number.NaN, y: 0, z: 0 }], 5)).toEqual([]);
    expect(createPath([]).length).toBe(0);
    expect(createPath([]).at(10)).toEqual({
      x: 0,
      y: 0,
      z: 0,
      distance: 0,
      t: 0,
      tangentX: 0,
      tangentZ: 1,
      normalX: -1,
      normalZ: 0,
    });
  });

  it("drops duplicate positions while keeping the last elevation", () => {
    const samples = sampleCenterline(
      [
        { x: 0, y: 1, z: 0 },
        { x: 0, y: 5, z: 0 },
        { x: 10, y: 7, z: 0 },
      ],
      5,
    );
    expect(samples).toHaveLength(3);
    expect(
      createPath([
        { x: 0, y: 1, z: 0 },
        { x: 0, y: 5, z: 0 },
        { x: 10, y: 7, z: 0 },
      ]).at(0).y,
    ).toBe(5);
  });

  it("respects the minimum spacing while keeping endpoints and cumulative distance", () => {
    const samples = sampleCenterline(
      [
        { x: 0, y: 0, z: 0 },
        { x: 10, y: 0, z: 0 },
        { x: 10, y: 0, z: 10 },
      ],
      0.1,
    );
    expect(samples.length).toBe(41);
    expect(samples[0]).toMatchObject({ x: 0, z: 0, distance: 0, t: 0 });
    expect(samples.at(-1)).toMatchObject({ x: 10, z: 10, distance: 20, t: 1 });
    for (let index = 1; index < samples.length; index += 1) {
      expect(samples[index]!.distance).toBeGreaterThan(samples[index - 1]!.distance);
    }
  });

  it("orients tangents along the line and normals to its left", () => {
    const samples = sampleCenterline(
      [
        { x: 0, y: 0, z: 0 },
        { x: 10, y: 0, z: 0 },
      ],
      5,
    );
    for (const sample of samples) {
      expect(sample.tangentX).toBeCloseTo(1, 9);
      expect(sample.tangentZ).toBeCloseTo(0, 9);
      expect(sample.normalX).toBeCloseTo(0, 9);
      expect(sample.normalZ).toBeCloseTo(1, 9);
    }
  });

  it("smooths tangents around corners", () => {
    const corner = sampleCenterline(
      [
        { x: 0, y: 0, z: 0 },
        { x: 10, y: 0, z: 0 },
        { x: 10, y: 0, z: 10 },
      ],
      5,
    ).find((sample) => sample.x === 10 && sample.z === 0);
    expect(corner?.tangentX).toBeCloseTo(Math.SQRT1_2, 6);
    expect(corner?.tangentZ).toBeCloseTo(Math.SQRT1_2, 6);
  });

  it("clamps arc-length lookups and interpolates elevation", () => {
    const path = createPath([
      { x: 0, y: 10, z: 0 },
      { x: 10, y: 20, z: 0 },
      { x: 10, y: 30, z: 10 },
    ]);
    expect(path.length).toBe(20);
    expect(path.at(-5)).toMatchObject({ x: 0, y: 10, z: 0, distance: 0, t: 0 });
    expect(path.at(5)).toMatchObject({ x: 5, y: 15, z: 0, distance: 5, t: 0.25 });
    expect(path.at(15)).toMatchObject({ x: 10, y: 25, z: 5, distance: 15, t: 0.75 });
    expect(path.at(100)).toMatchObject({ x: 10, y: 30, z: 10, distance: 20, t: 1 });
  });

  it("offsets points along a normal", () => {
    expect(offsetPoint({ x: 1, z: 2 }, 0, 1, 3)).toEqual({ x: 1, z: 5 });
    expect(offsetPoint({ x: 1, z: 2 }, 1, 0, -2)).toEqual({ x: -1, z: 2 });
  });

  it("gives a single-point line a unit tangent instead of a zero one", () => {
    const [sample] = sampleCenterline([{ x: 3, y: 4, z: 5 }], 5);
    expect(sample).toMatchObject({ x: 3, z: 5, tangentX: 0, tangentZ: 1, normalX: -1, normalZ: 0 });
    const path = createPath([{ x: 3, y: 4, z: 5 }]);
    expect(path.length).toBe(0);
    expect(path.at(0)).toMatchObject({
      x: 3,
      y: 4,
      z: 5,
      tangentX: 0,
      tangentZ: 1,
      normalX: -1,
      normalZ: 0,
    });
  });
});
