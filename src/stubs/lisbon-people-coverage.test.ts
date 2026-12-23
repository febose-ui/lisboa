import { describe, expect, it } from "vitest";
import type { GeoArea, Vec2, WorldChunk } from "../contracts";
import { flatGrid, makeArea, makeChunk, makeRoad } from "../world/terrain/test-helpers";
import { walkNetwork } from "./lisbon-people";
import { augustaPoint } from "./lisbon-terraces";

const terrain = {
  getHeightAt: (x: number, z: number) => x * 0.01 + z * 0.02,
  raycastGround: () => undefined,
};

function building(
  id: string,
  minX: number,
  minZ: number,
  maxX: number,
  maxZ: number,
  holes: readonly (readonly Vec2[])[] = [],
): GeoArea {
  return {
    id,
    tags: { building: "yes" },
    footprint: {
      outer: [
        { x: minX, z: minZ },
        { x: maxX, z: minZ },
        { x: maxX, z: maxZ },
        { x: minX, z: maxZ },
      ],
      holes,
    },
  };
}

describe("walk network coverage", () => {
  it("links consecutive pedestrian path points with terrain heights", () => {
    const chunk: WorldChunk = {
      ...makeChunk("-2,0" as never, flatGrid({ minX: -500, minZ: 0, maxX: -250, maxZ: 250 }, 2, 2)),
      roads: [
        makeRoad(
          "path",
          [
            { x: 10, z: 20 },
            { x: 30, z: 20 },
            { x: 50, z: 20 },
          ],
          "pedestrian",
        ),
        makeRoad(
          "road",
          [
            { x: 10, z: 50 },
            { x: 50, z: 50 },
          ],
          "residential",
        ),
        makeRoad(
          "path-road",
          [
            { x: 10, z: 80 },
            { x: 50, z: 80 },
          ],
          "path",
        ),
      ],
    };
    const network = walkNetwork(chunk, terrain);
    expect(network.nodes.map((node) => node.id)).toEqual([
      "10.00,20.00",
      "30.00,20.00",
      "50.00,20.00",
      "10.00,80.00",
      "50.00,80.00",
    ]);
    expect(network.nodes[0]?.position).toEqual({ x: 10, y: 0.5, z: 20 });
    expect(network.links).toEqual([
      { from: "10.00,20.00", to: "30.00,20.00" },
      { from: "30.00,20.00", to: "50.00,20.00" },
      { from: "10.00,80.00", to: "50.00,80.00" },
    ]);
  });

  it("ignores bridges, tunnels, elevated roads and non-pedestrian classes", () => {
    const base = makeRoad(
      "edge",
      [
        { x: 10, z: 10 },
        { x: 50, z: 10 },
      ],
      "path",
    );
    const chunk: WorldChunk = {
      ...makeChunk("1,1" as never, flatGrid({ minX: 0, minZ: 0, maxX: 250, maxZ: 250 }, 2, 2)),
      roads: [
        { ...base, id: "bridge", bridge: true },
        { ...base, id: "tunnel", tunnel: true },
        { ...base, id: "upper", layer: 1 },
        { ...base, id: "service", class: "service" },
      ],
    };
    expect(walkNetwork(chunk, terrain)).toEqual({ nodes: [], links: [] });
  });

  it("blocks walks that cross a building or the river", () => {
    const chunk: WorldChunk = {
      ...makeChunk("-2,0" as never, flatGrid({ minX: -500, minZ: 0, maxX: -250, maxZ: 250 }, 2, 2)),
      roads: [
        makeRoad(
          "through",
          [
            { x: 10, z: 20 },
            { x: 50, z: 20 },
          ],
          "pedestrian",
        ),
        makeRoad(
          "clear",
          [
            { x: 10, z: 60 },
            { x: 50, z: 60 },
          ],
          "pedestrian",
        ),
      ],
      buildings: [building("building", 25, 15, 35, 25)],
      water: [makeArea("river", { natural: "water" }, 60, 50, 80, 90)],
    };
    const network = walkNetwork(chunk, terrain);
    expect(network.links).toEqual([{ from: "10.00,60.00", to: "50.00,60.00" }]);
  });

  it("allows a walk that stays inside one courtyard hole", () => {
    const courtyard = [
      { x: 20, z: 15 },
      { x: 40, z: 15 },
      { x: 40, z: 25 },
      { x: 20, z: 25 },
    ];
    const chunk: WorldChunk = {
      ...makeChunk(
        "-2,1" as never,
        flatGrid({ minX: -500, minZ: 250, maxX: -250, maxZ: 500 }, 2, 2),
      ),
      roads: [
        makeRoad(
          "court",
          [
            { x: 25, z: 20 },
            { x: 35, z: 20 },
          ],
          "pedestrian",
        ),
      ],
      buildings: [building("ring", 10, 10, 50, 30, [courtyard])],
    };
    const network = walkNetwork(chunk, terrain);
    expect(network.links).toEqual([{ from: "25.00,20.00", to: "35.00,20.00" }]);
  });

  it("blocks a walk that leaves a concave courtyard through the building between its arms", () => {
    const courtyard = [
      { x: 10, z: 10 },
      { x: 40, z: 10 },
      { x: 40, z: 20 },
      { x: 20, z: 20 },
      { x: 20, z: 30 },
      { x: 40, z: 30 },
      { x: 40, z: 40 },
      { x: 10, z: 40 },
    ];
    const chunk: WorldChunk = {
      ...makeChunk(
        "-2,1" as never,
        flatGrid({ minX: -500, minZ: 250, maxX: -250, maxZ: 500 }, 2, 2),
      ),
      roads: [
        makeRoad(
          "across",
          [
            { x: 35, z: 12 },
            { x: 35, z: 38 },
          ],
          "pedestrian",
        ),
      ],
      buildings: [building("ring", 0, 0, 50, 50, [courtyard])],
    };
    expect(walkNetwork(chunk, terrain).links).toEqual([]);
  });

  it("adds Augusta boulevard paths on tile -1,-1", () => {
    const chunk = makeChunk("-1,-1", flatGrid({ minX: -250, minZ: -250, maxX: 0, maxZ: 0 }, 2, 2));
    const network = walkNetwork(chunk, terrain);
    expect(network.nodes.length).toBeGreaterThan(50);
    expect(network.links.length).toBeGreaterThan(50);
    const first = augustaPoint(1.94, 16);
    expect(
      network.nodes.some((node) => node.id === `${first.x.toFixed(2)},${first.z.toFixed(2)}`),
    ).toBe(true);
    expect(
      network.links.some(
        (link) =>
          link.from ===
            `${augustaPoint(1.94, 16).x.toFixed(2)},${augustaPoint(1.94, 16).z.toFixed(2)}` &&
          link.to ===
            `${augustaPoint(1.94, 20).x.toFixed(2)},${augustaPoint(1.94, 20).z.toFixed(2)}`,
      ),
    ).toBe(true);
  });

  it("lays an 8 m grid over pedestrian landuse while skipping holes and buildings", () => {
    const plaza: GeoArea = {
      ...makeArea("plaza", { highway: "pedestrian" }, 0, 0, 24, 24),
      footprint: {
        outer: [
          { x: 0, z: 0 },
          { x: 24, z: 0 },
          { x: 24, z: 24 },
          { x: 0, z: 24 },
        ],
        holes: [
          [
            { x: 7, z: 7 },
            { x: 17, z: 7 },
            { x: 17, z: 17 },
            { x: 7, z: 17 },
          ],
        ],
      },
    };
    const chunk = makeChunk(
      "2,2" as never,
      flatGrid({ minX: 500, minZ: 500, maxX: 750, maxZ: 750 }, 2, 2),
      {
        landuse: [plaza],
      },
    );
    const network = walkNetwork(chunk, terrain);
    expect(network.nodes.some((node) => node.id === "0.00,0.00")).toBe(true);
    expect(network.nodes.some((node) => node.id === "16.00,16.00")).toBe(false);
    expect(network.links.length).toBeGreaterThan(0);
    for (const link of network.links) expect(link.from).not.toBe(link.to);
  });
});
