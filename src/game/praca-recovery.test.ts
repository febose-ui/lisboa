import { describe, expect, it } from "vitest";
import type { GeoArea, RoadEdge, Vec2, WorldChunk } from "../contracts";
import { buildChunkBuildingGeometry } from "../world/buildings/builder";
import { stuckInBuilding } from "./placement";

// Regression for the "Recovered the car" seen while driving round Praça do
// Comércio (R7 C1). The west wing footprint (way/96315896) is streamed clipped
// to tile (-1,0) and overlapped itself along z = 0, so the builder rejected it:
// no walls, no collider, but the footprint stayed in the placement data. A car
// on the open ground where the wing should stand, e.g. (−95.9, 40), was then
// "inside a building" and the watchdog pulled it out.

const ring = (points: readonly (readonly [number, number])[]): Vec2[] =>
  points.map(([x, z]) => ({ x, z }));

const westWing: GeoArea = {
  id: "way/96315896",
  tags: { building: "government", "building:colour": "#dbbe39", height: "17" },
  footprint: {
    outer: ring([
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
    ]),
    holes: [],
  },
};

const road = (id: string, points: [number, number][]): RoadEdge => ({
  id,
  from: `${id}a`,
  to: `${id}b`,
  points: points.map(([x, z]) => ({ x, y: 4, z })),
  class: "service",
  lanes: 1,
  oneway: "both",
  speedKph: 20,
  layer: 0,
  bridge: false,
  tunnel: false,
});

// The mapped service road that passes through the wing's gateway at x ≈ −250.
const passage = road("way/1056779796", [
  [-244.1, 30],
  [-244.1, 19.6],
  [-250, 0.4],
]);

const tile: WorldChunk = {
  id: "-1,0",
  bounds: { minX: -250, minZ: 0, maxX: 0, maxZ: 250 },
  lod: 0,
  terrain: {
    mesh: null,
    heightmap: {
      bounds: { minX: -250, minZ: 0, maxX: 0, maxZ: 250 },
      columns: 2,
      rows: 2,
      samples: [4, 4, 4, 4],
    },
  },
  roads: [passage],
  buildings: [westWing],
  props: [],
  landuse: [],
  water: [],
  navData: { nodes: [], links: [] },
};

describe("Praça do Comércio recovery regression", () => {
  it("extrudes the clipped west wing instead of rejecting it", () => {
    const { stats, geometry } = buildChunkBuildingGeometry(tile);
    expect(stats.rejected).toBe(0);
    expect(stats.accepted).toBeGreaterThanOrEqual(1);
    expect(stats.wallQuads).toBeGreaterThan(20);
    // The square-facing wall is present: some wall vertices sit on the arcade face.
    const position = geometry.getAttribute("position");
    let onFace = 0;
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i);
      const z = position.getZ(i);
      if (Math.abs(x - -100.6) < 0.05 && Math.abs(z) < 0.05) onFace++;
      if (Math.abs(x - -96.8) < 0.05 && Math.abs(z - 66) < 0.05) onFace++;
    }
    expect(onFace).toBeGreaterThan(0);
    geometry.dispose();
  });

  it("does not treat the car as stuck in the wing's mapped gateway", () => {
    expect(stuckInBuilding([tile], { x: -244.1, z: 19.6 })).toBe(false);
  });

  it("still catches a car that really is inside the wing", () => {
    expect(stuckInBuilding([tile], { x: -95.9, z: 40 })).toBe(true);
  });
});
