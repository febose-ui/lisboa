import { describe, expect, it } from "vitest";
import type { BoundsXZ, ChunkId, GeoArea, Vec2, WorldChunk } from "../../contracts";
import { WaterShoreField } from "./shore-field";

function tileBounds(column: number, row: number): BoundsXZ {
  return {
    minX: column * 250,
    minZ: row * 250,
    maxX: (column + 1) * 250,
    maxZ: (row + 1) * 250,
  };
}

function area(
  id: string,
  outer: readonly Vec2[],
  holes: readonly (readonly Vec2[])[] = [],
): GeoArea {
  return { id, tags: { natural: "water" }, footprint: { outer, holes } };
}

function chunk(column: number, row: number, water: GeoArea[]): WorldChunk {
  const bounds = tileBounds(column, row);
  return {
    id: `${column},${row}` as ChunkId,
    bounds,
    lod: 0,
    terrain: { mesh: null, heightmap: { bounds, columns: 2, rows: 2, samples: [0, 0, 0, 0] } },
    roads: [],
    buildings: [],
    props: [],
    landuse: [],
    water,
    navData: { nodes: [], links: [] },
  };
}

/** One river crossing both tiles, with the west bank at z = 120. */
const river: GeoArea = area("river", [
  { x: -100, z: 120 },
  { x: 600, z: 120 },
  { x: 600, z: 900 },
  { x: -100, z: 900 },
]);

describe("WaterShoreField", () => {
  it("builds a coverage mask and a distance field", () => {
    const field = new WaterShoreField({ cellSize: 4, maxDistance: 120 });
    const stats = field.rebuild([chunk(0, 0, [river]), chunk(1, 0, [river])]);
    expect(stats.columns).toBeGreaterThan(10);
    expect(stats.rows).toBeGreaterThan(10);
    expect(stats.waterCells).toBeGreaterThan(0);
    expect(stats.landCells).toBeGreaterThan(0);
    expect(field.isWater(100, 200)).toBe(true);
    expect(field.isWater(100, 40)).toBe(false);
    const shore = field.distanceAt(100, 124);
    const deep = field.distanceAt(100, 230);
    expect(shore).toBeDefined();
    expect(deep).toBeDefined();
    expect(shore as number).toBeLessThan(deep as number);
    expect(deep as number).toBeLessThanOrEqual(120);
    expect(field.texture.image.width).toBe(stats.columns);
    expect(field.texture.image.height).toBe(stats.rows);
  });

  it("produces the same field regardless of chunk insertion order", () => {
    const west = chunk(0, 0, [river]);
    const east = chunk(1, 0, [river]);
    const forward = new WaterShoreField({ cellSize: 5 });
    const backward = new WaterShoreField({ cellSize: 5 });
    forward.rebuild([west, east]);
    backward.rebuild([east, west]);
    for (let x = 10; x < 480; x += 37) {
      for (let z = 130; z < 240; z += 17) {
        expect(forward.distanceAt(x, z)).toBeCloseTo(backward.distanceAt(x, z) as number, 9);
      }
    }
    expect(Array.from(forward.texture.image.data as Uint8Array)).toEqual(
      Array.from(backward.texture.image.data as Uint8Array),
    );
  });

  it("treats island holes as land", () => {
    const island = area(
      "river-with-island",
      [
        { x: 10, z: 30 },
        { x: 220, z: 30 },
        { x: 220, z: 230 },
        { x: 10, z: 230 },
      ],
      [
        [
          { x: 100, z: 110 },
          { x: 150, z: 110 },
          { x: 150, z: 160 },
          { x: 100, z: 160 },
        ],
      ],
    );
    const field = new WaterShoreField({ cellSize: 4 });
    field.rebuild([chunk(0, 0, [island])]);
    expect(field.isWater(125, 135)).toBe(false);
    expect(field.isWater(50, 200)).toBe(true);
    const islandShore = field.distanceAt(90, 135) as number;
    expect(islandShore).toBeLessThan(40);
  });

  it("coarsens the cell size to respect the cell budget", () => {
    const field = new WaterShoreField({ cellSize: 1, maxCells: 200 });
    const stats = field.rebuild([chunk(0, 0, [river]), chunk(1, 0, [river])]);
    expect(stats.columns * stats.rows).toBeLessThanOrEqual(200);
    expect(stats.cellSize).toBeGreaterThan(1);
  });

  it("releases the old texture storage only when the field changes size", () => {
    const field = new WaterShoreField({ cellSize: 5 });
    let released = 0;
    field.texture.addEventListener("dispose", () => released++);
    field.rebuild([chunk(0, 0, [river])]);
    expect(released).toBe(1);
    field.rebuild([chunk(0, 0, [river])]);
    expect(released).toBe(1);
    field.rebuild([chunk(0, 0, [river]), chunk(1, 0, [river])]);
    expect(released).toBe(2);
  });

  it("clears when no chunks are supplied", () => {
    const field = new WaterShoreField();
    field.rebuild([chunk(0, 0, [river])]);
    const empty = field.rebuild([]);
    expect(empty.columns).toBe(0);
    expect(field.distanceAt(0, 0)).toBeUndefined();
    expect(field.texture.image.width).toBe(1);
  });
});
