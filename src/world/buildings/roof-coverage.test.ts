import { describe, expect, it } from "vitest";
import type { BoundsXZ, Vec2, Vec3 } from "../../contracts";
import {
  clipRoofFaces,
  footprintRectangleCoverage,
  minimumAreaRectangle,
  parseRoofAngle,
  parseRoofDirection,
  parseRoofOrientation,
  parseRoofShape,
  roofHeightAt,
  roofPlanArea,
  type RoofFace,
} from "./roof";

describe("roof tag parsing coverage", () => {
  it("normalises shape aliases and marks unknown shapes unsupported", () => {
    expect(parseRoofShape(undefined)).toBeUndefined();
    expect(parseRoofShape("  ")).toBeUndefined();
    expect(parseRoofShape("Gable")).toBe("gabled");
    expect(parseRoofShape("  lean-to ")).toBe("skillion");
    expect(parseRoofShape("hip")).toBe("hipped");
    expect(parseRoofShape("shed")).toBe("skillion");
    expect(parseRoofShape("dome")).toBe("unsupported");
    expect(parseRoofShape("__proto__")).toBe("unsupported");
    expect(parseRoofShape("constructor")).toBe("unsupported");
  });

  it("parses angles with an optional degree symbol and rejects out-of-range values", () => {
    expect(parseRoofAngle("30")).toBe(30);
    expect(parseRoofAngle(" 22.5° ")).toBe(22.5);
    expect(parseRoofAngle("+45")).toBe(45);
    expect(parseRoofAngle(".5")).toBe(0.5);
    expect(parseRoofAngle("0")).toBeUndefined();
    expect(parseRoofAngle("85")).toBeUndefined();
    expect(parseRoofAngle("-5")).toBeUndefined();
    expect(parseRoofAngle("steep")).toBeUndefined();
    expect(parseRoofAngle(undefined)).toBeUndefined();
  });

  it("parses compass directions and wraps numeric bearings", () => {
    expect(parseRoofDirection("n")).toBe(0);
    expect(parseRoofDirection("NNE")).toBe(22.5);
    expect(parseRoofDirection("west")).toBe(270);
    expect(parseRoofDirection("90")).toBe(90);
    expect(parseRoofDirection("450")).toBe(90);
    expect(parseRoofDirection("-90")).toBe(270);
    expect(parseRoofDirection("180°")).toBe(180);
    expect(parseRoofDirection("north-east")).toBeUndefined();
    expect(parseRoofDirection("")).toBeUndefined();
    expect(parseRoofDirection(undefined)).toBeUndefined();
  });

  it("parses orientation keywords only", () => {
    expect(parseRoofOrientation("Along")).toBe("along");
    expect(parseRoofOrientation("across")).toBe("across");
    expect(parseRoofOrientation("diagonal")).toBeUndefined();
    expect(parseRoofOrientation(undefined)).toBeUndefined();
  });
});

describe("roof rectangle coverage", () => {
  const square: Vec2[] = [
    { x: 0, z: 0 },
    { x: 10, z: 0 },
    { x: 10, z: 10 },
    { x: 0, z: 10 },
  ];

  it("finds the axis-aligned rectangle of a square", () => {
    const rect = minimumAreaRectangle(square);
    expect(rect).toBeDefined();
    expect(rect!.area).toBeCloseTo(100, 6);
    expect(rect!.centre).toEqual({ x: 5, z: 5 });
    expect(rect!.halfAlong).toBeCloseTo(5, 6);
    expect(rect!.halfAcross).toBeCloseTo(5, 6);
    expect(Math.hypot(rect!.axis.x, rect!.axis.z)).toBeCloseTo(1, 9);
    expect(rect!.axis.x * rect!.perpendicular.x + rect!.axis.z * rect!.perpendicular.z).toBeCloseTo(
      0,
      9,
    );
  });

  it("orients the axis along the long side of a rotated rectangle", () => {
    const angle = Math.PI / 4;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const corners = [
      [0, -2],
      [20, -2],
      [20, 2],
      [0, 2],
    ].map(([x, z]) => ({ x: x! * cos - z! * sin, z: x! * sin + z! * cos }));
    const rect = minimumAreaRectangle(corners)!;
    expect(rect.area).toBeCloseTo(80, 5);
    expect(Math.max(rect.halfAlong, rect.halfAcross)).toBeCloseTo(10, 5);
    expect(Math.min(rect.halfAlong, rect.halfAcross)).toBeCloseTo(2, 5);
    expect(Math.abs(rect.axis.x)).toBeCloseTo(Math.SQRT1_2, 5);
  });

  it("returns undefined for degenerate point sets", () => {
    expect(minimumAreaRectangle([])).toBeUndefined();
    expect(
      minimumAreaRectangle([
        { x: 0, z: 0 },
        { x: 1, z: 1 },
      ]),
    ).toBeUndefined();
    expect(
      minimumAreaRectangle([
        { x: 0, z: 0 },
        { x: 1, z: 1 },
        { x: 2, z: 2 },
      ]),
    ).toBeUndefined();
  });

  it("measures how much of the footprint a rectangle covers", () => {
    expect(footprintRectangleCoverage(square)).toBeCloseTo(1, 6);
    const lShape: Vec2[] = [
      { x: 0, z: 0 },
      { x: 20, z: 0 },
      { x: 20, z: 5 },
      { x: 5, z: 5 },
      { x: 5, z: 20 },
      { x: 0, z: 20 },
    ];
    expect(footprintRectangleCoverage(lShape)).toBeLessThan(0.94);
    expect(footprintRectangleCoverage([])).toBeUndefined();
  });
});

