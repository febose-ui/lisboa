import { TagusEnvironment } from "./environment";
import { tagusHorizon } from "./tagus-horizon";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { BoundsXZ, ChunkId, GeoArea, Vec2, WorldChunk } from "../../contracts";
import {
  WATER_GRID,
  WATER_LEVEL,
  WATER_SEAM_STEP,
  buildChunkWaterGeometry,
  buildWaterGroup,
  classifyWater,
  clipRingToBounds,
  edgeVertices,
  insertSeamVertices,
  openRing,
  orientUp,
  pointInRing,
  prepareWaterArea,
  signedArea,
  simplifyRing,
  snapRing,
  triangulateWaterRing,
} from "./water";

function area(
  id: string,
  outer: readonly Vec2[],
  holes: readonly (readonly Vec2[])[] = [],
  tags = {},
) {
  return {
    id,
    tags: { natural: "water", ...tags },
    footprint: { outer, holes },
  } as GeoArea;
}

function rectangle(minX: number, minZ: number, maxX: number, maxZ: number): Vec2[] {
  return [
    { x: minX, z: minZ },
    { x: maxX, z: minZ },
    { x: maxX, z: maxZ },
    { x: minX, z: maxZ },
  ];
}

function tileBounds(column: number, row: number): BoundsXZ {
  return {
    minX: column * 250,
    minZ: row * 250,
    maxX: (column + 1) * 250,
    maxZ: (row + 1) * 250,
  };
}

/** Mirror the W02 builder: clip each feature to the tile it belongs to. */
function chunkWith(column: number, row: number, water: readonly GeoArea[]): WorldChunk {
  const bounds = tileBounds(column, row);
  const id = `${column},${row}` as ChunkId;
  return {
    id,
    bounds,
    lod: 0,
    terrain: { mesh: null, heightmap: { bounds, columns: 2, rows: 2, samples: [0, 0, 0, 0] } },
    roads: [],
    buildings: [],
    props: [],
    landuse: [],
    water: water.map((entry) => clipArea(entry, bounds)),
    navData: { nodes: [], links: [] },
  };
}

function clipArea(entry: GeoArea, bounds: BoundsXZ): GeoArea {
  return {
    id: entry.id,
    tags: entry.tags,
    footprint: {
      outer: clipRingToBounds(entry.footprint.outer, bounds),
      holes: entry.footprint.holes
        .map((hole) => clipRingToBounds(hole, bounds))
        .filter((ring) => ring.length >= 3),
    },
  };
}

/** A river passing under the x = 250 and x = 500 seams. */
const river: GeoArea = area("test:river", [
  { x: -120, z: 140 },
  { x: 900, z: 140 },
  { x: 900, z: 900 },
  { x: -120, z: 900 },
]);

function triangleCovers(triangles: { a: Vec2; b: Vec2; c: Vec2 }[], point: Vec2): boolean {
  for (const { a, b, c } of triangles) {
    const denominator = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z);
    if (Math.abs(denominator) < 1e-12) continue;
    const u = ((b.z - c.z) * (point.x - c.x) + (c.x - b.x) * (point.z - c.z)) / denominator;
    const v = ((c.z - a.z) * (point.x - c.x) + (a.x - c.x) * (point.z - c.z)) / denominator;
    const w = 1 - u - v;
    if (u >= 0 && v >= 0 && w >= 0) return true;
  }
  return false;
}

