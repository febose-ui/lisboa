import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import {
  chunkBounds,
  type BoundsXZ,
  type GeoArea,
  type HeightGrid,
  type WorldChunk,
} from "../../contracts";
import { footprintCentroid } from "./footprint";
import {
  buildBuildingsGroup,
  buildChunkBuildingGeometry,
  buildChunkBuildings,
  disposeBuildingsGroup,
  repairClippedBuildings,
} from "./builder";
import { createBuildingMassingMaterial } from "./material";
import { createFixtureTerrainSampler, loadBuildingsFixture } from "./fixtures";

function flatGrid(bounds: BoundsXZ, columns = 5, rows = 5, height = 0): HeightGrid {
  return {
    bounds,
    columns,
    rows,
    samples: new Array(columns * rows).fill(height) as number[],
  };
}

function makeChunk(
  id: WorldChunk["id"],
  buildings: readonly GeoArea[],
  heightmap = flatGrid(chunkBounds(0, 0)),
): WorldChunk {
  return {
    id,
    bounds: heightmap.bounds,
    lod: 0,
    terrain: { mesh: null, heightmap },
    roads: [],
    buildings,
    props: [],
    landuse: [],
    water: [],
    navData: { nodes: [], links: [] },
  };
}

function rect(
  id: string,
  tags: Record<string, string>,
  minX: number,
  minZ: number,
  maxX: number,
  maxZ: number,
): GeoArea {
  return {
    id,
    tags,
    footprint: {
      outer: [
        { x: minX, z: minZ },
        { x: maxX, z: minZ },
        { x: maxX, z: maxZ },
        { x: minX, z: maxZ },
      ],
      holes: [],
    },
  };
}

const lShape: GeoArea = {
  id: "l-shape",
  tags: { building: "yes", "building:levels": "4" },
  footprint: {
    outer: [
      { x: 10, z: 10 },
      { x: 90, z: 10 },
      { x: 90, z: 50 },
      { x: 50, z: 50 },
      { x: 50, z: 90 },
      { x: 10, z: 90 },
    ],
    holes: [],
  },
};

const courtyard: GeoArea = {
  id: "courtyard",
  tags: { building: "yes", "building:levels": "5" },
  footprint: {
    outer: [
      { x: 10, z: 10 },
      { x: 90, z: 10 },
      { x: 90, z: 90 },
      { x: 10, z: 90 },
    ],
    holes: [
      [
        { x: 30, z: 30 },
        { x: 70, z: 30 },
        { x: 70, z: 70 },
        { x: 30, z: 70 },
      ],
    ],
  },
};

interface Triangle {
  readonly a: THREE.Vector3;
  readonly b: THREE.Vector3;
  readonly c: THREE.Vector3;
  readonly normal: THREE.Vector3;
}

function trianglesOf(geometry: THREE.BufferGeometry): Triangle[] {
  const positions = geometry.getAttribute("position") as THREE.BufferAttribute;
  const normals = geometry.getAttribute("normal") as THREE.BufferAttribute;
  const index = geometry.index;
  if (!index) return [];
  const result: Triangle[] = [];
  for (let i = 0; i < index.count; i += 3) {
    const ia = index.getX(i);
    const ib = index.getX(i + 1);
    const ic = index.getX(i + 2);
    result.push({
      a: new THREE.Vector3(positions.getX(ia), positions.getY(ia), positions.getZ(ia)),
      b: new THREE.Vector3(positions.getX(ib), positions.getY(ib), positions.getZ(ib)),
      c: new THREE.Vector3(positions.getX(ic), positions.getY(ic), positions.getZ(ic)),
      normal: new THREE.Vector3(normals.getX(ia), normals.getY(ia), normals.getZ(ia)),
    });
  }
  return result;
}

function areaOf(triangles: readonly Triangle[]): number {
  return triangles.reduce((sum, { a, b, c }) => {
    const ab = new THREE.Vector3().subVectors(b, a);
    const ac = new THREE.Vector3().subVectors(c, a);
    return sum + ab.cross(ac).length() / 2;
  }, 0);
}

