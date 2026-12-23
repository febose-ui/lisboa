import { describe, expect, it } from "vitest";
import type { Vec2 } from "../../contracts";
import { ringArea, ringSelfIntersects, signedArea, splitClippedRing } from "./footprint";

const ring = (points: readonly (readonly [number, number])[]): Vec2[] =>
  points.map(([x, z]) => ({ x, z }));

// Praça do Comércio west wing (way/96315896) as streamed in tile (-1,0): the
// Sutherland–Hodgman clip runs back along z = 0 between x −170.4 and −129.7.
const WEST_WING = ring([
  [-76.8, 80],
  [-77.3, 78.4],
  [-100.6, 0],
  [-250, 0],
  [-250, 23.7],
  [-243.4, 21.7],
  [-225.8, 16.5],
  [-222.4, 27.7],
  [-196.2, 19.8],
  [-197.2, 16.4],
  [-188.5, 13.8],
  [-177.4, 50.4],
  [-158.6, 44.7],
  [-161.6, 34.8],
  [-171.9, 0.5],
  [-170.4, 0],
  [-129.7, 0],
  [-122.7, 23.1],
  [-117.7, 39.8],
  [-114.7, 39],
  [-109.4, 37.4],
  [-105.3, 50.8],
  [-101.7, 49.7],
  [-96.8, 66],
  [-91.3, 84.4],
  [-82.5, 81.7],
  [-78.8, 80.6],
]);
const TILE = { minX: -250, maxX: 0, minZ: 0, maxZ: 250 };

describe("splitClippedRing", () => {
  it("leaves rings away from the tile edge alone", () => {
    const square = ring([
      [10, 10],
      [20, 10],
      [20, 20],
      [10, 20],
    ]);
    expect(splitClippedRing(square, { minX: 0, maxX: 250, minZ: 0, maxZ: 250 })).toEqual([square]);
  });

  it("repairs the clipped Praça do Comércio west wing into simple rings", () => {
    expect(ringSelfIntersects(WEST_WING)).toBe(true);
    const pieces = splitClippedRing(WEST_WING, TILE);
    expect(pieces.length).toBe(2);
    for (const piece of pieces) expect(ringSelfIntersects(piece)).toBe(false);
    // The pieces keep the clipped area and the winding of the source ring.
    const total = pieces.reduce((sum, piece) => sum + ringArea(piece), 0);
    expect(total).toBeCloseTo(Math.abs(signedArea(WEST_WING)), 0);
    for (const piece of pieces)
      expect(Math.sign(signedArea(piece))).toBe(Math.sign(signedArea(WEST_WING)));
  });

  it("splits a U-shape whose arms were cut by the tile edge", () => {
    // A U opening south, clipped at z = 0: two arms touching the tile edge.
    const u = ring([
      [0, 0],
      [10, 0],
      [10, 20],
      [30, 20],
      [30, 0],
      [40, 0],
      [40, 30],
      [0, 30],
    ]);
    const clipped = ring([
      [0, 0],
      [40, 0],
      [40, 30],
      [0, 30],
    ]);
    // Sutherland–Hodgman of the U with its arms extending below z = 0 yields the
    // U itself; a ring that doubles back along the edge must also come out simple.
    const doubled = ring([
      [0, 0],
      [40, 0],
      [40, 30],
      [0, 30],
      [0, 5],
      [5, 0],
      [35, 0],
      [30, 0],
    ]);
    expect(splitClippedRing(u, { minX: -100, maxX: 100, minZ: 0, maxZ: 100 })).toHaveLength(1);
    expect(
      ringArea(splitClippedRing(clipped, { minX: -100, maxX: 100, minZ: 0, maxZ: 100 })[0]!),
    ).toBe(1200);
    for (const piece of splitClippedRing(doubled, { minX: -100, maxX: 100, minZ: 0, maxZ: 100 }))
      expect(ringSelfIntersects(piece)).toBe(false);
  });
});