describe("water ring helpers", () => {
  it("orients rings so an upward triangle has negative plan area", () => {
    const clockwise = rectangle(0, 0, 10, 10);
    expect(signedArea(clockwise)).toBeGreaterThan(0);
    expect(signedArea(orientUp(clockwise))).toBeLessThan(0);
    expect(signedArea(orientUp(orientUp(clockwise)))).toBeLessThan(0);
  });

  it("detects points inside rings and holes", () => {
    const ring = rectangle(0, 0, 10, 10);
    expect(pointInRing({ x: 5, z: 5 }, ring)).toBe(true);
    expect(pointInRing({ x: 15, z: 5 }, ring)).toBe(false);
    expect(pointInRing({ x: -5, z: 5 }, ring)).toBe(false);
    expect(openRing([...ring, { ...(ring[0] as Vec2) }])).toHaveLength(4);
  });

  it("clips to a tile and is idempotent", () => {
    const bounds = tileBounds(0, 0);
    const clipped = clipRingToBounds(river.footprint.outer, bounds);
    expect(clipped.length).toBeGreaterThanOrEqual(3);
    for (const point of clipped) {
      expect(point.x).toBeGreaterThanOrEqual(bounds.minX - 1e-9);
      expect(point.x).toBeLessThanOrEqual(bounds.maxX + 1e-9);
    }
    expect(clipRingToBounds(clipped, bounds)).toEqual(clipped);
  });

  it("snaps to the global grid but locks tile edges exactly", () => {
    const bounds = tileBounds(0, 0);
    const near = [
      { x: 0.06, z: 0.06 },
      { x: 249.97, z: 100.06 },
      { x: 30.06, z: 249.97 },
    ];
    const snapped = snapRing(near, bounds, WATER_GRID);
    expect(snapped[0]).toEqual({ x: 0, z: 0 });
    expect(snapped[1]?.x).toBe(250);
    expect(snapped[2]?.z).toBe(250);
    for (const point of snapped) {
      expect(Math.abs(point.x / WATER_GRID - Math.round(point.x / WATER_GRID))).toBeLessThan(1e-9);
    }
  });

  it("keeps bends when simplifying collinear runs", () => {
    const ring = [
      { x: 0, z: 0 },
      { x: 10, z: 0 },
      { x: 20, z: 0 },
      { x: 20, z: 10 },
      { x: 0, z: 10 },
    ];
    expect(simplifyRing(ring)).toHaveLength(4);
  });

  it("inserts identical edge vertices on a global lattice and is idempotent", () => {
    const bounds = tileBounds(0, 0);
    const ring = [
      { x: 250, z: 0 },
      { x: 250, z: 250 },
      { x: 100, z: 250 },
      { x: 100, z: 0 },
    ];
    const once = insertSeamVertices(ring, bounds, WATER_SEAM_STEP);
    const twice = insertSeamVertices(once.ring, bounds, WATER_SEAM_STEP);
    expect(once.inserted).toBeGreaterThan(0);
    expect(twice.inserted).toBe(0);
    expect(twice.ring).toEqual(once.ring);
    const seam = once.ring.filter((point) => point.x === 250);
    for (const point of seam) {
      expect(
        Math.abs(point.z / WATER_SEAM_STEP - Math.round(point.z / WATER_SEAM_STEP)),
      ).toBeLessThan(1e-9);
    }
    // A corner shared by two edges is not subdivided twice.
    const corners = once.ring.filter((point) => point.x === 250 && point.z === 250);
    expect(corners).toHaveLength(1);
  });

  it("drops holes that are not inside the outer ring", () => {
    const prepared = prepareWaterArea(
      area("test:bad-hole", rectangle(0, 0, 100, 100), [rectangle(200, 200, 220, 220)]),
      tileBounds(0, 0),
    );
    expect(prepared).toBeDefined();
    expect(prepared?.holes).toHaveLength(0);
  });

  it("winds every triangle upwards", () => {
    const triangles = triangulateWaterRing(
      [
        { x: 0, z: 0 },
        { x: 100, z: 0 },
        { x: 100, z: 100 },
        { x: 0, z: 100 },
      ],
      [],
    );
    expect(triangles.length).toBe(2);
    for (const { a, b, c } of triangles) {
      const normalY = (b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z);
      expect(normalY).toBeGreaterThan(0);
    }
  });

  it("classifies rivers, harbours and ponds from tags", () => {
    expect(classifyWater(area("a", [], [], { water: "river" }))).toBe("river");
    expect(classifyWater(area("b", [], [], { water: "harbour" }))).toBe("harbour");
    expect(classifyWater(area("c", [], [], { natural: "water" }))).toBe("pond");
  });
});

