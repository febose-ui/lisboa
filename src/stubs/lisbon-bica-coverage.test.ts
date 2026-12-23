import { describe, expect, it } from "vitest";
import type { GeoLine } from "../contracts";
import { shortenLine } from "./lisbon-bica";

const line: GeoLine = {
  id: "way/1378977865",
  tags: {},
  points: [
    { x: 0, z: 0 },
    { x: 10, z: 0 },
    { x: 10, z: 10 },
  ],
};

describe("Bica shortenLine coverage", () => {
  it("trims metres from the end of the last segment", () => {
    const result = shortenLine(line, 4);
    expect(result.points).toEqual([
      { x: 0, z: 0 },
      { x: 10, z: 0 },
      { x: 10, z: 6 },
    ]);
    expect(result.id).toBe(line.id);
  });

  it("consumes whole segments and trims the remaining two-point line", () => {
    const result = shortenLine(line, 14);
    expect(result.points).toEqual([
      { x: 0, z: 0 },
      { x: 6, z: 0 },
    ]);
  });

  it("shortens a line that only has two points", () => {
    const result = shortenLine({ ...line, points: [line.points[0]!, line.points[1]!] }, 4);
    expect(result.points).toEqual([
      { x: 0, z: 0 },
      { x: 6, z: 0 },
    ]);
  });

  it("keeps at least two points when asked to trim more than the line length", () => {
    const result = shortenLine(line, 100);
    expect(result.points).toHaveLength(2);
    expect(result.points[0]).toEqual({ x: 0, z: 0 });
    expect(result.points[1]).toEqual({ x: 10, z: 0 });
  });

  it("does not modify the input line", () => {
    const before = structuredClone(line);
    shortenLine(line, 3);
    expect(line).toEqual(before);
  });

  it("interpolates diagonals proportionally", () => {
    const diagonal: GeoLine = {
      id: "d",
      tags: {},
      points: [
        { x: 0, z: 0 },
        { x: 3, z: 4 },
        { x: 6, z: 8 },
      ],
    };
    const result = shortenLine(diagonal, 2.5);
    expect(result.points[2]!.x).toBeCloseTo(4.5, 6);
    expect(result.points[2]!.z).toBeCloseTo(6, 6);
  });
});
