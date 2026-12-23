import { describe, expect, it } from "vitest";
import type { PolygonFootprint, Vec2 } from "../../contracts";
import {
  footprintCentroid,
  footprintSamplePoints,
  openRing,
  pointInRing,
  ringArea,
  ringSelfIntersects,
  ringsIntersect,
  signedArea,
  triangulateFootprint,
  normalizeCutFootprint,
  repairFootprint,
  validateFootprint,
} from "./footprint";

const square: readonly Vec2[] = [
  { x: 0, z: 0 },
  { x: 10, z: 0 },
  { x: 10, z: 10 },
  { x: 0, z: 10 },
];

const lShape: readonly Vec2[] = [
  { x: 0, z: 0 },
  { x: 80, z: 0 },
  { x: 80, z: 40 },
  { x: 40, z: 40 },
  { x: 40, z: 80 },
  { x: 0, z: 80 },
];

function areaOfTriangles(triangles: ReturnType<typeof triangulateFootprint>): number {
  let total = 0;
  for (const triangle of triangles) {
    const { a, b, c } = triangle;
    total += Math.abs((b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x)) / 2;
  }
  return total;
}

describe("footprint rings", () => {
  it("opens closed rings and removes consecutive duplicates", () => {
    expect(
      openRing([
        { x: 0, z: 0 },
        { x: 0, z: 0 },
        { x: 10, z: 0 },
        { x: 10, z: 10 },
        { x: 0, z: 0 },
      ]),
    ).toEqual([
      { x: 0, z: 0 },
      { x: 10, z: 0 },
      { x: 10, z: 10 },
    ]);
  });

  it("uses a consistent signed area and point test", () => {
    expect(signedArea(square)).toBe(100);
    expect(ringArea(square)).toBe(100);
    expect(pointInRing({ x: 5, z: 5 }, square)).toBe(true);
    expect(pointInRing({ x: 15, z: 5 }, square)).toBe(false);
    expect(pointInRing({ x: 10, z: 5 }, square)).toBe(true);
  });

  it("detects bow ties and overlapping rings", () => {
    expect(
      ringSelfIntersects([
        { x: 0, z: 0 },
        { x: 10, z: 10 },
        { x: 0, z: 10 },
        { x: 10, z: 0 },
      ]),
    ).toBe(true);
    expect(ringSelfIntersects(lShape)).toBe(false);
    expect(
      ringsIntersect(
        square,
        square.map((p) => ({ x: p.x + 5, z: p.z })),
      ),
    ).toBe(true);
    expect(
      ringsIntersect(
        square,
        square.map((p) => ({ x: p.x + 20, z: p.z })),
      ),
    ).toBe(false);
  });

  it("finds a centroid inside concave rings", () => {
    const centroid = footprintCentroid({ outer: lShape, holes: [] });
    expect(pointInRing(centroid, lShape)).toBe(true);
  });

  it("samples ring vertices, edge midpoints and the centroid", () => {
    const points = footprintSamplePoints({ outer: square, holes: [] }, 4);
    expect(points.length).toBeGreaterThan(4);
    expect(points).toContainEqual({ x: 5, z: 5 });
  });
});

describe("footprint repair", () => {
  const box = (x0: number, z0: number, x1: number, z1: number) => [
    { x: x0, z: z0 },
    { x: x1, z: z0 },
    { x: x1, z: z1 },
    { x: x0, z: z1 },
  ];
  const repaired = (footprint: PolygonFootprint) =>
    repairFootprint(footprint).map((piece) => {
      const result = validateFootprint(piece);
      if (!result.ok) throw new Error(result.detail);
      return result.footprint;
    });

  it("opens a courtyard that a tile edge cut through", () => {
    // The tile ends at x = 0, so the hole lies along the outer edge.
    const pieces = repaired({ outer: box(-30, 0, 0, 40), holes: [box(-15, 10, 0, 30)] });
    expect(pieces).toHaveLength(1);
    expect(pieces[0]?.area).toBeCloseTo(1200 - 300, 3);
    expect(pieces[0]?.holes).toHaveLength(0);
  });

  it("splits a block that a cut courtyard divides in two", () => {
    const pieces = repaired({ outer: box(-30, 0, 0, 40), holes: [box(-30, 10, 0, 30)] });
    expect(pieces.map((piece) => Math.round(piece.area)).sort()).toEqual([300, 600 - 300]);
  });

  it("keeps a whole courtyard beside a cut one", () => {
    const pieces = repaired({
      outer: box(-60, 0, 0, 40),
      holes: [box(-15, 10, 0, 30), box(-50, 10, -30, 30)],
    });
    expect(pieces).toHaveLength(1);
    expect(pieces[0]?.holes).toHaveLength(1);
    expect(pieces[0]?.area).toBeCloseTo(2400 - 300 - 400, 3);
  });

  it("untwists a bow-tie into both of its halves", () => {
    const pieces = repaired({
      outer: [
        { x: 0, z: 0 },
        { x: 10, z: 10 },
        { x: 0, z: 10 },
        { x: 10, z: 0 },
      ],
      holes: [],
    });
    expect(pieces).toHaveLength(2);
    for (const piece of pieces) expect(piece.area).toBeCloseTo(25, 3);
  });

  it("separates an outline pinched at one corner", () => {
    const pieces = repaired({
      outer: [
        { x: 0, z: 0 },
        { x: 10, z: 0 },
        { x: 10, z: 10 },
        { x: 20, z: 10 },
        { x: 20, z: 20 },
        { x: 10, z: 20 },
        { x: 10, z: 10 },
        { x: 0, z: 10 },
      ],
      holes: [],
    });
    expect(pieces.map((piece) => Math.round(piece.area))).toEqual([100, 100]);
  });

  it("gives up on outlines without area", () => {
    expect(repairFootprint({ outer: box(0, 0, 10, 0), holes: [] })).toEqual([]);
    expect(repairFootprint({ outer: [{ x: Number.NaN, z: 0 }], holes: [] })).toEqual([]);
  });

  it("normalizes a cut building only when its repair keeps one piece", () => {
    const valid = normalizeCutFootprint({ outer: square, holes: [] });
    expect(valid?.area).toBeCloseTo(100, 6);
    const opened = normalizeCutFootprint({
      outer: box(-30, 0, 0, 40),
      holes: [box(-15, 10, 0, 30)],
    });
    expect(opened?.area).toBeCloseTo(900, 3);
    expect(opened?.holes).toHaveLength(0);
    expect(
      normalizeCutFootprint({ outer: box(-30, 0, 0, 40), holes: [box(-30, 10, 0, 30)] }),
    ).toBeUndefined();
    expect(normalizeCutFootprint({ outer: [{ x: Number.NaN, z: 0 }], holes: [] })).toBeUndefined();
  });
});