describe("chunk building geometry", () => {
  it("extrudes a concave footprint with counted walls and roof triangles", () => {
    const chunk = makeChunk("0,0", [lShape]);
    const { geometry, stats, warnings } = buildChunkBuildingGeometry(chunk);

    expect(warnings).toEqual([]);
    expect(stats.buildings).toBe(1);
    expect(stats.accepted).toBe(1);
    expect(stats.rejected).toBe(0);
    expect(stats.wallQuads).toBe(6);
    expect(stats.roofTriangles).toBe(4);
    expect(stats.triangles).toBe(16);
    expect(stats.vertices).toBe(36);
    expect(stats.drawCalls).toBe(1);
    expect(stats.minY).toBeCloseTo(-0.25, 6);
    expect(stats.maxY).toBeCloseTo(13.8, 6);

    const triangles = trianglesOf(geometry);
    expect(triangles).toHaveLength(16);
    const walls = triangles.filter((triangle) => Math.abs(triangle.normal.y) < 1e-6);
    const roofs = triangles.filter((triangle) => triangle.normal.y > 0.99);
    expect(walls).toHaveLength(12);
    expect(roofs).toHaveLength(4);
    expect(areaOf(roofs)).toBeCloseTo(4800, 4);

    const centroid = footprintCentroid(lShape.footprint);
    for (const wall of walls) {
      const centre = new THREE.Vector3().add(wall.a).add(wall.b).add(wall.c).divideScalar(3);
      expect(
        wall.normal.x * (centre.x - centroid.x) + wall.normal.z * (centre.z - centroid.z),
      ).toBeGreaterThan(0);
      const winding = new THREE.Vector3()
        .subVectors(wall.b, wall.a)
        .cross(new THREE.Vector3().subVectors(wall.c, wall.a));
      expect(winding.dot(wall.normal)).toBeGreaterThan(0);
    }
    geometry.dispose();
  });

  it("keeps courtyard openings and walls at LOD 0, then simplifies", () => {
    const chunk = makeChunk("0,0", [courtyard]);
    const lod0 = buildChunkBuildingGeometry(chunk, { lod: 0 });
    const lod1 = buildChunkBuildingGeometry(chunk, { lod: 1 });
    const lod2 = buildChunkBuildingGeometry(chunk, { lod: 2 });

    expect(lod0.stats.wallQuads).toBe(8);
    expect(lod0.stats.roofTriangles).toBe(8);
    expect(lod1.stats.wallQuads).toBe(4);
    expect(lod1.stats.roofTriangles).toBe(8);
    expect(lod2.stats.wallQuads).toBe(4);
    expect(lod2.stats.roofTriangles).toBe(2);

    const roofArea = (geometry: THREE.BufferGeometry) =>
      areaOf(trianglesOf(geometry).filter((triangle) => triangle.normal.y > 0.99));
    expect(roofArea(lod0.geometry)).toBeCloseTo(6400 - 1600, 3);
    expect(roofArea(lod1.geometry)).toBeCloseTo(6400 - 1600, 3);
    expect(roofArea(lod2.geometry)).toBeCloseTo(6400, 3);

    expect(lod0.stats.triangles).toBeGreaterThan(lod1.stats.triangles);
    expect(lod1.stats.triangles).toBeGreaterThan(lod2.stats.triangles);
    expect(lod0.stats.drawCalls).toBe(1);
    expect(lod2.stats.drawCalls).toBe(1);
    for (const result of [lod0, lod1, lod2]) result.geometry.dispose();
  });

  it("rejects malformed footprints with explicit reasons", () => {
    const bad: GeoArea[] = [
      rect("short", { building: "yes" }, 0, 0, 0, 10),
      {
        id: "collinear",
        tags: { building: "yes" },
        footprint: {
          outer: [
            { x: 0, z: 0 },
            { x: 5, z: 0 },
            { x: 10, z: 0 },
          ],
          holes: [],
        },
      },
      {
        id: "bowtie",
        tags: { building: "yes" },
        footprint: {
          outer: [
            { x: 0, z: 0 },
            { x: 10, z: 10 },
            { x: 0, z: 10 },
            { x: 10, z: 0 },
          ],
          holes: [],
        },
      },
      {
        id: "nan",
        tags: { building: "yes" },
        footprint: {
          outer: [
            { x: Number.POSITIVE_INFINITY, z: 0 },
            { x: 10, z: 0 },
            { x: 10, z: 10 },
          ],
          holes: [],
        },
      },
      {
        id: "hole-outside",
        tags: { building: "yes" },
        footprint: {
          outer: [
            { x: 0, z: 0 },
            { x: 10, z: 0 },
            { x: 10, z: 10 },
            { x: 0, z: 10 },
          ],
          holes: [
            [
              { x: 20, z: 20 },
              { x: 28, z: 20 },
              { x: 28, z: 28 },
              { x: 20, z: 28 },
            ],
          ],
        },
      },
    ];

    const { stats, warnings, geometry } = buildChunkBuildingGeometry(makeChunk("0,0", bad));
    expect(stats.buildings).toBe(5);
    expect(stats.accepted).toBe(0);
    expect(stats.rejected).toBe(5);
    expect(stats.triangles).toBe(0);
    expect(stats.drawCalls).toBe(0);
    expect(warnings.join("\n")).toContain("bowtie: self-intersecting");
    expect(warnings.join("\n")).toContain("hole-outside: hole-outside");
    expect(geometry.getAttribute("position").count).toBe(0);
    geometry.dispose();
  });

  it("is deterministic across rebuilds", () => {
    const chunk = makeChunk("0,0", [lShape, courtyard]);
    const first = buildChunkBuildingGeometry(chunk);
    const second = buildChunkBuildingGeometry(chunk);
    const firstPositions = first.geometry.getAttribute("position").array;
    const secondPositions = second.geometry.getAttribute("position").array;
    expect(Array.from(firstPositions)).toEqual(Array.from(secondPositions));
    expect(first.stats.triangles).toBe(second.stats.triangles);
    first.geometry.dispose();
    second.geometry.dispose();
  });

  it("uses an injected sampler for foundations", () => {
    const chunk = makeChunk("0,0", [lShape], flatGrid(chunkBounds(0, 0), 5, 5, 12));
    const sampler = createFixtureTerrainSampler([chunk.terrain.heightmap]);
    const withGround = buildChunkBuildingGeometry(chunk, { sampler, foundationDepth: 0.5 });
    const noGround = buildChunkBuildingGeometry(chunk, { foundationDepth: 0.5 });
    expect(withGround.stats.minY).toBeCloseTo(11.5, 6);
    expect(withGround.stats.maxY).toBeCloseTo(12 + 13.8, 6);
    expect(noGround.stats.minY).toBeCloseTo(-0.5, 6);
    withGround.geometry.dispose();
    noGround.geometry.dispose();
  });
});

