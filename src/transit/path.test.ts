import { describe, expect, it } from "vitest";
import type { GeoLine } from "../contracts";
import { createTransitPath, pointsFromGeoLine } from "./path";

describe("transit path", () => {
  const path = createTransitPath([
    { x: 0, y: 0, z: 0 },
    { x: 30, y: 3, z: 40 },
    { x: 30, y: 3, z: 60 },
  ]);

  it("measures arc length and interpolates elevation", () => {
    expect(path.length).toBeCloseTo(70, 6);
    const half = path.at(25);
    expect(half.x).toBeCloseTo(15, 5);
    expect(half.z).toBeCloseTo(20, 5);
    expect(half.y).toBeCloseTo(1.5, 5);
    expect(half.t).toBeCloseTo(25 / 70, 6);
    expect(path.at(-5).distance).toBe(0);
    expect(path.at(500).distance).toBeCloseTo(70, 6);
  });

  it("uses the active segment direction as tangent through a corner", () => {
    const corner = createTransitPath([
      { x: 0, y: 0, z: 0 },
      { x: 0, y: 0, z: 10 },
      { x: 10, y: 0, z: 10 },
    ]);
    const before = corner.at(9.99);
    expect(before.tangentX).toBeCloseTo(0, 6);
    expect(before.tangentZ).toBeCloseTo(1, 6);
    const after = corner.at(10.01);
    expect(after.tangentX).toBeCloseTo(1, 6);
    expect(after.tangentZ).toBeCloseTo(0, 6);
    expect(after.normalX).toBeCloseTo(0, 6);
    expect(after.normalZ).toBeCloseTo(1, 6);
  });

  it("recovers the nearest centreline distance for off-path points", () => {
    const nearest = path.nearest({ x: 20, z: 40 });
    expect(nearest.distanceTo).toBeCloseTo(8, 5);
    expect(nearest.distance).toBeCloseTo(44, 5);
    expect(nearest.point.z).toBeCloseTo(35.2, 5);
  });

  it("converts an injected GeoLine with a supplied elevation", () => {
    const line: GeoLine = {
      id: "fixture:line",
      tags: { route: "tram" },
      points: [
        { x: 1, z: 2 },
        { x: 4, z: 6 },
      ],
    };
    const points = pointsFromGeoLine(line, { elevation: (x, z) => x + z });
    expect(points).toEqual([
      { x: 1, y: 3, z: 2 },
      { x: 4, y: 10, z: 6 },
    ]);
    expect(pointsFromGeoLine(line).every((point) => point.y === 0)).toBe(true);
  });

  it("survives empty and duplicate input", () => {
    const empty = createTransitPath([]);
    expect(empty.length).toBe(0);
    expect(empty.at(10)).toMatchObject({ x: 0, z: 0, distance: 0 });
    const duplicate = createTransitPath([
      { x: 0, y: 0, z: 0 },
      { x: 0, y: 0, z: 0 },
      { x: 0, y: 0, z: 10 },
    ]);
    expect(duplicate.length).toBeCloseTo(10, 6);
  });
});