describe("footprint validation", () => {
  it("accepts a concave outline and keeps positive orientation", () => {
    const result = validateFootprint({ outer: [...lShape].reverse(), holes: [] });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.footprint.area).toBeCloseTo(4800, 6);
    expect(signedArea(result.footprint.outer)).toBeGreaterThan(0);
  });

  it("subtracts courtyards and orients hole rings inward", () => {
    const hole = square.map((point) => ({ x: point.x + 2, z: point.z + 2 }));
    const result = validateFootprint({
      outer: square.map((point) => ({ x: point.x * 8, z: point.z * 8 })),
      holes: [hole],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.footprint.outerArea).toBeCloseTo(6400, 6);
    expect(result.footprint.holeArea).toBeCloseTo(100, 6);
    expect(result.footprint.area).toBeCloseTo(6300, 6);
    for (const courtyard of result.footprint.holes) expect(signedArea(courtyard)).toBeLessThan(0);
  });

  it("rejects malformed and degenerate footprints with a reason", () => {
    const cases: [string, PolygonFootprint, string][] = [
      [
        "non-finite",
        {
          outer: [
            { x: Number.NaN, z: 0 },
            { x: 1, z: 0 },
            { x: 1, z: 1 },
          ],
          holes: [],
        },
        "non-finite",
      ],
      [
        "too short",
        {
          outer: [
            { x: 0, z: 0 },
            { x: 1, z: 1 },
          ],
          holes: [],
        },
        "outer-too-short",
      ],
      [
        "collinear",
        {
          outer: [
            { x: 0, z: 0 },
            { x: 5, z: 0 },
            { x: 10, z: 0 },
          ],
          holes: [],
        },
        "zero-area",
      ],
      [
        "bow tie",
        {
          outer: [
            { x: 0, z: 0 },
            { x: 10, z: 10 },
            { x: 0, z: 10 },
            { x: 10, z: 0 },
          ],
          holes: [],
        },
        "self-intersecting",
      ],
      [
        "hole outside",
        {
          outer: square,
          holes: [
            [
              { x: 50, z: 0 },
              { x: 54, z: 0 },
              { x: 54, z: 4 },
              { x: 50, z: 4 },
            ],
          ],
        },
        "hole-outside",
      ],
      [
        "hole too large",
        {
          outer: square,
          holes: [
            [
              { x: 0, z: 0 },
              { x: 10, z: 0 },
              { x: 10, z: 10 },
              { x: 0, z: 10 },
            ],
          ],
        },
        "hole-too-large",
      ],
      [
        "overlapping holes",
        {
          outer: square.map((point) => ({ x: point.x * 4, z: point.z * 4 })),
          holes: [
            [
              { x: 2, z: 2 },
              { x: 12, z: 2 },
              { x: 12, z: 12 },
              { x: 2, z: 12 },
            ],
            [
              { x: 8, z: 8 },
              { x: 18, z: 8 },
              { x: 18, z: 18 },
              { x: 8, z: 18 },
            ],
          ],
        },
        "hole-overlap",
      ],
    ];

    for (const [label, footprint, reason] of cases) {
      const result = validateFootprint(footprint);
      expect(result.ok, label).toBe(false);
      if (!result.ok) expect(result.reason, label).toBe(reason);
    }
  });
});

describe("roof triangulation", () => {
  it("triangulates a concave outline with upward normals", () => {
    const triangles = triangulateFootprint(lShape);
    expect(triangles.length).toBe(lShape.length - 2);
    expect(areaOfTriangles(triangles)).toBeCloseTo(4800, 6);
    for (const { a, b, c } of triangles) {
      expect((b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z)).toBeGreaterThan(0);
    }
  });

  it("removes courtyard area from the roof", () => {
    const outer = square.map((point) => ({ x: point.x * 8, z: point.z * 8 }));
    const hole = square.map((point) => ({ x: point.x * 2 + 16, z: point.z * 2 + 16 }));
    const triangles = triangulateFootprint(outer, [hole]);
    expect(areaOfTriangles(triangles)).toBeCloseTo(6400 - 400, 6);
  });

  it("returns no triangles for an unusable outline", () => {
    expect(
      triangulateFootprint([
        { x: 0, z: 0 },
        { x: 1, z: 1 },
      ]),
    ).toEqual([]);
  });
});
