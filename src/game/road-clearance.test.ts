import { describe, expect, it } from "vitest";
import type { GeoArea, RoadEdge } from "../contracts";
import { buildingsAcrossRoads } from "./road-clearance";

const square = (id: string, x: number, z: number, half: number): GeoArea => ({
  id,
  tags: { building: "yes" },
  footprint: {
    outer: [
      { x: x - half, z: z - half },
      { x: x + half, z: z - half },
      { x: x + half, z: z + half },
      { x: x - half, z: z + half },
    ],
    holes: [],
  },
});

const road = (
  id: string,
  cls: RoadEdge["class"],
  z0: number,
  z1: number,
  tunnel = false,
): RoadEdge => ({
  id,
  from: `${id}:a`,
  to: `${id}:b`,
  points: [
    { x: 0, y: 0, z: z0 },
    { x: 0, y: 0, z: z1 },
  ],
  class: cls,
  lanes: 2,
  oneway: "both",
  speedKph: 50,
  layer: 0,
  bridge: false,
  tunnel,
});

describe("buildings across roads", () => {
  it("flags a building a street runs through, like the vault under Rua do Alecrim", () => {
    const vault = square("way/708571908", 0, 35, 10);
    const beside = square("way/beside", 20, 35, 8);
    const ids = buildingsAcrossRoads([vault, beside], [road("alecrim", "secondary", 20, 50)]);
    expect([...ids]).toEqual(["way/708571908"]);
  });

  it("ignores a road that only clips a corner, passages tagged as tunnels and service lanes", () => {
    const building = square("b", 0, 35, 10);
    expect(buildingsAcrossRoads([building], [road("short", "residential", 21, 27)]).size).toBe(0);
    expect(
      buildingsAcrossRoads([building], [road("passage", "residential", 20, 50, true)]).size,
    ).toBe(0);
    expect(buildingsAcrossRoads([building], [road("yard", "service", 20, 50)]).size).toBe(0);
  });

  it("keeps buildings under a flyover and over a sunken road", () => {
    const building = square("b", 0, 35, 10);
    const street = road("crossing", "secondary", 20, 50);
    expect(buildingsAcrossRoads([building], [{ ...street, bridge: true }]).size).toBe(0);
    expect(buildingsAcrossRoads([building], [{ ...street, layer: -1 }]).size).toBe(0);
  });

  it("keeps a building when the road crosses its courtyard", () => {
    const ring = square("ring", 0, 35, 10);
    const withCourt: GeoArea = {
      ...ring,
      footprint: {
        outer: ring.footprint.outer,
        holes: [
          [
            { x: -3, z: 26 },
            { x: 3, z: 26 },
            { x: 3, z: 44 },
            { x: -3, z: 44 },
          ],
        ],
      },
    };
    expect(buildingsAcrossRoads([withCourt], [road("court", "residential", 20, 50)]).size).toBe(0);
  });
});
