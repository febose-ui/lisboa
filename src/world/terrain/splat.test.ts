import { describe, expect, it } from "vitest";
import { chunkBounds } from "../../contracts";
import {
  createSplatContext,
  distanceToPolyline,
  pointInFootprint,
  roadHalfWidth,
  roadSidewalkWidth,
  splatWeightsAt,
} from "./splat";
import { makeArea, makeChunk, makeRoad } from "./test-helpers";

const bounds = chunkBounds(0, 0);

function weightsFor(
  chunk: ReturnType<typeof makeChunk>,
  x: number,
  z: number,
  normal = { x: 0, y: 1, z: 0 },
) {
  const weights = splatWeightsAt(createSplatContext(chunk), x, z, normal);
  expect(
    weights.asphalt + weights.calcada + weights.grass + weights.forest + weights.dirt,
  ).toBeCloseTo(1, 6);
  return weights;
}

describe("terrain surface splat", () => {
  it("paints carriageways, calçada margins and dirt paths", () => {
    const residential = makeChunk(
      "0,0",
      {
        bounds,
        columns: 2,
        rows: 2,
        samples: [0, 0, 0, 0],
      },
      {
        roads: [
          makeRoad("street", [
            { x: 0, z: 125 },
            { x: 250, z: 125 },
          ]),
        ],
      },
    );
    expect(weightsFor(residential, 125, 125).asphalt).toBeGreaterThan(0.9);
    expect(weightsFor(residential, 100, 123).asphalt).toBeGreaterThan(0.9);
    const sidewalk = weightsFor(residential, 125, 129);
    expect(sidewalk.calcada).toBeGreaterThan(0.4);
    expect(sidewalk.asphalt).toBeLessThan(0.2);

    const pedestrian = makeChunk(
      "0,1",
      {
        bounds: chunkBounds(0, 1),
        columns: 2,
        rows: 2,
        samples: [0, 0, 0, 0],
      },
      {
        roads: [
          makeRoad(
            "lane",
            [
              { x: 0, z: 375 },
              { x: 250, z: 375 },
            ],
            "pedestrian",
          ),
        ],
      },
    );
    const paving = weightsFor(pedestrian, 125, 375);
    expect(paving.calcada).toBeGreaterThan(0.9);
    expect(paving.asphalt).toBeLessThan(0.01);

    const trail = makeChunk(
      "0,2",
      {
        bounds: chunkBounds(0, 2),
        columns: 2,
        rows: 2,
        samples: [0, 0, 0, 0],
      },
      {
        roads: [
          makeRoad(
            "trail",
            [
              { x: 0, z: 625 },
              { x: 250, z: 625 },
            ],
            "path",
          ),
        ],
      },
    );
    expect(weightsFor(trail, 125, 625).dirt).toBeGreaterThan(0.8);
  });

  it("uses landuse polygons for forest, grass, dirt and urban calçada", () => {
    const forest = makeChunk(
      "0,0",
      {
        bounds,
        columns: 2,
        rows: 2,
        samples: [0, 0, 0, 0],
      },
      {
        landuse: [makeArea("wood", { natural: "wood" }, 0, 0, 250, 250)],
      },
    );
    expect(weightsFor(forest, 30, 200).forest).toBeGreaterThan(0.7);

    const meadow = makeChunk(
      "0,0",
      {
        bounds,
        columns: 2,
        rows: 2,
        samples: [0, 0, 0, 0],
      },
      {
        landuse: [makeArea("meadow", { landuse: "meadow" }, 0, 0, 250, 250)],
      },
    );
    expect(weightsFor(meadow, 30, 200).grass).toBeGreaterThan(0.6);

    const quarry = makeChunk(
      "0,0",
      {
        bounds,
        columns: 2,
        rows: 2,
        samples: [0, 0, 0, 0],
      },
      {
        landuse: [makeArea("quarry", { landuse: "quarry" }, 0, 0, 250, 250)],
      },
    );
    expect(weightsFor(quarry, 30, 200).dirt).toBeGreaterThan(0.7);

    const urban = makeChunk(
      "0,0",
      {
        bounds,
        columns: 2,
        rows: 2,
        samples: [0, 0, 0, 0],
      },
      {
        landuse: [makeArea("city", { landuse: "residential" }, 0, 0, 250, 250)],
      },
    );
    const paved = weightsFor(urban, 30, 200);
    expect(paved.calcada).toBeGreaterThan(0.2);
    expect(paved.calcada + paved.asphalt).toBeGreaterThan(paved.grass);
  });

  it("adds forest floor and dirt on steep ground away from roads", () => {
    const chunk = makeChunk("0,0", {
      bounds,
      columns: 2,
      rows: 2,
      samples: [0, 0, 0, 0],
    });
    const steep = weightsFor(chunk, 100, 100, { x: 0, y: 0.82, z: 0.57 });
    expect(steep.forest).toBeGreaterThan(0.15);
    expect(steep.dirt).toBeGreaterThan(0.05);
    expect(steep.grass).toBeLessThan(0.8);
  });

  it("keeps a road dominant over underlying landuse", () => {
    const chunk = makeChunk(
      "0,0",
      {
        bounds,
        columns: 2,
        rows: 2,
        samples: [0, 0, 0, 0],
      },
      {
        roads: [
          makeRoad("street", [
            { x: 0, z: 125 },
            { x: 250, z: 125 },
          ]),
        ],
        landuse: [makeArea("wood", { natural: "wood" }, 0, 0, 250, 250)],
      },
    );
    expect(weightsFor(chunk, 125, 125).asphalt).toBeGreaterThan(0.9);
  });

  it("handles footprint holes and polyline distance", () => {
    const outer = [
      { x: 0, z: 0 },
      { x: 10, z: 0 },
      { x: 10, z: 10 },
      { x: 0, z: 10 },
    ];
    const hole = [
      { x: 4, z: 4 },
      { x: 6, z: 4 },
      { x: 6, z: 6 },
      { x: 4, z: 6 },
    ];
    expect(pointInFootprint(outer, [hole], 2, 2)).toBe(true);
    expect(pointInFootprint(outer, [hole], 5, 5)).toBe(false);
    expect(pointInFootprint(outer, [], 15, 5)).toBe(false);
    // Shared tile edges classify as inside on both sides.
    expect(pointInFootprint(outer, [], 10, 5)).toBe(true);
    expect(pointInFootprint(outer, [], 0, 0)).toBe(true);
    expect(pointInFootprint(outer, [hole], 5, 4)).toBe(false);
    expect(
      distanceToPolyline(
        [
          { x: 0, z: 0 },
          { x: 10, z: 0 },
        ],
        5,
        3,
      ),
    ).toBeCloseTo(3, 6);
    expect(
      distanceToPolyline(
        [
          { x: 0, z: 0 },
          { x: 10, z: 0 },
        ],
        -2,
        0,
      ),
    ).toBeCloseTo(2, 6);
    expect(distanceToPolyline([{ x: 3, z: 4 }], 0, 0)).toBeCloseTo(5, 6);
  });

  it("exposes plausible road widths by class", () => {
    expect(roadHalfWidth("motorway")).toBeGreaterThan(roadHalfWidth("residential"));
    expect(roadHalfWidth("residential")).toBeGreaterThan(roadHalfWidth("path"));
    expect(roadSidewalkWidth("motorway")).toBeLessThan(roadSidewalkWidth("residential"));
  });
});

