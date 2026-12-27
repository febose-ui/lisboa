import { describe, expect, it } from "vitest";
import { chunkBounds } from "../../contracts";
import {
  createGroundProbe,
  createSplatContext,
  distanceToPolyline,
  pointInFootprint,
  roadHalfWidth,
  roadSidewalkWidth,
  splatWeightsAt,
} from "./splat";
import { markStreetsBeside } from "./roadworks";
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

describe("ground on a tile line", () => {
  const flat = (column: number) => ({
    ...{ bounds: chunkBounds(column, 0), columns: 2, rows: 2, samples: [0, 0, 0, 0] },
  });

  it("ignores slivers that clipping leaves along the line", () => {
    const park = (id: string, from: number, to: number) =>
      makeArea(id, { leisure: "park" }, from, 0, to, 250);
    const west = makeChunk("0,0", flat(0), { landuse: [park("west", 100, 250)] });
    const east = makeChunk("1,0", flat(1), {
      landuse: [
        park("east", 250, 400),
        makeArea("sliver", { natural: "bare_rock", surface: "asphalt" }, 250, 0, 250, 250),
      ],
    });
    expect(weightsFor(east, 250, 80)).toEqual(weightsFor(west, 250, 80));
  });

  it("takes the colour of a street next door", () => {
    const block = (column: number, roads: ReturnType<typeof makeRoad>[]) =>
      makeChunk(`${column},0`, flat(column), {
        roads,
        landuse: [
          makeArea("block", { landuse: "residential" }, column * 250, 0, column * 250 + 250, 250),
        ],
      });
    const street = makeRoad("way/1", [
      { x: 253, z: 0 },
      { x: 253, z: 250 },
    ]);
    const west = block(0, []);
    const east = block(1, [street]);
    const before = weightsFor(west, 250, 80);
    markStreetsBeside(west, [street]);
    expect(before.asphalt).toBeLessThan(0.1);
    expect(weightsFor(west, 250, 80)).toEqual(weightsFor(east, 250, 80));
    expect(weightsFor(west, 235, 80).calcada).toBeGreaterThan(before.calcada);
  });
});

describe("terrain surface splat", () => {
  it("retains exact tyre weights across cached cell edges, pavement and open land", () => {
    const bounds = chunkBounds(-1, -1);
    const chunk = makeChunk(
      "-1,-1",
      { bounds, columns: 2, rows: 2, samples: [0, 0, 0, 0] },
      {
        roads: Array.from({ length: 6 }, (_, i) =>
          makeRoad("road" + i, [
            { x: -250, z: -247 + i * 44 },
            { x: 0, z: -230 + i * 44 },
          ]),
        ),
        landuse: [
          makeArea("city", { landuse: "residential" }, -250, -250, 0, 0),
          makeArea("park", { leisure: "park" }, -128, -128, -48, -48),
        ],
        buildings: [makeArea("gallery", { min_height: "7" }, -62, -132, -12, -90)],
      },
    );
    const ctx = createSplatContext(chunk);
    const probe = createGroundProbe(ctx, bounds);
    for (const x of [-251, -250, -155, -125, -62.51, -62.5, -50, -1, 0, 1])
      for (let z = -250; z <= 0; z += 1.25) expect(probe(x, z)).toEqual(splatWeightsAt(ctx, x, z));
  });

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

    const pedestrianSquare = makeChunk(
      "1,0",
      {
        bounds: chunkBounds(1, 0),
        columns: 2,
        rows: 2,
        samples: [0, 0, 0, 0],
      },
      {
        landuse: [
          makeArea(
            "square",
            { area: "yes", highway: "pedestrian", surface: "fine_gravel" },
            250,
            0,
            500,
            250,
          ),
        ],
      },
    );
    const square = weightsFor(pedestrianSquare, 375, 125);
    expect(square.calcada).toBeGreaterThan(0.8);
    expect(square.dirt).toBeLessThan(0.2);
  });

  it("keeps unmapped gaps in the close urban core paved rather than lawn", () => {
    const empty = makeChunk("0,0", {
      bounds,
      columns: 2,
      rows: 2,
      samples: [0, 0, 0, 0],
    });
    const chiado = weightsFor(empty, -485, -310);
    expect(chiado.calcada + chiado.asphalt).toBeGreaterThan(0.7);
    expect(chiado.grass).toBeLessThan(0.1);
    // Open ground outside the close district cores still defaults to grass.
    expect(weightsFor(empty, 100, 100).grass).toBeGreaterThan(0.75);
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
        roads: [
          makeRoad("street", [
            { x: 0, z: 190 },
            { x: 250, z: 190 },
          ]),
        ],
        landuse: [makeArea("city", { landuse: "residential" }, 0, 0, 250, 250)],
      },
    );
    const paved = weightsFor(urban, 30, 200);
    expect(paved.calcada).toBeGreaterThan(0.2);
    expect(paved.calcada + paved.asphalt).toBeGreaterThan(paved.grass);
  });

  it("greens the open ground deep inside a residential block, away from its streets", () => {
    const block = makeChunk(
      "0,0",
      { bounds, columns: 2, rows: 2, samples: [0, 0, 0, 0] },
      {
        roads: [
          makeRoad("street", [
            { x: 0, z: 100 },
            { x: 250, z: 100 },
          ]),
        ],
        landuse: [makeArea("city", { landuse: "residential" }, 0, 0, 250, 250)],
      },
    );
    const kerb = roadHalfWidth("residential") + roadSidewalkWidth("residential");
    const near = weightsFor(block, 60, 100 + kerb + 4);
    const deep = weightsFor(block, 60, 100 + kerb + 40);
    expect(near.calcada).toBeGreaterThan(0.4);
    expect(deep.grass + deep.forest).toBeGreaterThan(0.6);
    expect(deep.calcada).toBeLessThan(0.2);
    // Commercial and port land stays paved however far from a street it is.
    const depot = makeChunk(
      "0,0",
      { bounds, columns: 2, rows: 2, samples: [0, 0, 0, 0] },
      { landuse: [makeArea("depot", { landuse: "commercial" }, 0, 0, 250, 250)] },
    );
    expect(weightsFor(depot, 60, 160).calcada).toBeGreaterThan(0.4);
  });

  it("paves the ground under a lifted mass such as an arcade gallery (R7 C6)", () => {
    const wing = makeArea("wing", { building: "yes", min_height: "6.4" }, 40, 130, 120, 160);
    const block = makeChunk(
      "0,0",
      { bounds, columns: 2, rows: 2, samples: [0, 0, 0, 0] },
      {
        roads: [
          makeRoad("street", [
            { x: 0, z: 100 },
            { x: 250, z: 100 },
          ]),
        ],
        landuse: [makeArea("city", { landuse: "residential" }, 0, 0, 250, 250)],
        buildings: [wing],
      },
    );
    const under = weightsFor(block, 60, 150);
    expect(under.calcada).toBeGreaterThan(0.8);
    expect(under.grass + under.forest).toBe(0);
    // The same distance from the street outside the building still greens.
    const garden = weightsFor(block, 160, 150);
    expect(garden.grass + garden.forest).toBeGreaterThan(0.6);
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
    } as unknown as Parameters<typeof createSplatContext>[0];
    const plain = splatWeightsAt(createSplatContext(chunk), 50, 0);
    const meshed = splatWeightsAt(createSplatContext(chunk, { meshedRoads: true }), 50, 0);
    expect(plain.asphalt).toBeGreaterThan(0.9);
    expect(meshed.asphalt).toBe(0);
    expect(meshed.calcada).toBeGreaterThan(0.9);
  });
});
