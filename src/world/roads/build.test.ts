import type { BufferGeometry, Mesh } from "three";
import { describe, expect, it } from "vitest";
import { createRoadGraph } from "./graph";
import { buildRoadMeshes, createRoadMaterials } from "./build";
import { createLayerCrossingFixture, createRoadsFixture, roadsFixtureHeight } from "./fixtures";
import { createFixtureTerrainSampler, createTerrainHeights } from "./terrain";
import { roadProfile } from "./profile";

function positions(mesh: Mesh<BufferGeometry>): number[] {
  const attribute = mesh.geometry.getAttribute("position");
  return Array.from(attribute.array);
}

describe("road meshes", () => {
  it("keeps the mapped lane count and builds a serialized ramp collider only for a checked way", () => {
    const { chunk, terrain } = createLayerCrossingFixture();
    const source = chunk.roads.find(({ bridge }) => bridge)!;
    const ramp = {
      ...source,
      id: "ramp:way/100:0@1",
      lanes: 2,
      class: "motorway" as const,
      bridge: false,
    };
    expect(roadProfile(ramp).laneCount).toBe(2);
    const fixture = { ...chunk, roads: [ramp] };
    const checked = buildRoadMeshes(fixture, {
      terrain,
      gradeCheckedElevatedWays: new Set(["way/100"]),
    });
    const unchecked = buildRoadMeshes(fixture, { terrain });
    try {
      expect(unchecked.elevatedDriveSurface).toBeNull();
      const positions = checked.elevatedDriveSurface?.getAttribute("position");
      expect(positions?.count).toBeGreaterThan(0);
      expect(positions?.getY(0)).toBeCloseTo(source.points[0]!.y + 0.06, 4);
    } finally {
      checked.dispose();
      unchecked.dispose();
    }
  });
  it("encodes near-road markings on the road ribbon and keeps unmarked lane dividers clear", () => {
    const { chunk, terrain } = createLayerCrossingFixture();
    const edge = { ...chunk.roads[0]!, id: "way/8472:0", class: "primary" as const, lanes: 2 };
    const road = { ...chunk, roads: [edge] };
    const materials = createRoadMaterials(true);
    const near = buildRoadMeshes(road, {
      terrain,
      materials,
      noLaneMarkings: new Set(["way/8472"]),
    });
    const far = buildRoadMeshes(road, { terrain, materials, markings: false });
    try {
      const paint = near.surface.geometry.getAttribute("roadPaint");
      expect(paint.count).toBe(near.surface.geometry.getAttribute("position").count);
      expect(paint.getX(0)).toBeCloseTo(roadProfile(edge).width);
      expect(paint.getY(0)).toBe(0);
      expect(near.markings).toBeNull();
      expect(far.surface.geometry.getAttribute("roadPaint").getX(0)).toBe(0);
    } finally {
      near.dispose();
      far.dispose();
      materials.dispose();
    }
  });

  it("builds surface, markings, kerbs and the roundabout island", () => {
    const fixture = createRoadsFixture();
    const graph = createRoadGraph(fixture.graphData);
    const result = buildRoadMeshes(fixture.chunk, { terrain: fixture.terrain, graph });
    try {
      expect(result.metrics.renderedEdges).toBe(fixture.chunk.roads.length - 1);
      expect(result.metrics.skippedTunnels).toBe(1);
      expect(result.metrics.bridgeEdges).toBe(2);
      expect(result.metrics.roundaboutEdges).toBe(8);
      expect(result.metrics.drawCalls).toBe(4);
      expect(result.metrics.surfaceTriangles).toBeGreaterThan(200);
      expect(result.metrics.markingTriangles).toBeGreaterThan(100);
      expect(result.metrics.kerbTriangles).toBeGreaterThan(100);
      expect(result.metrics.islandTriangles).toBe(32);
      expect(result.metrics.triangles).toBe(
        result.metrics.surfaceTriangles +
          result.metrics.markingTriangles +
          result.metrics.kerbTriangles +
          result.metrics.islandTriangles,
      );
      expect(result.markings).not.toBeNull();
      expect(result.kerbs).not.toBeNull();
      expect(result.islands).not.toBeNull();
      expect(result.metrics.buildMs).toBeGreaterThanOrEqual(0);
      expect(result.bridgeGaps).toEqual([]);
    } finally {
      result.dispose();
    }
    expect(result.group.children).toHaveLength(0);
  });

  it("keeps a bridge deck flat and above the road it crosses", () => {
    const fixture = createLayerCrossingFixture();
    const graph = createRoadGraph(fixture.graphData);
    const result = buildRoadMeshes(fixture.chunk, { terrain: fixture.terrain, graph });
    try {
      const values = positions(result.surface);
      const deck: number[] = [];
      const lower: number[] = [];
      for (let index = 0; index < values.length; index += 3) {
        const x = values[index] ?? 0;
        const y = values[index + 1] ?? 0;
        const z = values[index + 2] ?? 0;
        if (Math.abs(x - 125) <= 7 && z >= 118 && z <= 132) {
          if (y > 30) deck.push(y);
          else lower.push(y);
        }
      }
      expect(deck.length).toBeGreaterThan(20);
      expect(lower.length).toBeGreaterThan(0);
      const deckMin = Math.min(...deck);
      const deckMax = Math.max(...deck);
      expect(deckMax - deckMin).toBeLessThan(1e-6);
      expect(deckMin).toBeCloseTo(34.06, 4);
      expect(deckMin - Math.max(...lower)).toBeGreaterThan(10);
      expect(result.metrics.minBridgeClearance).toBeGreaterThan(10);
      expect(result.bridgeGaps).toHaveLength(2);
      expect(result.metrics.drawCalls).toBe(3);
    } finally {
      result.dispose();
    }
  });

  it("follows the injected terrain away from bridges", () => {
    const fixture = createRoadsFixture();
    const graph = createRoadGraph(fixture.graphData);
    const result = buildRoadMeshes(fixture.chunk, {
      terrain: fixture.terrain,
      graph,
      bridgeClearance: 0,
    });
    try {
      const values = positions(result.surface);
      let checked = 0;
      for (let index = 0; index < values.length; index += 3) {
        const x = values[index] ?? 0;
        const y = values[index + 1] ?? 0;
        const z = values[index + 2] ?? 0;
        if (Math.abs(z - 120) > 0.8) continue;
        if (x < 10 || x > 480) continue;
        const expected = roadsFixtureHeight(x, z) + 0.06;
        expect(Math.abs(y - expected)).toBeLessThan(0.05);
        checked += 1;
      }
      expect(checked).toBeGreaterThan(50);
    } finally {
      result.dispose();
    }
  });

  it("preserves a sloped deck already clear of the terrain at every point", () => {
    const { chunk } = createLayerCrossingFixture();
    const source = chunk.roads.find((edge) => edge.bridge)!;
    const bridge = {
      ...source,
      points: [
        { x: 20, y: 25, z: 125 },
        { x: 220, y: 225, z: 125 },
      ],
    };
    const result = buildRoadMeshes(
      { ...chunk, roads: [bridge] },
      {
        terrain: createFixtureTerrainSampler((x) => x),
        bridgeClearance: 4,
      },
    );
    try {
      const { min, max } = result.surface.geometry.boundingBox!;
      expect(min.y).toBeCloseTo(25.06, 3);
      expect(max.y).toBeCloseTo(225.06, 3);
      expect(result.metrics.minBridgeClearance).toBeCloseTo(5, 3);
    } finally {
      result.dispose();
    }
  });

  it("keeps fallback heights specific to each caller when no terrain is loaded", () => {
    const { terrain } = createLayerCrossingFixture();
    const heights = createTerrainHeights({ ...terrain, getHeightAt: () => undefined });
    expect(heights.at(125, 125, 34)).toBe(34);
    expect(heights.at(125, 125, 16)).toBe(16);
  });

  it("reads the home tile's edge, not the raw elevation, past an unloaded seam (R7 C3)", () => {
    // Only the home tile (z ≥ 0) is loaded; its ground is at 3.6 m. The edge's own
    // elevation at the seam is 6.8 m, which used to raise a spike in the road.
    const { terrain } = createLayerCrossingFixture();
    const heights = createTerrainHeights(
      { ...terrain, getHeightAt: (_x, z) => (z >= 0 ? 3.6 : undefined) },
      { minX: -250, maxX: 0, minZ: 0, maxZ: 250 },
    );
    expect(heights.at(-75, -1.4, 6.8)).toBe(3.6);
    expect(heights.at(-75, 2, 6.8)).toBe(3.6);
    const unbounded = createTerrainHeights({
      ...terrain,
      getHeightAt: (_x, z) => (z >= 0 ? 3.6 : undefined),
    });
    expect(unbounded.at(-75, -1.4, 6.8)).toBe(6.8);
  });

  it("still infers junctions when only chunk roads are supplied", () => {
    const fixture = createRoadsFixture();
    const result = buildRoadMeshes(fixture.chunk, { terrain: fixture.terrain });
    try {
      expect(result.metrics.markingTriangles).toBeGreaterThan(100);
      expect(result.islands).toBeNull();
      expect(result.metrics.drawCalls).toBe(3);
      expect(result.bridgeGaps).toEqual([]);
    } finally {
      result.dispose();
    }
  });
});

it.each([1, -1])("faces the stone risers downhill for travel direction %i", (direction) => {
  const { chunk } = createRoadsFixture();
  const edge = {
    ...chunk.roads[0]!,
    class: "path" as const,
    bridge: false,
    tunnel: false,
    layer: 0,
    name: "Escadinhas de São Miguel",
    points: [0, 6].map((x) => ({ x, y: (x * direction) / 4, z: 0 })),
  };
  const roads = buildRoadMeshes(
    { ...chunk, roads: [edge] },
    {
      terrain: createFixtureTerrainSampler((x) => (x * direction) / 4),
      markings: false,
    },
  );
  try {
    const normals = roads.surface.geometry.getAttribute("normal");
    let risers = 0,
      treads = 0;
    for (let i = 0; i < normals.count; i += 3) {
      if (Math.abs(normals.getX(i)) > 0.99) {
        expect(normals.getX(i)).toBeCloseTo(-direction);
        risers++;
      }
      if (normals.getY(i) > 0.99) treads++;
    }
    expect(risers).toBe(20);
    expect(treads).toBe(20);
    expect(roads.metrics.drawCalls).toBe(1);
  } finally {
    roads.dispose();
  }
});