describe("chunk water geometry", () => {
  it("welds the shared edge of two adjacent chunks exactly", () => {
    const west = buildChunkWaterGeometry(chunkWith(0, 0, [river]));
    const east = buildChunkWaterGeometry(chunkWith(1, 0, [river]));
    const westEdge = edgeVertices(west.geometry, "x", 250);
    const eastEdge = edgeVertices(east.geometry, "x", 250);
    expect(westEdge.length).toBeGreaterThanOrEqual(3);
    expect(westEdge).toEqual(eastEdge);
    for (const point of westEdge) expect(point.y).toBeCloseTo(WATER_LEVEL, 5);
  });

  it("welds the horizontal seam too", () => {
    const shallow = area("test:shallows", [
      { x: 40, z: 120 },
      { x: 700, z: 120 },
      { x: 700, z: 640 },
      { x: 40, z: 640 },
    ]);
    const north = buildChunkWaterGeometry(chunkWith(0, 0, [shallow]));
    const south = buildChunkWaterGeometry(chunkWith(0, 1, [shallow]));
    expect(edgeVertices(north.geometry, "z", 250)).toEqual(edgeVertices(south.geometry, "z", 250));
  });

  it("keeps an island hole dry", () => {
    const island = area(
      "test:island",
      [
        { x: 20, z: 20 },
        { x: 230, z: 20 },
        { x: 230, z: 230 },
        { x: 20, z: 230 },
      ],
      [rectangle(100, 100, 150, 150)],
    );
    const built = buildChunkWaterGeometry(chunkWith(0, 0, [island]));
    expect(built.stats.triangles).toBeGreaterThan(0);
    const position = built.geometry.getAttribute("position");
    const index = built.geometry.getIndex();
    expect(index).not.toBeNull();
    const triangles: { a: Vec2; b: Vec2; c: Vec2 }[] = [];
    for (let offset = 0; offset < (index?.count ?? 0); offset += 3) {
      const points = [0, 1, 2].map((slot) => {
        const vertex = index?.getX(offset + slot) ?? 0;
        return { x: position.getX(vertex), z: position.getZ(vertex) };
      });
      const [a, b, c] = points as [Vec2, Vec2, Vec2];
      triangles.push({ a, b, c });
    }
    expect(triangleCovers(triangles, { x: 125, z: 125 })).toBe(false);
    expect(triangleCovers(triangles, { x: 60, z: 60 })).toBe(true);
  });

  it("reports stats and rejects empty water", () => {
    const built = buildChunkWaterGeometry(chunkWith(0, 0, [river]));
    expect(built.stats.areas).toBe(1);
    expect(built.stats.accepted).toBe(1);
    expect(built.stats.triangles).toBeGreaterThanOrEqual(2);
    expect(built.stats.drawCalls).toBe(1);
    expect(built.stats.vertices).toBeGreaterThanOrEqual(3);
    expect(built.stats.seamVertices).toBeGreaterThan(0);
    expect(built.geometry.getAttribute("aWaterKind")).toBeDefined();
    expect(built.warnings).toHaveLength(0);

    const empty = buildChunkWaterGeometry(chunkWith(0, 0, []));
    expect(empty.stats.accepted).toBe(0);
    expect(empty.stats.drawCalls).toBe(0);
  });

  it("is deterministic for identical input", () => {
    const first = buildChunkWaterGeometry(chunkWith(0, 0, [river]));
    const second = buildChunkWaterGeometry(chunkWith(0, 0, [river]));
    expect(Array.from(first.geometry.getAttribute("position").array)).toEqual(
      Array.from(second.geometry.getAttribute("position").array),
    );
    expect(Array.from(first.geometry.getIndex()?.array ?? [])).toEqual(
      Array.from(second.geometry.getIndex()?.array ?? []),
    );
  });

  it("merges multiple areas into a single draw per chunk", () => {
    const pond = area("test:pond", rectangle(20, 20, 60, 60));
    const built = buildChunkWaterGeometry(chunkWith(0, 0, [river, pond]));
    expect(built.stats.accepted).toBe(2);
    expect(built.stats.drawCalls).toBe(1);
  });

  it("groups chunks into one mesh per water-bearing tile", () => {
    const group = buildWaterGroup(
      [chunkWith(0, 0, [river]), chunkWith(1, 0, [river])],
      new THREE.MeshBasicMaterial(),
    );
    expect(group.group.children).toHaveLength(2);
    expect(group.totals.drawCalls).toBe(2);
    expect(group.totals.triangles).toBeGreaterThan(0);
    for (const child of group.group.children) {
      expect(child).toBeInstanceOf(THREE.Mesh);
      expect(child.name.startsWith("water:")).toBe(true);
    }
  });
});

describe("Tagus extract limits", () => {
  const river = "relation/22661194";
  it.each([
    [5, 6, 1470, 1750, 2220, 1750],
    [-22, 12, -5250, 3090, -5250, 3840],
    [5, 12, 1470, 3090, 2220, 3840],
  ])("keeps a single water draw beyond open tile %i,%i", (i, j, x, z, endX, endZ) => {
    const ring = rectangle(i * 250, j * 250, x, z);
    const chunk = chunkWith(i, j, [area(river, [...ring, ring[0]!])]);
    const original = structuredClone(chunk);
    const env = new TagusEnvironment(new THREE.Scene(), { rain: false });
    const stats = env.attachChunk(chunk);
    expect(stats?.drawCalls).toBe(1);
    const mesh = env.waterGroup.children[0] as THREE.Mesh;
    mesh.geometry.computeBoundingBox();
    expect(mesh.geometry.boundingBox!.max.x).toBe(endX);
    expect(mesh.geometry.boundingBox!.max.z).toBe(endZ);
    env.flushShoreField();
    expect(
      env.shoreField?.isWater(x === 1470 ? x + 10 : x - 10, z === 3090 ? z + 10 : z - 10),
    ).toBe(true);
    expect(chunk).toEqual(original);
    env.detachChunk(chunk.id);
    expect(env.waterChunkCount).toBe(0);
    env.dispose();
  });

  it("preserves the Almada approach, islands, irregular banks and unrelated features", () => {
    const base = rectangle(-5500, 3000, -5250, 3090);
    for (const chunk of [
      chunkWith(-14, 12, [area(river, rectangle(-3500, 3000, -3250, 3090))]),
      chunkWith(-22, 12, [area(river, base, [rectangle(-5400, 3030, -5370, 3060)])]),
      chunkWith(-22, 12, [area(river, [...base.slice(0, 3), { x: -5360, z: 3050 }, base[3]!])]),
      chunkWith(-22, 12, [area("way/9", base)]),
      chunkWith(-22, 12, [area(river, rectangle(-5500, 3000, -5250, 3089))]),
    ])
      expect(tagusHorizon(chunk)).toBe(chunk);
  });
});
