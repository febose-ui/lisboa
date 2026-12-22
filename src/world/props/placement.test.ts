import { describe, expect, it } from "vitest";
import type { GeoArea, RoadEdge, TerrainSampler, WorldChunk } from "../../contracts";
import { roadProfile } from "../roads";
import { createPlacer, placeLamps, placeStreetTrees, placeWoodland } from "./placement";

const ring = (minX: number, minZ: number, maxX: number, maxZ: number) => [
  { x: minX, z: minZ },
  { x: maxX, z: minZ },
  { x: maxX, z: maxZ },
  { x: minX, z: maxZ },
];

const area = (tags: Record<string, string>, ...box: [number, number, number, number]): GeoArea => ({
  id: JSON.stringify(box),
  tags,
  footprint: { outer: ring(...box), holes: [] },
});

const road = {
  id: "way/1:0",
  from: "a",
  to: "b",
  class: "residential",
  lanes: 2,
  oneway: "both",
  bridge: false,
  tunnel: false,
  points: [
    { x: 100, z: 0 },
    { x: 100, z: 250 },
  ],
} as unknown as RoadEdge;

const half = roadProfile(road).width / 2;

function chunk(parts: Partial<WorldChunk> = {}): WorldChunk {
  return {
    id: "0,0",
    lod: 0,
    bounds: { minX: 0, minZ: 0, maxX: 250, maxZ: 250 },
    roads: [road],
    buildings: [],
    landuse: [],
    water: [],
    ...parts,
  } as unknown as WorldChunk;
}

const slope: TerrainSampler = {
  getHeightAt: (x) => x * 0.1,
  raycastGround: () => undefined,
};

describe("street furniture placement", () => {
  it("moves a surveyed tree from the drawn carriageway to its kerb", () => {
    const placer = createPlacer(chunk(), slope);
    const [tree] = placeStreetTrees([[100 + half - 0.4, 50, 0]], placer);
    expect(tree!.x).toBeGreaterThanOrEqual(100 + half + 0.64);
    expect(tree!.z).toBeCloseTo(50);
    // Rooted at the lowest side of its base.
    expect(tree!.y).toBeCloseTo((tree!.x - 0.3) * 0.1, 5);
  });

  it("drops props inside buildings and water", () => {
    const placer = createPlacer(
      chunk({
        buildings: [area({ building: "yes" }, 10, 10, 30, 30)] as never,
        water: [area({ natural: "water" }, 40, 10, 60, 30)] as never,
      }),
      slope,
    );
    const points = [
      [20, 20, 0],
      [50, 20, 0],
      [80, 20, 0],
    ] as const;
    expect(placeStreetTrees(points, placer).map(({ x }) => x)).toEqual([80]);
    expect(placeLamps(points, placer, [road])).toHaveLength(1);
  });

  it("prunes a tree that stands close to a wall", () => {
    const near = createPlacer(
      chunk({ buildings: [area({ building: "yes" }, 10, 10, 30, 30)] as never }),
      slope,
    );
    const open = createPlacer(chunk(), slope);
    const spot = [[32, 20, 0]] as const;
    expect(placeStreetTrees(spot, near)[0]!.scale).toBeLessThan(
      placeStreetTrees(spot, open)[0]!.scale,
    );
  });
});

describe("woodland placement", () => {
  const wood = area({ natural: "wood" }, 0, 0, 250, 250);

  it("covers a wood evenly and keeps off its road", () => {
    const trees = placeWoodland(createPlacer(chunk({ landuse: [wood] }), slope));
    const quarters = [0, 0, 0, 0];
    for (const { x, z } of trees) {
      expect(Math.abs(x - 100)).toBeGreaterThan(half + 1.29);
      quarters[(x > 125 ? 1 : 0) + (z > 125 ? 2 : 0)]!++;
    }
    expect(trees.length).toBeGreaterThan(600);
    expect(Math.min(...quarters)).toBeGreaterThan(Math.max(...quarters) * 0.75);
  });

  it("grows the same trees at every level of detail", () => {
    const far = placeWoodland(createPlacer(chunk({ landuse: [wood], lod: 1 }), slope));
    expect(far).toEqual(placeWoodland(createPlacer(chunk({ landuse: [wood] }), slope)));
  });

  it("fills a reserve but leaves its mapped meadows open", () => {
    const reserve = area({ leisure: "nature_reserve" }, 0, 0, 250, 250);
    const meadow = area({ landuse: "meadow" }, 150, 0, 250, 250);
    const trees = placeWoodland(createPlacer(chunk({ landuse: [reserve, meadow] }), slope));
    expect(trees.length).toBeGreaterThan(300);
    for (const { x } of trees) expect(x).toBeLessThanOrEqual(150);
  });
});
