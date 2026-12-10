import {
  CONTRACT_VERSION,
  type BoundsXZ,
  type GeoArea,
  type GeoLine,
  type GeoPoint,
  type GeoRoad,
  type HeightGrid,
  type NormalizedWorldData,
  type PolygonFootprint,
  type RoadClass,
  type Vec2,
} from "../../src/contracts";

/**
 * Original synthetic fixture for the W02 tile builder. It uses no real OSM or DEM
 * data: four ways cross every tile seam, one bridge shares an OSM node with the
 * ground road at a different layer, and one building straddles a seam.
 */
export const FIXTURE_BOUNDS: BoundsXZ = { minX: 0, minZ: 0, maxX: 1500, maxZ: 1500 };
export const FIXTURE_COLUMNS = 6;
export const FIXTURE_ROWS = 6;
export const FIXTURE_HEIGHTMAP_SIZE = 61;

function syntheticHeight(x: number, z: number): number | null {
  // A missing DEM patch exercises the null sample path in the binary format.
  if (x >= 860 && x <= 940 && z >= 860 && z <= 940) return null;
  return 30 + 18 * Math.sin(x / 140) + 12 * Math.cos(z / 110) + (x > 750 ? 8 : 0) + 0.004 * (x + z);
}

function buildHeightmap(): HeightGrid {
  const samples: (number | null)[] = [];
  for (let row = 0; row < FIXTURE_HEIGHTMAP_SIZE; row += 1) {
    const z = (FIXTURE_BOUNDS.maxZ * row) / (FIXTURE_HEIGHTMAP_SIZE - 1);
    for (let column = 0; column < FIXTURE_HEIGHTMAP_SIZE; column += 1) {
      const x = (FIXTURE_BOUNDS.maxX * column) / (FIXTURE_HEIGHTMAP_SIZE - 1);
      samples.push(syntheticHeight(x, z));
    }
  }
  return {
    bounds: FIXTURE_BOUNDS,
    columns: FIXTURE_HEIGHTMAP_SIZE,
    rows: FIXTURE_HEIGHTMAP_SIZE,
    samples,
  };
}

interface LineSpec {
  readonly id: string;
  readonly points: readonly Vec2[];
  readonly nodePrefix: string;
  nodes?: Readonly<Record<number, string>>;
}

function makeRoad(
  spec: LineSpec,
  roadClass: RoadClass,
  overrides: Partial<GeoRoad> & { readonly tags?: Record<string, string> } = {},
): GeoRoad {
  const nodeIds = spec.points.map(
    (_, index) => spec.nodes?.[index] ?? `${spec.nodePrefix}-${index}`,
  );
  return {
    id: spec.id,
    tags: overrides.tags ?? {},
    nodeIds,
    points: spec.points,
    class: roadClass,
    lanes: overrides.lanes ?? 2,
    oneway: overrides.oneway ?? "both",
    speedKph: overrides.speedKph ?? 40,
    layer: overrides.layer ?? 0,
    bridge: overrides.bridge ?? false,
    tunnel: overrides.tunnel ?? false,
  };
}

function horizontal(z: number, prefix: string, step = 25): LineSpec {
  const points: Vec2[] = [];
  for (let x = 0; x <= FIXTURE_BOUNDS.maxX; x += step) points.push({ x, z });
  return { id: prefix, points, nodePrefix: prefix };
}

function vertical(x: number, prefix: string, step = 25): LineSpec {
  const points: Vec2[] = [];
  for (let z = 0; z <= FIXTURE_BOUNDS.maxZ; z += step) points.push({ x, z });
  return { id: prefix, points, nodePrefix: prefix };
}

function indexOfPoint(points: readonly Vec2[], x: number, z: number): number {
  const index = points.findIndex(
    (point) => Math.abs(point.x - x) < 1e-9 && Math.abs(point.z - z) < 1e-9,
  );
  if (index < 0) throw new Error(`Fixture point ${x},${z} is missing`);
  return index;
}

function ring(points: readonly [number, number][]): PolygonFootprint {
  const outer = points.map(([x, z]) => ({ x, z }));
  outer.push({ ...outer[0]! });
  return { outer, holes: [] };
}

function area(id: string, footprint: PolygonFootprint, tags: Record<string, string> = {}): GeoArea {
  return { id, tags, footprint };
}

