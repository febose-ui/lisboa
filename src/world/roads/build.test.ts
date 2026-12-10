import type { BufferGeometry, Mesh } from "three";
import { describe, expect, it } from "vitest";
import { createRoadGraph } from "./graph";
import { buildRoadMeshes } from "./build";
import { createLayerCrossingFixture, createRoadsFixture, roadsFixtureHeight } from "./fixtures";

function positions(mesh: Mesh<BufferGeometry>): number[] {
  const attribute = mesh.geometry.getAttribute("position");
  return Array.from(attribute.array);
}

describe("road meshes", () => {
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