describe("meshed roads", () => {
  it("paints calçada under carriageways that already have road meshes", () => {
    const chunk = {
      roads: [
        makeRoad(
          "r",
          [
            { x: 0, z: 0 },
            { x: 100, z: 0 },
          ],
          "primary",
        ),
      ],
      landuse: [],
      buildings: [],
    } as unknown as Parameters<typeof createSplatContext>[0];
    const plain = splatWeightsAt(createSplatContext(chunk), 50, 0);
    const meshed = splatWeightsAt(createSplatContext(chunk, { meshedRoads: true }), 50, 0);
    expect(plain.asphalt).toBeGreaterThan(0.9);
    expect(meshed.asphalt).toBe(0);
    expect(meshed.calcada).toBeGreaterThan(0.9);
  });

  it("paves unmapped ground beside buildings but leaves gardens and open land green", () => {
    const chunk = {
      roads: [],
      landuse: [makeArea("garden", { leisure: "garden" }, 120, 120, 160, 160)],
      buildings: [
        makeArea("house", { building: "yes" }, 0, 0, 20, 20),
        makeArea("museum", { building: "yes" }, 100, 100, 119, 119),
      ],
    } as unknown as Parameters<typeof createSplatContext>[0];
    const meshed = createSplatContext(chunk, { meshedRoads: true });
    expect(splatWeightsAt(meshed, 22, 10).grass).toBeLessThan(0.01);
    expect(splatWeightsAt(meshed, 22, 10).calcada).toBeGreaterThan(0.7);
    expect(splatWeightsAt(meshed, 60, 60).grass).toBeGreaterThan(0.9);
    expect(splatWeightsAt(meshed, 121, 121).grass).toBeGreaterThan(0.9);
    // Fixture worlds keep the plain rules.
    expect(splatWeightsAt(createSplatContext(chunk), 22, 10).grass).toBeGreaterThan(0.9);
  });
});

describe("ground along a tile line", () => {
  const flat = (z: number) => ({
    bounds: chunkBounds(0, z),
    columns: 2,
    rows: 2,
    samples: [0, 0, 0, 0],
  });
  const block = (tile: number) => [
    makeArea("block", { landuse: "residential" }, 0, tile * 250, 250, tile * 250 + 250),
  ];

  it("takes after a building and a street on the other side", () => {
    const south = makeChunk("0,1", flat(1), { landuse: block(1) });
    const box = { minX: 100, minZ: 230, maxX: 120, maxZ: 245 };
    const { footprint } = makeArea("house", {}, box.minX, box.minZ, box.maxX, box.maxZ);
    const north = {
      ...makeChunk("0,0", flat(0), { landuse: block(0) }),
      buildings: [{ id: "house", footprint, baseHeight: 0, tags: {} }],
    };
    const road = {
      class: "residential" as const,
      points: [
        { x: 200, z: 249 },
        { x: 250, z: 249 },
      ],
    };
    const meshedRoads = true;
    const own = createSplatContext(north, { meshedRoads });
    const alone = createSplatContext(south, { meshedRoads });
    const informed = createSplatContext(south, {
      meshedRoads,
      beyond: { buildings: [box], roads: [road] },
    });
    const beside = splatWeightsAt(own, 110, 250);
    expect(splatWeightsAt(informed, 110, 250)).toEqual(beside);
    expect(splatWeightsAt(alone, 110, 250).grass).toBeGreaterThan(beside.grass + 0.3);
    expect(splatWeightsAt(informed, 225, 250).calcada).toBeGreaterThan(0.9);
  });
});
