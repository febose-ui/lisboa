import { readFileSync } from "node:fs";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import {
  chunkBounds,
  type BoundsXZ,
  type GeoArea,
  type HeightGrid,
  type PolygonFootprint,
  type Vec2,
  type WorldChunk,
} from "../../contracts";
import {
  buildBuildingsGroup,
  buildChunkBuildingGeometry,
  createBuildingMassingMaterial,
  disposeBuildingsGroup,
  loadBuildingsFixture,
  planHippedRoof,
  planPitchedRoof,
  resolveBuildingHeight,
  roofPlanArea,
  validateFootprint,
  type PitchedRoofPlan,
  type ResolvedBuildingHeight,
  type RoofFace,
} from "./index";

function flatGrid(bounds: BoundsXZ, columns = 5, rows = 5, height = 0): HeightGrid {
  return {
    bounds,
    columns,
    rows,
    samples: new Array(columns * rows).fill(height) as number[],
  };
}

function makeChunk(
  buildings: readonly GeoArea[],
  bounds: BoundsXZ = chunkBounds(0, 0),
): WorldChunk {
  return {
    id: "0,0",
    bounds,
    lod: 0,
    terrain: { mesh: null, heightmap: flatGrid(bounds) },
    roads: [],
    buildings,
    props: [],
    landuse: [],
    water: [],
    navData: { nodes: [], links: [] },
  };
}