describe("clipped courtyards (R7 C5)", () => {
  it("keeps a tile-clipped courtyard block, dropping the courtyard the cut left outside", () => {
    // A block cut at x = 0 whose courtyard straddles the cut: before, the whole
    // piece was rejected as hole-outside and never drawn (the arch block beside
    // the Arco da Rua Augusta among 138 such pieces in Lisbon).
    const square = (x0: number, z0: number, x1: number, z1: number) => [
      { x: x0, z: z0 },
      { x: x1, z: z0 },
      { x: x1, z: z1 },
      { x: x0, z: z1 },
    ];
    const area: GeoArea = {
      id: "relation/1",
      tags: { building: "yes", height: "17" },
      footprint: {
        outer: square(0, -60, 40, -20),
        holes: [square(-5, -45, 10, -35), square(20, -50, 30, -30), square(-30, -50, -20, -40)],
      },
    };
    const bounds = { minX: 0, maxX: 250, minZ: -250, maxZ: 0 };
    const [repaired] = repairClippedBuildings([area], bounds);
    expect(repaired!.footprint.holes).toHaveLength(1);
    const built = buildChunkBuildingGeometry({
      id: "0,-1",
      lod: 0,
      bounds,
      buildings: [area],
    } as unknown as WorldChunk);
    expect(built.warnings).toEqual([]);
    expect(built.stats.buildings).toBe(1);
  });
});