export function createMultiTileFixture(): NormalizedWorldData {
  const eastWest = horizontal(125, "fixture/ew");
  const northSouth = vertical(375, "fixture/ns");
  const bridge = horizontal(625, "fixture/bridge");
  const shared = indexOfPoint(eastWest.points, 375, 125);
  const sharedNorthSouth = indexOfPoint(northSouth.points, 375, 125);
  const layeredWest = indexOfPoint(northSouth.points, 375, 625);
  const layeredBridge = indexOfPoint(bridge.points, 375, 625);
  eastWest.nodes = { [shared]: "fixture/junction" };
  northSouth.nodes = { [sharedNorthSouth]: "fixture/junction", [layeredWest]: "fixture/layered" };
  bridge.nodes = { [layeredBridge]: "fixture/layered" };

  const roundaboutPoints: Vec2[] = [];
  for (let index = 0; index < 8; index += 1) {
    const angle = (index / 8) * Math.PI * 2;
    roundaboutPoints.push({ x: 1000 + Math.cos(angle) * 40, z: 1000 + Math.sin(angle) * 40 });
  }
  roundaboutPoints.push({ ...roundaboutPoints[0]! });

  const diagonalPoints: Vec2[] = [];
  for (let index = 0; index <= 26; index += 1) {
    const t = index / 26;
    diagonalPoints.push({ x: t * 1490, z: 1000 + t * 130 });
  }

  const roads: GeoRoad[] = [
    makeRoad(eastWest, "residential", { tags: { name: "Rua do Fixture" } }),
    makeRoad(northSouth, "secondary", {
      lanes: 4,
      speedKph: 50,
      tags: { name: "Avenida do Fixture" },
    }),
    makeRoad(bridge, "primary", {
      layer: 1,
      bridge: true,
      lanes: 4,
      speedKph: 60,
      tags: { name: "Ponte do Fixture", bridge: "yes" },
    }),
    makeRoad(
      { id: "fixture/roundabout", points: roundaboutPoints, nodePrefix: "fixture/roundabout" },
      "living_street",
      { lanes: 1, speedKph: 20, tags: { junction: "roundabout" } },
    ),
    makeRoad(
      { id: "fixture/diagonal", points: diagonalPoints, nodePrefix: "fixture/diagonal" },
      "tertiary",
      { lanes: 2, speedKph: 30, tags: { name: "Travessa do Fixture" } },
    ),
  ];

  const buildings: GeoArea[] = [
    area(
      "fixture/building/seam",
      ring([
        [200, 300],
        [400, 300],
        [400, 470],
        [200, 470],
      ]),
      { building: "yes", name: "Seam block" },
    ),
    area(
      "fixture/building/hole",
      {
        outer: [
          { x: 700, z: 700 },
          { x: 900, z: 700 },
          { x: 900, z: 880 },
          { x: 700, z: 880 },
          { x: 700, z: 700 },
        ],
        holes: [
          [
            { x: 780, z: 760 },
            { x: 840, z: 760 },
            { x: 840, z: 820 },
            { x: 780, z: 820 },
            { x: 780, z: 760 },
          ],
        ],
      },
      { building: "yes" },
    ),
    area(
      "fixture/building/east",
      ring([
        [1050, 300],
        [1150, 300],
        [1150, 380],
        [1050, 380],
      ]),
      { building: "yes" },
    ),
  ];

  const landuse: GeoArea[] = [
    area(
      "fixture/park",
      ring([
        [250, 900],
        [520, 900],
        [520, 1180],
        [250, 1180],
      ]),
      { landuse: "grass", name: "Parque do Fixture" },
    ),
  ];

  const water: GeoArea[] = [
    area(
      "fixture/water",
      ring([
        [0, 1400],
        [1500, 1400],
        [1500, 1500],
        [0, 1500],
      ]),
      { natural: "water" },
    ),
  ];

  const pois: GeoPoint[] = [
    { id: "fixture/poi/one", tags: { amenity: "cafe" }, position: { x: 130, z: 130 } },
    { id: "fixture/poi/two", tags: { tourism: "viewpoint" }, position: { x: 1240, z: 160 } },
    { id: "fixture/poi/seam", tags: { amenity: "bench" }, position: { x: 250, z: 500 } },
  ];

  const rail: GeoLine[] = [
    {
      id: "fixture/rail",
      tags: { railway: "rail" },
      points: [
        { x: 1250, z: 10 },
        { x: 1250, z: 1490 },
      ],
    },
  ];

  return {
    contractVersion: CONTRACT_VERSION,
    bounds: FIXTURE_BOUNDS,
    sources: [
      {
        name: "LISBOA W02 synthetic fixture",
        url: "https://example.invalid/lisboa-w02-fixture",
        license: "CC0-1.0",
        attribution: "Original synthetic fixture by the LISBOA W02 worker",
        version: "1",
      },
      {
        name: "Synthetic elevation lattice",
        url: "https://example.invalid/lisboa-w02-heightmap",
        license: "CC0-1.0",
        attribution: "Original synthetic height function, not Copernicus data",
        version: "1",
      },
    ],
    roads,
    buildings,
    landuse,
    water,
    rail,
    pois,
    heightmap: buildHeightmap(),
  };
}

export function fixtureTileCount(): number {
  return FIXTURE_COLUMNS * FIXTURE_ROWS;
}

/**
 * Original CC0 fixture for the bridge-connectivity regressions: two bridge ways
 * with abutments on lower ground ways, a deck that crosses the 250 m tile seam,
 * a layered crossing with no shared OSM node, and a coincident ground node with a
 * different OSM id that must stay separate.
 */