function rectArea(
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

function ringArea(ring: readonly Vec2[]): number {
  let area = 0;
  for (let index = 0; index < ring.length; index++) {
    const current = ring[index] as Vec2;
    const next = ring[(index + 1) % ring.length] as Vec2;
    area += current.x * next.z - next.x * current.z;
  }
  return Math.abs(area) / 2;
}

function planFor(area: GeoArea): { plan: PitchedRoofPlan; resolved: ResolvedBuildingHeight } {
  const validation = validateFootprint(area.footprint);
  if (!validation.ok) throw new Error(`invalid test footprint: ${validation.reason}`);
  const resolved = resolveBuildingHeight({ footprint: area.footprint, tags: area.tags });
  const plan = planPitchedRoof(area.footprint, validation.footprint, area.tags, resolved);
  if (!plan) throw new Error("expected a pitched roof plan");
  return { plan, resolved };
}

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

function faceCentre(face: RoofFace): Vec2 {
  return {
    x: (face.a.x + face.b.x + face.c.x) / 3,
    z: (face.a.z + face.b.z + face.c.z) / 3,
  };
}

function faceNormal(face: RoofFace): THREE.Vector3 {
  return new THREE.Vector3()
    .subVectors(
      new THREE.Vector3(face.b.x, face.b.y, face.b.z),
      new THREE.Vector3(face.a.x, face.a.y, face.a.z),
    )
    .cross(
      new THREE.Vector3().subVectors(
        new THREE.Vector3(face.c.x, face.c.y, face.c.z),
        new THREE.Vector3(face.a.x, face.a.y, face.a.z),
      ),
    )
    .normalize();
}

describe("pitched roof planner", () => {
  it("keeps a tagged total height and splits walls below a gabled roof", () => {
    const area = rectArea(
      "gabled",
      { building: "yes", height: "20", "roof:shape": "gabled", "roof:height": "3" },
      100,
      100,
      140,
      110,
    );
    const { plan, resolved } = planFor(area);

    expect(plan.shape).toBe("gabled");
    expect(plan.shapeSource).toBe("tag");
    expect(plan.roofHeight).toBeCloseTo(3, 6);
    expect(plan.ridgeY).toBeCloseTo(resolved.topY, 6);
    expect(plan.eaveY).toBeCloseTo(resolved.topY - 3, 6);

    const roof = plan.faces.filter((face) => face.kind === "roof");
    const gables = plan.faces.filter((face) => face.kind === "gable");
    expect(roof).toHaveLength(4);
    expect(gables).toHaveLength(2);
    for (const face of roof) expect(faceNormal(face).y).toBeGreaterThan(0.2);
    for (const face of gables) expect(Math.abs(faceNormal(face).y)).toBeLessThan(1e-9);

    const ridge = plan.ridge;
    expect(ridge).not.toBeNull();
    expect(ridge?.start.z).toBeCloseTo(105, 6);
    expect(ridge?.end.z).toBeCloseTo(105, 6);
    expect(Math.min(ridge?.start.x ?? 0, ridge?.end.x ?? 0)).toBeCloseTo(100, 6);
    expect(Math.max(ridge?.start.x ?? 0, ridge?.end.x ?? 0)).toBeCloseTo(140, 6);
    for (const face of plan.faces) expect(face.a.y).toBeLessThanOrEqual(resolved.topY + 1e-9);
  });

  it("builds a hipped roof with no vertical gable and a shortened ridge", () => {
    const area = rectArea(
      "hipped",
      { building: "yes", "building:levels": "4", "roof:shape": "hipped" },
      100,
      100,
      140,
      120,
    );
    const { plan } = planFor(area);
    expect(plan.shape).toBe("hipped");
    expect(plan.faces.every((face) => face.kind === "roof")).toBe(true);
    expect(plan.faces).toHaveLength(6);
    expect(roofPlanArea(plan)).toBeCloseTo(40 * 20, 3);

    const ridge = plan.ridge;
    expect(ridge).not.toBeNull();
    const ridgeLength = Math.hypot(
      (ridge?.end.x ?? 0) - (ridge?.start.x ?? 0),
      (ridge?.end.z ?? 0) - (ridge?.start.z ?? 0),
    );
    expect(ridgeLength).toBeCloseTo(40 - 20, 6);
  });

  it("covers a convex footprint with a pyramidal roof", () => {
    const pentagon: GeoArea = {
      id: "pyramid",
      tags: { building: "yes", height: "16", "roof:shape": "pyramidal" },
      footprint: {
        outer: [
          { x: 100, z: 100 },
          { x: 130, z: 100 },
          { x: 140, z: 118 },
          { x: 112, z: 132 },
          { x: 96, z: 116 },
        ],
        holes: [],
      },
    };
    const { plan } = planFor(pentagon);
    expect(plan.shape).toBe("pyramidal");
    expect(plan.faces).toHaveLength(5);
    expect(plan.faces.every((face) => face.kind === "roof")).toBe(true);
    const outer = pentagon.footprint.outer;
    expect(roofPlanArea(plan)).toBeCloseTo(ringArea(outer), 3);
    expect(plan.ridge?.start).toEqual(plan.ridge?.end);
  });

  it("honours roof:direction for a skillion and closes the high side", () => {
    const area = rectArea(
      "skillion",
      { building: "yes", height: "20", "roof:shape": "skillion", "roof:direction": "E" },
      100,
      100,
      120,
      112,
    );
    const { plan } = planFor(area);
    expect(plan.shape).toBe("skillion");
    expect(plan.faces.filter((face) => face.kind === "roof")).toHaveLength(2);
    expect(plan.faces.filter((face) => face.kind === "gable")).toHaveLength(4);

    const roofNormals = plan.faces
      .filter((face) => face.kind === "roof")
      .map((face) => faceNormal(face));
    for (const normal of roofNormals) {
      expect(normal.y).toBeGreaterThan(0.2);
      // A roof shedding east is high on the west edge, so its normal leans east.
      expect(normal.x).toBeGreaterThan(0);
    }
    // Every vertical fill must face outward from the building centre.
    const centreOfFootprint = { x: 110, z: 106 };
    for (const face of plan.faces.filter((face) => face.kind === "gable")) {
      const centre = faceCentre(face);
      const normal = faceNormal(face);
      expect(
        normal.x * (centre.x - centreOfFootprint.x) + normal.z * (centre.z - centreOfFootprint.z),
      ).toBeGreaterThan(0);
      // The strip under the high west edge faces west, not into the roof.
      if (Math.abs(normal.z) < 0.5) expect(normal.x).toBeLessThan(0);
    }
    // Eaves sit on the east side of the rectangle.
    const eavePoints = plan.faces
      .filter((face) => face.kind === "roof")
      .flatMap((face) => [face.a, face.b, face.c])
      .filter((point) => Math.abs(point.y - plan.eaveY) < 1e-9);
    expect(eavePoints.length).toBeGreaterThan(0);
    for (const point of eavePoints) expect(point.x).toBeCloseTo(120, 6);
  });

  it("uses roof:orientation=across to rotate a gable ridge", () => {
    const area = rectArea(
      "across",
      {
        building: "yes",
        height: "18",
        "roof:shape": "gabled",
        "roof:orientation": "across",
      },
      100,
      100,
      140,
      112,
    );
    const { plan } = planFor(area);
    const ridge = plan.ridge;
    expect(ridge).not.toBeNull();
    expect(ridge?.start.x).toBeCloseTo(ridge?.end.x ?? 0, 6);
    expect(Math.abs((ridge?.end.z ?? 0) - (ridge?.start.z ?? 0))).toBeCloseTo(12, 6);
  });

  it("applies a compass roof:direction to an otherwise north-south rectangle", () => {
    const area = rectArea(
      "north-south",
      {
        building: "yes",
        height: "18",
        "roof:shape": "gabled",
        "roof:direction": "0",
      },
      100,
      100,
      112,
      140,
    );
    const { plan } = planFor(area);
    const ridge = plan.ridge;
    expect(ridge).not.toBeNull();
    expect(ridge?.start.z).toBeCloseTo(ridge?.end.z ?? 0, 6);
    expect(Math.abs((ridge?.end.x ?? 0) - (ridge?.start.x ?? 0))).toBeCloseTo(12, 6);
  });

  it("defaults to gabled on long rectangles and hipped on square ones", () => {
    const long = planFor(rectArea("long", { building: "yes", height: "15" }, 100, 100, 140, 110));
    expect(long.plan.shape).toBe("gabled");
    expect(long.plan.shapeSource).toBe("default");
    const square = planFor(
      rectArea("square", { building: "yes", height: "15" }, 100, 100, 120, 120),
    );
    expect(square.plan.shape).toBe("hipped");
  });

  it("uses the nearest footprint axis for approximate tagged bearings", () => {
    const area = rectArea(
      "approximate-bearing",
      { building: "yes", height: "18", "roof:shape": "gabled", "roof:direction": "ESE" },
      100,
      100,
      140,
      112,
    );
    const { plan } = planFor(area);
    expect(roofPlanArea(plan)).toBeCloseTo(40 * 12, 6);
    expect(plan.ridge?.start.x).toBeCloseTo(120, 6);
    expect(plan.ridge?.end.x).toBeCloseTo(120, 6);
    for (const { a, b, c } of plan.faces) {
      for (const point of [a, b, c]) {
        expect(point.x).toBeGreaterThanOrEqual(100);
        expect(point.x).toBeLessThanOrEqual(140);
        expect(point.z).toBeGreaterThanOrEqual(100);
        expect(point.z).toBeLessThanOrEqual(112);
      }
    }
  });

  it("keeps the tagged total height when roof levels specify the roof rise", () => {
    const area = rectArea(
      "roof-storeys",
      { building: "yes", height: "20", "roof:shape": "gabled", "roof:levels": "1" },
      100,
      100,
      140,
      112,
    );
    const { plan, resolved } = planFor(area);
    expect(plan.roofHeight).toBeCloseTo(resolved.district.roofLevelHeight, 6);
    expect(plan.ridgeY).toBeCloseTo(resolved.topY, 6);
  });

  it("falls back to flat for unsupported tags, courtyards and non-rectangles", () => {
    const unsupported = (shape: string): GeoArea =>
      rectArea(
        `unsupported:${shape}`,
        { building: "yes", "roof:shape": shape },
        100,
        100,
        140,
        110,
      );
    for (const shape of ["mansard", "gambrel", "dome", "saltbox", "flat"]) {
      const validation = validateFootprint(unsupported(shape).footprint);
      expect(validation.ok).toBe(true);
      if (!validation.ok) continue;
      const resolved = resolveBuildingHeight({
        footprint: unsupported(shape).footprint,
        tags: unsupported(shape).tags,
      });
      expect(
        planPitchedRoof(
          unsupported(shape).footprint,
          validation.footprint,
          unsupported(shape).tags,
          resolved,
        ),
      ).toBeUndefined();
    }

    const courtyard = rectArea(
      "courtyard",
      { building: "yes", "roof:shape": "hipped" },
      100,
      100,
      160,
      160,
    );
    const withHole: GeoArea = {
      ...courtyard,
      footprint: {
        outer: courtyard.footprint.outer,
        holes: [
          [
            { x: 120, z: 120 },
            { x: 140, z: 120 },
            { x: 140, z: 140 },
            { x: 120, z: 140 },
          ],
        ],
      },
    };
    const holeValidation = validateFootprint(withHole.footprint);
    expect(holeValidation.ok).toBe(true);
    if (holeValidation.ok) {
      const resolved = resolveBuildingHeight({
        footprint: withHole.footprint,
        tags: withHole.tags,
      });
      expect(
        planPitchedRoof(withHole.footprint, holeValidation.footprint, withHole.tags, resolved),
      ).toBeUndefined();
    }

    for (const shape of ["gabled", "pyramidal"]) {
      const lShape: GeoArea = {
        id: `l:${shape}`,
        tags: { building: "yes", "roof:shape": shape },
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
      const validation = validateFootprint(lShape.footprint);
      expect(validation.ok).toBe(true);
      if (!validation.ok) continue;
      const resolved = resolveBuildingHeight({ footprint: lShape.footprint, tags: lShape.tags });
      expect(
        planPitchedRoof(lShape.footprint, validation.footprint, lShape.tags, resolved),
      ).toBeUndefined();
    }
  });

  it("keeps unsupported and curved shapes flat on irregular plans", () => {
    const lShape = rectArea(
      "irregular-shape",
      { building: "yes", height: "15", "roof:shape": "gabled" },
      10,
      10,
      40,
      30,
    );
    const footprint: PolygonFootprint = {
      outer: [
        { x: 10, z: 10 },
        { x: 60, z: 10 },
        { x: 60, z: 35 },
        { x: 35, z: 35 },
        { x: 35, z: 60 },
        { x: 10, z: 60 },
      ],
      holes: [],
    };
    const validation = validateFootprint(footprint);
    expect(validation.ok).toBe(true);
    if (!validation.ok) return;
    const resolved = resolveBuildingHeight({ footprint, tags: lShape.tags });
    expect(
      planHippedRoof(validation.footprint, { ...lShape.tags, "roof:shape": "gabled" }, resolved),
    ).toBeDefined();
    expect(
      planHippedRoof(validation.footprint, { ...lShape.tags, "roof:shape": "mansard" }, resolved),
    ).toBeDefined();
    for (const shape of ["saltbox", "dome", "onion", "cone", "round", "crosspitched", "sawtooth"]) {
      expect(
        planHippedRoof(validation.footprint, { ...lShape.tags, "roof:shape": shape }, resolved),
      ).toBeUndefined();
    }
  });

  it("clamps an oversized explicit roof height and keeps some wall", () => {
    const area = rectArea(
      "short",
      { building: "yes", height: "8", "roof:shape": "gabled", "roof:height": "20" },
      100,
      100,
      140,
      110,
    );
    const { plan, resolved } = planFor(area);
    expect(plan.roofHeight).toBeGreaterThan(0);
    expect(plan.ridgeY).toBeCloseTo(resolved.topY, 6);
    expect(plan.eaveY).toBeGreaterThan(resolved.baseY + 0.2);
    expect(plan.roofHeight).toBeLessThanOrEqual(20);
  });

  it("uses roof:angle for the default rise", () => {
    const area = rectArea(
      "angle",
      { building: "yes", height: "20", "roof:shape": "gabled", "roof:angle": "45" },
      100,
      100,
      140,
      110,
    );
    const { plan } = planFor(area);
    // Slope run is half the 10 m depth, so a 45° roof rises about 5 m.
    expect(plan.roofHeight).toBeCloseTo(5, 6);
  });
});

describe("pitched roofs in chunk massing", () => {
  it("ships a roof-study fixture with simple, irregular and flat roofs", () => {
    const fixture = loadBuildingsFixture("roof-study");
    const material = createBuildingMassingMaterial();
    const result = buildBuildingsGroup(fixture.chunks, material, {
      sampler: fixture.sampler,
      pitchedRoofs: true,
    });
    expect(result.totals.accepted).toBe(11);
    expect(result.totals.rejected).toBe(0);
    expect(result.totals.pitchedRoofs).toBe(10); // three of them irregular plans
    expect(result.totals.roofGableTriangles).toBe(10); // three gables plus the skillion fills
    expect(result.totals.drawCalls).toBe(1);
    disposeBuildingsGroup(result.group);
    material.dispose();
  });

  it("preserves the default flat geometry when the flag is off", () => {
    const area = rectArea(
      "gabled",
      { building: "yes", height: "20", "roof:shape": "gabled", "roof:height": "3" },
      100,
      100,
      140,
      110,
    );
    const chunk = makeChunk([area]);
    const flat = buildChunkBuildingGeometry(chunk);
    const alsoFlat = buildChunkBuildingGeometry(chunk, { pitchedRoofs: false });
    expect(flat.stats.pitchedRoofs).toBe(0);
    expect(flat.stats.roofGableTriangles).toBe(0);
    expect(Array.from(flat.geometry.getAttribute("position").array)).toEqual(
      Array.from(alsoFlat.geometry.getAttribute("position").array),
    );
    flat.geometry.dispose();
    alsoFlat.geometry.dispose();
  });

  it("lowers the wall top, adds roof faces and keeps the tagged total height", () => {
    const area = rectArea(
      "gabled",
      { building: "yes", height: "20", "roof:shape": "gabled", "roof:height": "3" },
      100,
      100,
      140,
      110,
    );
    const chunk = makeChunk([area]);
    const resolved = resolveBuildingHeight({ footprint: area.footprint, tags: area.tags });
    const { geometry, stats } = buildChunkBuildingGeometry(chunk, { pitchedRoofs: true });

    expect(stats.pitchedRoofs).toBe(1);
    expect(stats.roofTriangles).toBe(4);
    expect(stats.roofGableTriangles).toBe(2);
    expect(Array.from(geometry.getAttribute("buildingGable").array).filter(Boolean)).toHaveLength(
      6,
    );
    expect(stats.maxY).toBeCloseTo(resolved.topY, 6);
    expect(stats.minY).toBeCloseTo(resolved.baseY, 6);
    expect(stats.drawCalls).toBe(1);

    const triangles = trianglesOf(geometry);
    const vertical = triangles.filter((triangle) => Math.abs(triangle.normal.y) < 1e-9);
    const roof = triangles.filter((triangle) => triangle.normal.y > 0.2);
    expect(vertical).toHaveLength(10); // 8 wall triangles plus 2 gable fills
    expect(roof).toHaveLength(4);
    const wallTriangles = vertical.filter((triangle) =>
      [triangle.a, triangle.b, triangle.c].some(
        (point) => Math.abs(point.y - resolved.baseY) < 1e-6,
      ),
    );
    expect(wallTriangles).toHaveLength(8);
    for (const wall of wallTriangles) {
      const top = Math.max(wall.a.y, wall.b.y, wall.c.y);
      expect(top).toBeCloseTo(resolved.topY - 3, 6);
    }
    for (const triangle of roof) {
      expect(Math.max(triangle.a.y, triangle.b.y, triangle.c.y)).toBeCloseTo(resolved.topY, 6);
    }
    for (let index = 0; index < geometry.getAttribute("position").count; index++) {
      expect(
        Number.isFinite((geometry.getAttribute("position") as THREE.BufferAttribute).getX(index)),
      ).toBe(true);
    }
    geometry.dispose();
  });

  it("hips courtyard and concave plans, and keeps a cut building flat without its outline", () => {
    const seam = rectArea(
      "seam",
      { building: "yes", height: "18", "roof:shape": "gabled" },
      200,
      80,
      250,
      160,
    );
    const courtyard: GeoArea = {
      id: "courtyard",
      tags: { building: "yes", height: "18", "roof:shape": "hipped" },
      footprint: {
        outer: [
          { x: 30, z: 30 },
          { x: 90, z: 30 },
          { x: 90, z: 90 },
          { x: 30, z: 90 },
        ],
        holes: [
          [
            { x: 50, z: 50 },
            { x: 70, z: 50 },
            { x: 70, z: 70 },
            { x: 50, z: 70 },
          ],
        ],
      },
    };
    const lShape: GeoArea = {
      id: "l-shape",
      tags: { building: "yes", height: "18", "roof:shape": "gabled" },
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
    const chunk = makeChunk([seam, courtyard, lShape]);
    const { stats, geometry } = buildChunkBuildingGeometry(chunk, { pitchedRoofs: true });
    expect(stats.accepted).toBe(3);
    expect(stats.pitchedRoofs).toBe(2);
    expect(stats.roofGableTriangles).toBe(0);
    expect(stats.seamEdgesSkipped).toBeGreaterThan(0);
    // The part on the tile edge is the only level roof left.
    for (const triangle of trianglesOf(geometry)) {
      if (triangle.normal.y > 0.99) expect(triangle.a.x).toBeGreaterThanOrEqual(200);
    }
    geometry.dispose();
  });

  it("drops pitched roofs at LOD 2 and stays deterministic", () => {
    const area = rectArea(
      "gabled",
      { building: "yes", "building:levels": "4", "roof:shape": "gabled" },
      100,
      100,
      140,
      110,
    );
    const chunk = makeChunk([area]);
    const lod0 = buildChunkBuildingGeometry(chunk, { pitchedRoofs: true, lod: 0 });
    const lod1 = buildChunkBuildingGeometry(chunk, { pitchedRoofs: true, lod: 1 });
    const lod2 = buildChunkBuildingGeometry(chunk, { pitchedRoofs: true, lod: 2 });
    expect(lod0.stats.pitchedRoofs).toBe(1);
    expect(lod1.stats.pitchedRoofs).toBe(1);
    expect(lod2.stats.pitchedRoofs).toBe(0);

    const again = buildChunkBuildingGeometry(chunk, { pitchedRoofs: true, lod: 0 });
    expect(Array.from(lod0.geometry.getAttribute("position").array)).toEqual(
      Array.from(again.geometry.getAttribute("position").array),
    );
    for (const result of [lod0, lod1, lod2, again]) result.geometry.dispose();
  });

  it("builds the committed OSM preview footprints without NaNs", () => {
    const url = new URL("../../../tools/osm/fixtures/demo-world.json", import.meta.url);
    const parsed = JSON.parse(readFileSync(url, "utf8")) as {
      buildings: readonly {
        id: string;
        tags: Record<string, string>;
        outer: readonly Vec2[];
      }[];
    };
    const buildings: GeoArea[] = parsed.buildings.map((building) => ({
      id: building.id,
      tags: building.tags,
      footprint: { outer: building.outer, holes: [] },
    }));
    const chunk = makeChunk(buildings, { minX: -1500, minZ: 0, maxX: 100, maxZ: 1500 });
    const { geometry, stats } = buildChunkBuildingGeometry(chunk, { pitchedRoofs: true });

    expect(stats.accepted).toBe(4);
    expect(stats.rejected).toBe(0);
    expect(stats.pitchedRoofs).toBeGreaterThan(0);
    expect(stats.roofTriangles).toBeGreaterThan(0);
    const positions = geometry.getAttribute("position") as THREE.BufferAttribute;
    const normals = geometry.getAttribute("normal") as THREE.BufferAttribute;
    for (let index = 0; index < positions.count; index++) {
      expect(Number.isFinite(positions.getX(index))).toBe(true);
      expect(Number.isFinite(positions.getY(index))).toBe(true);
      expect(Number.isFinite(positions.getZ(index))).toBe(true);
      const normalLength = Math.hypot(
        normals.getX(index),
        normals.getY(index),
        normals.getZ(index),
      );
      expect(normalLength).toBeCloseTo(1, 5);
    }
    geometry.dispose();
  });

  it("matches the resolved top for every pitched building in a fixture chunk", () => {
    const areas = [
      rectArea("a", { building: "yes", height: "20", "roof:shape": "gabled" }, 10, 10, 50, 20),
      rectArea("b", { building: "yes", height: "17", "roof:shape": "hipped" }, 60, 10, 80, 40),
      rectArea(
        "c",
        { building: "yes", height: "14", "roof:shape": "skillion", "roof:direction": "N" },
        100,
        10,
        120,
        40,
      ),
    ];
    const chunk = makeChunk(areas);
    const { geometry, stats } = buildChunkBuildingGeometry(chunk, { pitchedRoofs: true });
    expect(stats.pitchedRoofs).toBe(3);
    const tops = areas.map(
      (area) => resolveBuildingHeight({ footprint: area.footprint, tags: area.tags }).topY,
    );
    expect(stats.maxY).toBeCloseTo(Math.max(...tops), 6);
    const positions = geometry.getAttribute("position") as THREE.BufferAttribute;
    let maxY = Number.NEGATIVE_INFINITY;
    for (let index = 0; index < positions.count; index++) {
      maxY = Math.max(maxY, positions.getY(index));
    }
    expect(maxY).toBeCloseTo(Math.max(...tops), 6);
    geometry.dispose();
  });

  it("rejects a pyramidal plan that would fan outside a non-convex ring", () => {
    const ring: Vec2[] = [
      { x: 10, z: 10 },
      { x: 90, z: 10 },
      { x: 90, z: 50 },
      { x: 50, z: 50 },
      { x: 50, z: 90 },
      { x: 10, z: 90 },
    ];
    const footprint: PolygonFootprint = { outer: ring, holes: [] };
    const tags = { building: "yes", height: "18", "roof:shape": "pyramidal" };
    const validation = validateFootprint(footprint);
    expect(validation.ok).toBe(true);
    if (!validation.ok) return;
    const resolved = resolveBuildingHeight({ footprint, tags });
    expect(planPitchedRoof(footprint, validation.footprint, tags, resolved)).toBeUndefined();
  });

  it("keeps a single face normal orientation per roof face", () => {
    const area = rectArea(
      "gabled",
      { building: "yes", height: "20", "roof:shape": "gabled" },
      100,
      100,
      140,
      110,
    );
    const { plan } = planFor(area);
    const centroid = { x: 120, z: 105 };
    for (const face of plan.faces) {
      const normal = faceNormal(face);
      if (face.kind === "gable") {
        const centre = faceCentre(face);
        expect(
          normal.x * (centre.x - centroid.x) + normal.z * (centre.z - centroid.z),
        ).toBeGreaterThan(0);
      } else {
        expect(normal.y).toBeGreaterThan(0);
      }
    }
  });
});