describe("shared seams", () => {
  it("omits coincident seam walls and keeps roof heights equal", () => {
    const fixture = loadBuildingsFixture("seam-block");
    const built = fixture.chunks.map((chunk) =>
      buildChunkBuildingGeometry(chunk, { sampler: fixture.sampler }),
    );
    for (const result of built) {
      if (result.stats.buildings > 0) expect(result.stats.seamEdgesSkipped).toBeGreaterThan(0);
    }

    const west = built[0] as ReturnType<typeof buildChunkBuildingGeometry>;
    const east = built[1] as ReturnType<typeof buildChunkBuildingGeometry>;
    const seamFacingWalls = (geometry: THREE.BufferGeometry): number =>
      trianglesOf(geometry).filter((triangle) => {
        if (Math.abs(triangle.normal.y) > 1e-6) return false;
        return [triangle.a, triangle.b, triangle.c].every(
          (point) => Math.abs(point.x - 250) <= 1e-6,
        );
      }).length;
    expect(seamFacingWalls(west.geometry)).toBe(0);
    expect(seamFacingWalls(east.geometry)).toBe(0);

    const seamRoofHeights = (geometry: THREE.BufferGeometry): number[] => {
      const positions = geometry.getAttribute("position") as THREE.BufferAttribute;
      const normals = geometry.getAttribute("normal") as THREE.BufferAttribute;
      const heights: number[] = [];
      for (let i = 0; i < positions.count; i++) {
        if (Math.abs(positions.getX(i) - 250) > 1e-6) continue;
        if (normals.getY(i) < 0.99) continue;
        heights.push(Math.round(positions.getY(i) * 1e6) / 1e6);
      }
      return heights.sort((a, b) => a - b);
    };
    expect(seamRoofHeights(west.geometry)).toEqual(seamRoofHeights(east.geometry));
    expect(seamRoofHeights(west.geometry)[0] as number).toBeCloseTo(12 + 15.5, 6);

    const solid = buildChunkBuildingGeometry(fixture.chunks[0] as WorldChunk, {
      sampler: fixture.sampler,
      skipSeamWalls: false,
    });
    expect(solid.stats.seamEdgesSkipped).toBe(0);
    expect(solid.stats.wallQuads).toBeGreaterThan(west.stats.wallQuads);

    for (const result of [...built, solid]) result.geometry.dispose();
  });
});

describe("groups and disposal", () => {
  it("builds one mesh per chunk, totals counters and disposes geometry", () => {
    const material = createBuildingMassingMaterial();
    const chunks = [makeChunk("0,0", [lShape]), makeChunk("1,0", [courtyard])];
    const result = buildBuildingsGroup(chunks, material);
    expect(result.group.name).toBe("buildings");
    expect(result.built).toHaveLength(2);
    expect(result.totals.buildings).toBe(2);
    expect(result.totals.accepted).toBe(2);
    expect(result.totals.drawCalls).toBe(2);
    expect(result.totals.triangles).toBe(
      (result.built[0]?.stats.triangles ?? 0) + (result.built[1]?.stats.triangles ?? 0),
    );
    expect(result.totals.buildMs).toBeGreaterThanOrEqual(0);

    const dispose = vi.spyOn(THREE.BufferGeometry.prototype, "dispose");
    disposeBuildingsGroup(result.group);
    expect(dispose).toHaveBeenCalledTimes(2);
    expect(result.group.children).toHaveLength(0);
    dispose.mockRestore();
    material.dispose();
  });

  it("marks empty chunks invisible and skips their draw call", () => {
    const material = createBuildingMassingMaterial();
    const built = buildChunkBuildings(makeChunk("0,0", []), material);
    expect(built.stats.drawCalls).toBe(0);
    expect(built.mesh.visible).toBe(false);
    expect(built.mesh.name).toBe("buildings:0,0:lod0");
    built.geometry.dispose();
    material.dispose();
  });
});
