import { describe, expect, it } from "vitest";
import type { RoadEdge } from "../../contracts";
import { CLEAR_METRES, createWallIndex, segmentDistance } from "./clearance";

const street = (...points: [number, number][]) =>
  ({ points: points.map(([x, z]) => ({ x, y: 0, z })) }) as unknown as RoadEdge;
const block = (x: number, z: number, size: number) => [
  { x, z },
  { x: x + size, z },
  { x: x + size, z: z + size },
  { x, z: z + size },
];

describe("wall clearance", () => {
  it("measures to a corner between road points, and zero through a building", () => {
    const walls = createWallIndex([block(2, 10, 5)]);
    expect(walls.clearance(street([0, 0], [0, 40]))).toBeCloseTo(2);
    expect(walls.clearance(street([4, 0], [4, 40]))).toBe(0);
    expect(walls.clearance(street([-30, 0], [-30, 40]))).toBe(CLEAR_METRES);
    expect(createWallIndex([]).clearance(street([0, 0], [0, 40]))).toBe(CLEAR_METRES);
  });

  it("finds the distance between segments that do and do not cross", () => {
    const at = (x: number, z: number) => ({ x, z });
    expect(segmentDistance(at(0, 0), at(4, 0), at(2, -1), at(2, 1))).toBe(0);
    expect(segmentDistance(at(0, 0), at(4, 0), at(0, 3), at(4, 3))).toBe(3);
  });
});
