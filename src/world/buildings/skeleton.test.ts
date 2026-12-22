import { describe, expect, it } from "vitest";
import type { GeoArea, Vec2, WorldChunk } from "../../contracts";
import { buildChunkBuildingGeometry } from "./builder";
import { ringArea } from "./footprint";
import { resolveBuildingHeight } from "./height";
import { roofSkeleton, type RoofSkeleton } from "./skeleton";

const ring = (...points: [number, number][]): Vec2[] => points.map(([x, z]) => ({ x, z }));
const square = (min: number, max: number) => ring([min, min], [max, min], [max, max], [min, max]);

function area({ slopes, top }: RoofSkeleton): number {
  return [...slopes, ...top].reduce((sum, polygon) => sum + ringArea(polygon), 0);
}

describe("roof skeleton", () => {
  it("ridges a rectangle half-way across", () => {
    const roof = roofSkeleton(ring([0, 0], [30, 0], [30, 10], [0, 10]))!;
    expect(roof.depth).toBeCloseTo(5);
    expect(roof.slopes).toHaveLength(4);
    expect(area(roof)).toBeCloseTo(300);
  });

  it("covers an L plan whichever way the ring is wound", () => {
    const plan = ring([0, 0], [30, 0], [30, 10], [12, 10], [12, 25], [0, 25]);
    for (const outline of [plan, [...plan].reverse()]) {
      const roof = roofSkeleton(outline)!;
      expect(area(roof)).toBeCloseTo(480);
      // Deepest where the two wings meet.
      expect(roof.depth).toBeGreaterThan(5.9);
      expect(roof.depth).toBeLessThan(7);
    }
  });

  it("slopes to the street and to the courtyard, leaving the courtyard open", () => {
    const roof = roofSkeleton(square(0, 40), [square(10, 30)])!;
    expect(roof.depth).toBeCloseTo(5);
    expect(area(roof)).toBeCloseTo(1200);
    for (const { x, z } of roof.slopes.flat())
      expect(x > 10.01 && x < 29.99 && z > 10.01 && z < 29.99).toBe(false);
  });

  it("levels off at the limit", () => {
    const roof = roofSkeleton(square(0, 40), [square(15, 25)], 3)!;
    expect(roof.depth).toBeCloseTo(3);
    expect(roof.top.length).toBeGreaterThan(0);
    expect(area(roof)).toBeCloseTo(1500);
  });
});

describe("roofs across tile lines", () => {
  const outline = ring([230, 40], [280, 40], [280, 70], [262, 70], [262, 100], [230, 100]);
  const tile = (minX: number, outer: Vec2[]): WorldChunk => {
    const bounds = { minX, minZ: 0, maxX: minX + 250, maxZ: 250 };
    const building: GeoArea = {
      id: "way/1",
      tags: { building: "yes", height: "14" },
      footprint: { outer, holes: [] },
    };
    return {
      id: `${minX / 250},0`,
      bounds,
      lod: 0,
      terrain: { mesh: null, heightmap: { bounds, columns: 2, rows: 2, samples: [0, 0, 0, 0] } },
      roads: [],
      buildings: [building],
      landuse: [],
      water: [],
      props: [],
      navData: { nodes: [], links: [] },
    } as unknown as WorldChunk;
  };
  const west = tile(0, ring([230, 40], [250, 40], [250, 100], [230, 100]));
  const east = tile(250, ring([250, 40], [280, 40], [280, 70], [262, 70], [262, 100], [250, 100]));
  const build = (chunk: WorldChunk, whole: boolean) =>
    buildChunkBuildingGeometry(chunk, {
      pitchedRoofs: true,
      skipSeamWalls: false,
      paint: ({ footprint }) => (ringArea(footprint.outer) > 1500 ? { roof: [0.3, 0.3, 0.3] } : {}),
      ...(whole
        ? { whole: () => ({ ground: [0, 0] as const, footprint: { outer: outline, holes: [] } }) }
        : {}),
    });
  /** Height of the roof along the tile line, by distance along it. */
  const profile = ({ geometry }: ReturnType<typeof build>) => {
    const position = geometry.getAttribute("position");
    const normal = geometry.getAttribute("normal");
    const heights = new Map<string, number>();
    for (let i = 0; i < position.count; i++)
      if (Math.abs(position.getX(i) - 250) < 1e-4 && normal.getY(i) > 0.1)
        heights.set(position.getZ(i).toFixed(2), +position.getY(i).toFixed(3));
    return [...heights].sort(([a], [b]) => +a - +b);
  };

  it("gives both parts one roof, one colour and no wall along the cut", () => {
    const parts = [build(west, true), build(east, true)];
    const [a, b] = parts.map(profile);
    expect(a!.length).toBeGreaterThan(2);
    expect(new Set(a!.map(([, height]) => height)).size).toBeGreaterThan(1);
    expect(a).toEqual(b);
    for (const { stats, geometry } of parts) {
      expect(stats.pitchedRoofs).toBe(1);
      expect(stats.seamEdgesSkipped).toBe(1);
      // Painted by the size of the whole building, not of the part.
      expect(geometry.getAttribute("buildingPaint")).toBeDefined();
      geometry.dispose();
    }
  });

  it("gives a tile-cut courtyard block one hipped roof across the seam", () => {
    const courtyard = ring([236, 50], [244, 50], [244, 60], [236, 60]);
    const working = (chunk: WorldChunk) =>
      buildChunkBuildingGeometry(
        { ...chunk, buildings: chunk.buildings.map((area) => ({ ...area, id: "way/2" })) },
        {
          pitchedRoofs: true,
          skipSeamWalls: false,
          whole: () => ({ ground: [0, 0], footprint: { outer: outline, holes: [courtyard] } }),
        },
      );
    const parts = [working(west), working(east)];
    const profiles = parts.map(profile);
    expect(profiles[0]!.length).toBeGreaterThan(2);
    expect(new Set(profiles[0]!.map(([, height]) => height)).size).toBeGreaterThan(1);
    expect(profiles[0]).toEqual(profiles[1]);
    for (const { stats, geometry } of parts) {
      expect(stats.pitchedRoofs).toBe(1);
      expect(stats.seamEdgesSkipped).toBe(1);
      geometry.dispose();
    }
  });

  it("stays flat, each part on its own, when the outline is unknown", () => {
    const { stats, geometry } = build(west, false);
    expect(stats.pitchedRoofs).toBe(0);
    expect(geometry.getAttribute("buildingPaint")).toBeUndefined();
    geometry.dispose();
  });
});

describe("buildings on a slope", () => {
  it("keeps the roof above the highest ground under it", () => {
    const footprint = { outer: ring([0, 0], [100, 0], [100, 40], [0, 40]), holes: [] };
    const tags = { building: "retail", height: "6" };
    const sampler = { getHeightAt: (x: number) => x * 0.08, raycastGround: () => undefined };
    const { topY, baseY } = resolveBuildingHeight({ footprint, tags }, { sampler });
    expect(topY).toBeGreaterThan(8 + 2.5);
    expect(baseY).toBeLessThanOrEqual(0);
    // Level ground keeps the mapped height.
    expect(resolveBuildingHeight({ footprint, tags }).height).toBe(6);
  });
});
