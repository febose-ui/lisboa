import { describe, expect, it } from "vitest";
import type { RoadEdge, WorldChunk } from "../contracts";
import { headingOf, insideBuilding, nearestRoad, safeGroundPoint } from "./placement";

function chunk(roads: RoadEdge[], buildings: WorldChunk["buildings"] = []): WorldChunk {
  return {
    id: "0,0",
    bounds: { minX: 0, minZ: 0, maxX: 250, maxZ: 250 },
    lod: 0,
    terrain: {
      mesh: null,
      heightmap: {
        bounds: { minX: 0, minZ: 0, maxX: 250, maxZ: 250 },
        columns: 2,
        rows: 2,
        samples: [0, 0, 0, 0],
      },
    },
    roads,
    buildings,
    props: [],
    landuse: [],
    water: [],
    navData: { nodes: [], links: [] },
  };
}

const road = (id: string, points: [number, number][], extra: Partial<RoadEdge> = {}): RoadEdge => ({
  id,
  from: `${id}a`,
  to: `${id}b`,
  points: points.map(([x, z]) => ({ x, y: 0, z })),
  class: "residential",
  lanes: 2,
  oneway: "both",
  speedKph: 50,
  layer: 0,
  bridge: false,
  tunnel: false,
  ...extra,
});

const block = {
  id: "way/1",
  tags: {},
  footprint: {
    outer: [
      { x: 100, z: 100 },
      { x: 140, z: 100 },
      { x: 140, z: 140 },
      { x: 100, z: 140 },
    ],
    holes: [],
  },
};

describe("placement", () => {
  it("headings follow the game convention (zero faces −Z)", () => {
    expect(headingOf(0, -1)).toBeCloseTo(0);
    expect(headingOf(1, 0)).toBeCloseTo(-Math.PI / 2);
  });

  it("snaps to the nearest drivable edge and skips footways", () => {
    const chunks = [
      chunk([
        road(
          "foot",
          [
            [0, 50],
            [250, 50],
          ],
          { class: "path" },
        ),
        road("street", [
          [0, 80],
          [250, 80],
        ]),
      ]),
    ];
    const snap = nearestRoad(chunks, { x: 120, z: 55 });
    expect(snap?.edge.id).toBe("street");
    expect(snap?.z).toBeCloseTo(80);
    expect(snap?.distance).toBeCloseTo(25);
  });

  it("detects building interiors and moves the point onto a road", () => {
    const chunks = [
      chunk(
        [
          road("street", [
            [0, 160],
            [250, 160],
          ]),
        ],
        [block],
      ),
    ];
    expect(insideBuilding(chunks, { x: 120, z: 120 })).toBe(true);
    expect(insideBuilding(chunks, { x: 120, z: 150 })).toBe(false);
    expect(insideBuilding(chunks, { x: 120, z: 141 }, 1.6)).toBe(true);
    // A mass lifted on min_height (an arcade's upper floors) leaves the ground open.
    const lifted = [chunk([], [{ ...block, tags: { ...block.tags, min_height: "6.4" } }])];
    expect(insideBuilding(lifted, { x: 120, z: 120 })).toBe(false);
    const safe = safeGroundPoint(chunks, { x: 120, z: 120 }, 0);
    expect(safe.snapped).toBe(true);
    expect(safe.z).toBeCloseTo(160);
    expect(safeGroundPoint(chunks, { x: 20, z: 20 }, 1).snapped).toBe(false);
  });

  it("ignores bridge decks when asked for ground-level roads", () => {
    const chunks = [
      chunk([
        road(
          "deck",
          [
            [0, 10],
            [250, 10],
          ],
          { bridge: true, layer: 1 },
        ),
        road("street", [
          [0, 60],
          [250, 60],
        ]),
      ]),
    ];
    expect(nearestRoad(chunks, { x: 50, z: 12 }, { groundOnly: true })?.edge.id).toBe("street");
  });
});