export const BRIDGE_FIXTURE_BOUNDS: BoundsXZ = { minX: 0, minZ: 0, maxX: 500, maxZ: 250 };
export const BRIDGE_FIXTURE_COLUMNS = 2;
export const BRIDGE_FIXTURE_ROWS = 1;

function bridgeTestHeight(x: number, z: number): number {
  return 18 + 0.02 * x + 0.01 * z;
}

function buildBridgeHeightmap(columns: number, rows: number): HeightGrid {
  const samples: (number | null)[] = [];
  for (let row = 0; row < rows; row += 1) {
    const z = (BRIDGE_FIXTURE_BOUNDS.maxZ * row) / (rows - 1);
    for (let column = 0; column < columns; column += 1) {
      const x = (BRIDGE_FIXTURE_BOUNDS.maxX * column) / (columns - 1);
      samples.push(bridgeTestHeight(x, z));
    }
  }
  return { bounds: BRIDGE_FIXTURE_BOUNDS, columns, rows, samples };
}

export function createBridgeApproachFixture(): NormalizedWorldData {
  const road = (
    id: string,
    nodeIds: readonly string[],
    points: readonly Vec2[],
    overrides: Partial<GeoRoad> & { readonly tags?: Record<string, string> } = {},
  ): GeoRoad => ({
    id,
    tags: overrides.tags ?? {},
    nodeIds,
    points,
    class: overrides.class ?? "residential",
    lanes: overrides.lanes ?? 2,
    oneway: overrides.oneway ?? "both",
    speedKph: overrides.speedKph ?? 40,
    layer: overrides.layer ?? 0,
    bridge: overrides.bridge ?? false,
    tunnel: overrides.tunnel ?? false,
  });

  const roads: GeoRoad[] = [
    road(
      "bridge-test/west",
      ["bridge-test/west-end", "bridge-test/west"],
      [
        { x: 0, z: 125 },
        { x: 100, z: 125 },
      ],
      { tags: { name: "Rua de Aproximação Oeste" } },
    ),
    road(
      "bridge-test/east",
      ["bridge-test/east", "bridge-test/east-end"],
      [
        { x: 400, z: 125 },
        { x: 500, z: 125 },
      ],
      { tags: { name: "Rua de Aproximação Leste" } },
    ),
    road(
      "bridge-test/deck",
      ["bridge-test/west", "deck-1", "deck-2", "deck-3", "bridge-test/east"],
      [
        { x: 100, z: 125 },
        { x: 180, z: 125 },
        { x: 260, z: 125 },
        { x: 340, z: 125 },
        { x: 400, z: 125 },
      ],
      {
        class: "primary",
        lanes: 4,
        speedKph: 60,
        layer: 1,
        bridge: true,
        oneway: "forward",
        tags: { name: "Ponte de Teste", bridge: "yes" },
      },
    ),
    road(
      "bridge-test/under",
      ["under-north", "under-mid", "under-south"],
      [
        { x: 300, z: 0 },
        { x: 300, z: 125 },
        { x: 300, z: 250 },
      ],
      { tags: { name: "Rua Inferior" } },
    ),
    road(
      "bridge-test/coincident",
      ["coincident/start", "coincident/end"],
      [
        { x: 100, z: 125 },
        { x: 100, z: 200 },
      ],
      { tags: { name: "Rua Coincidente" } },
    ),
    road(
      "bridge-test/reverse-west",
      ["reverse/west", "reverse/west-end"],
      [
        { x: 100, z: 50 },
        { x: 0, z: 50 },
      ],
      {},
    ),
    road(
      "bridge-test/reverse-east",
      ["reverse/east", "reverse/east-end"],
      [
        { x: 400, z: 50 },
        { x: 500, z: 50 },
      ],
      {},
    ),
    road(
      "bridge-test/reverse-deck",
      ["reverse/west", "reverse/mid", "reverse/east"],
      [
        { x: 100, z: 50 },
        { x: 250, z: 50 },
        { x: 400, z: 50 },
      ],
      {
        class: "secondary",
        lanes: 2,
        speedKph: 50,
        layer: 1,
        bridge: true,
        oneway: "reverse",
        tags: { name: "Ponte Inversa", bridge: "yes" },
      },
    ),
  ];

  return {
    contractVersion: CONTRACT_VERSION,
    bounds: BRIDGE_FIXTURE_BOUNDS,
    sources: [
      {
        name: "LISBOA W02 bridge-connectivity fixture",
        url: "https://example.invalid/lisboa-w02-bridge-fixture",
        license: "CC0-1.0",
        attribution: "Original synthetic bridge fixture by the LISBOA W02 worker",
        version: "1",
      },
      {
        name: "Synthetic bridge elevation lattice",
        url: "https://example.invalid/lisboa-w02-bridge-heightmap",
        license: "CC0-1.0",
        attribution: "Original synthetic height function, not Copernicus data",
        version: "1",
      },
    ],
    roads,
    buildings: [],
    landuse: [],
    water: [],
    rail: [],
    pois: [],
    heightmap: buildBridgeHeightmap(51, 26),
  };
}
