import { describe, expect, it } from "vitest";
import {
  assembleRings,
  assignHoles,
  clipRingToBounds,
  pointInRing,
  ringArea,
  ringCentroid,
  simplifyRing,
} from "./geometry";

const square = [
  { x: 0, z: 0 },
  { x: 10, z: 0 },
  { x: 10, z: 10 },
  { x: 0, z: 10 },
];

describe("polygon geometry", () => {
  it("computes ring area, centroid and containment", () => {
    expect(ringArea(square)).toBe(100);
    expect(ringCentroid(square)).toEqual({ x: 5, z: 5 });
    expect(pointInRing({ x: 5, z: 5 }, square)).toBe(true);
    expect(pointInRing({ x: 15, z: 5 }, square)).toBe(false);
  });

  it("stitches reversed and out-of-order multipolygon segments", () => {
    const segments = [
      [
        { x: 10, z: 10 },
        { x: 0, z: 10 },
        { x: 0, z: 0 },
      ],
      [
        { x: 10, z: 0 },
        { x: 10, z: 10 },
      ],
      [
        { x: 0, z: 0 },
        { x: 10, z: 0 },
      ],
    ];
    const rings = assembleRings(segments);
    expect(rings).toHaveLength(1);
    expect(Math.abs(ringArea(rings[0] ?? []))).toBe(100);
  });

  it("drops open leftovers", () => {
    expect(
      assembleRings([
        [
          { x: 0, z: 0 },
          { x: 1, z: 0 },
        ],
        [
          { x: 5, z: 5 },
          { x: 6, z: 5 },
        ],
      ]),
    ).toEqual([]);
  });

  it("assigns inner rings to the smallest containing outer", () => {
    const large = [
      { x: -20, z: -20 },
      { x: 20, z: -20 },
      { x: 20, z: 20 },
      { x: -20, z: 20 },
    ];
    const small = [
      { x: -5, z: -5 },
      { x: 5, z: -5 },
      { x: 5, z: 5 },
      { x: -5, z: 5 },
    ];
    const hole = [
      { x: -1, z: -1 },
      { x: 1, z: -1 },
      { x: 1, z: 1 },
      { x: -1, z: 1 },
    ];
    const result = assignHoles([[...large], [...small]], [[...hole]]);
    expect(result[0]?.holes).toHaveLength(0);
    expect(result[1]?.holes).toHaveLength(1);
  });

  it("clips rings to the world rectangle", () => {
    const clipped = clipRingToBounds(square, { minX: 0, minZ: 0, maxX: 5, maxZ: 5 });
    expect(Math.abs(ringArea(clipped))).toBeCloseTo(25, 6);
    expect(clipped.length).toBe(4);
  });

  it("simplifies without moving endpoints", () => {
    const points = [
      { x: 0, z: 0 },
      { x: 1, z: 0.01 },
      { x: 2, z: 0 },
      { x: 2, z: 2 },
      { x: 0, z: 2 },
    ];
    const simplified = simplifyRing(points, 0.1);
    expect(simplified[0]).toEqual({ x: 0, z: 0 });
    expect(simplified[simplified.length - 1]).toEqual({ x: 0, z: 2 });
    expect(simplified.length).toBeLessThan(points.length);
  });
});