describe("roof faces coverage", () => {
  const faces: RoofFace[] = [
    {
      a: { x: 0, y: 0, z: 0 },
      b: { x: 10, y: 5, z: 0 },
      c: { x: 10, y: 0, z: 10 },
      kind: "roof",
    },
    {
      a: { x: 0, y: 0, z: 0 },
      b: { x: 10, y: 0, z: 10 },
      c: { x: 0, y: 0, z: 10 },
      kind: "gable",
    },
  ];

  it("clips faces to tile bounds and keeps the pieces complementary", () => {
    const half: BoundsXZ = { minX: 5, minZ: 0, maxX: 100, maxZ: 100 };
    const clipped = clipRoofFaces(faces.slice(0, 1), half);
    expect(clipped.length).toBeGreaterThanOrEqual(1);
    for (const face of clipped) {
      for (const point of [face.a, face.b, face.c]) {
        expect(point.x).toBeGreaterThanOrEqual(5 - 1e-9);
      }
    }
    const full = clipRoofFaces(faces.slice(0, 1), { minX: -10, minZ: -10, maxX: 20, maxZ: 20 });
    expect(full).toEqual(faces.slice(0, 1));
  });

  it("measures only roof triangles and ignores walls", () => {
    expect(roofPlanArea({ faces } as never)).toBeCloseTo(50, 6);
  });

  it("interpolates heights inside roof triangles and ignores gables", () => {
    const roof = faces[0]!;
    expect(roofHeightAt([roof], 10, 0)).toBeCloseTo(5, 6);
    expect(roofHeightAt([roof], 10, 10)).toBeCloseTo(0, 6);
    expect(roofHeightAt([roof], 5, 0)).toBeCloseTo(2.5, 6);
    expect(roofHeightAt([roof], 100, 100)).toBeUndefined();
    expect(roofHeightAt([faces[1]!], 1, 1)).toBeUndefined();
    const degenerate: RoofFace = {
      a: { x: 0, y: 0, z: 0 },
      b: { x: 1, y: 0, z: 1 },
      c: { x: 2, y: 0, z: 2 },
      kind: "roof",
    };
    expect(roofHeightAt([degenerate], 0, 0)).toBeUndefined();
  });

  it("preserves the face kind when clipping", () => {
    const clipped = clipRoofFaces(faces, { minX: 0, minZ: 0, maxX: 10, maxZ: 10 });
    expect(clipped.map((face) => face.kind)).toEqual(["roof", "gable"]);
  });

  it("returns an empty clip for faces completely outside the bounds", () => {
    const outside: Vec3[] = [
      { x: 20, y: 0, z: 20 },
      { x: 30, y: 0, z: 20 },
      { x: 30, y: 0, z: 30 },
    ];
    const clipped = clipRoofFaces(
      [{ a: outside[0]!, b: outside[1]!, c: outside[2]!, kind: "roof" }],
      { minX: 0, minZ: 0, maxX: 10, maxZ: 10 },
    );
    expect(clipped).toEqual([]);
  });

  it("does not emit duplicate-vertex or zero-area triangles when a vertex lies on the clip line", () => {
    const onLine: Vec3[] = [
      { x: 5, y: 4, z: 0 },
      { x: 0, y: 2, z: 0 },
      { x: 10, y: 0, z: 10 },
    ];
    const clipped = clipRoofFaces([{ a: onLine[0]!, b: onLine[1]!, c: onLine[2]!, kind: "roof" }], {
      minX: 5,
      minZ: -10,
      maxX: 20,
      maxZ: 20,
    });
    expect(clipped).toHaveLength(1);
    for (const face of clipped) {
      const points = [face.a, face.b, face.c];
      for (let i = 0; i < 3; i += 1)
        for (let j = i + 1; j < 3; j += 1) {
          const [p, q] = [points[i]!, points[j]!];
          expect(Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z)).toBeGreaterThan(1e-9);
        }
    }
  });
});
