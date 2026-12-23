import { describe, expect, it } from "vitest";
import type { BoundsXZ, PolygonFootprint } from "../../contracts";
import { footprintTouchesChunkBoundary, isBoundaryEdge, isCutThrough } from "./seams";

const bounds: BoundsXZ = { minX: 0, minZ: 0, maxX: 250, maxZ: 250 };

describe("building seams coverage", () => {
  it("recognises edges that run along the same tile side", () => {
    expect(isBoundaryEdge({ x: 0, z: 10 }, { x: 0, z: 50 }, bounds)).toBe(true);
    expect(isBoundaryEdge({ x: 250, z: 10 }, { x: 250, z: 50 }, bounds)).toBe(true);
    expect(isBoundaryEdge({ x: 10, z: 0 }, { x: 50, z: 0 }, bounds)).toBe(true);
    expect(isBoundaryEdge({ x: 10, z: 250 }, { x: 50, z: 250 }, bounds)).toBe(true);
    expect(isBoundaryEdge({ x: 0, z: 10 }, { x: 10, z: 0 }, bounds)).toBe(false);
    expect(isBoundaryEdge({ x: 10, z: 10 }, { x: 50, z: 10 }, bounds)).toBe(false);
  });

  it("accepts points within the seam epsilon", () => {
    expect(isBoundaryEdge({ x: 0.00005, z: 10 }, { x: 0, z: 50 }, bounds)).toBe(true);
    expect(isBoundaryEdge({ x: 0.01, z: 10 }, { x: 0, z: 50 }, bounds)).toBe(false);
  });

  it("flags footprints whose outer ring or hole touches a tile edge", () => {
    expect(
      footprintTouchesChunkBoundary(
        {
          outer: [
            { x: 10, z: 10 },
            { x: 250, z: 10 },
            { x: 20, z: 30 },
          ],
          holes: [],
        },
        bounds,
      ),
    ).toBe(true);
    expect(
      footprintTouchesChunkBoundary(
        {
          outer: [
            { x: 10, z: 10 },
            { x: 100, z: 10 },
            { x: 100, z: 100 },
          ],
          holes: [
            [
              { x: 20, z: 0 },
              { x: 30, z: 0 },
              { x: 30, z: 10 },
            ],
          ],
        },
        bounds,
      ),
    ).toBe(true);
    expect(
      footprintTouchesChunkBoundary(
        {
          outer: [
            { x: 10, z: 10 },
            { x: 100, z: 10 },
            { x: 100, z: 100 },
          ],
          holes: [],
        },
        bounds,
      ),
    ).toBe(false);
  });

  it("treats a tile-edge wall as a cut when both sides of the midpoint stay in the building", () => {
    const whole: PolygonFootprint = {
      outer: [
        { x: -50, z: -50 },
        { x: 50, z: -50 },
        { x: 50, z: 50 },
        { x: -50, z: 50 },
      ],
      holes: [],
    };
    expect(isCutThrough({ x: 0, z: 0 }, { x: 0, z: 50 }, whole)).toBe(true);
    expect(isCutThrough({ x: -40, z: 0 }, { x: -40, z: 50 }, whole)).toBe(true);
    expect(isCutThrough({ x: 30, z: 0 }, { x: 30, z: 50 }, whole)).toBe(true);
    expect(isCutThrough({ x: 45, z: 0 }, { x: 45, z: 50 }, whole)).toBe(true);
    expect(isCutThrough({ x: -50, z: 0 }, { x: -50, z: 50 }, whole)).toBe(false);
    expect(isCutThrough({ x: 60, z: 0 }, { x: 60, z: 50 }, whole)).toBe(false);
  });

  it("is not a cut when one side falls in a courtyard hole or outside the footprint", () => {
    const whole: PolygonFootprint = {
      outer: [
        { x: -50, z: -50 },
        { x: 50, z: -50 },
        { x: 50, z: 50 },
        { x: -50, z: 50 },
      ],
      holes: [
        [
          { x: 9, z: 0 },
          { x: 40, z: 0 },
          { x: 40, z: 40 },
          { x: 9, z: 40 },
        ],
      ],
    };
    expect(isCutThrough({ x: 9, z: 10 }, { x: 9, z: 30 }, whole)).toBe(false);
    expect(isCutThrough({ x: 0, z: 10 }, { x: 0, z: 30 }, whole)).toBe(true);
    expect(isCutThrough({ x: -10, z: 10 }, { x: -10, z: 30 }, whole)).toBe(true);
  });
});
