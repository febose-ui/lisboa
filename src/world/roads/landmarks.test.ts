import { describe, expect, it } from "vitest";
import { createRoadGraph } from "./graph";
import { createLandmarkFixture } from "./fixtures";
import { validateLisbonLandmarks } from "./landmarks";
import { findRoundaboutRings } from "./roundabouts";

describe("Lisbon landmark validation", () => {
  it("reports pending when the real extract is absent", () => {
    const graph = createRoadGraph({ nodes: [], edges: [], junctions: [], trafficLights: [] });
    const report = validateLisbonLandmarks(graph);
    expect(report.pending).toBe(true);
    expect(report.abril.found).toBe(false);
    expect(report.marques.found).toBe(false);
    expect(report.summary).toContain("Pending");
  });

  it("passes both landmark checks on the synthetic named fixture", () => {
    const fixture = createLandmarkFixture();
    const graph = createRoadGraph(fixture.graphData);
    const report = validateLisbonLandmarks(graph, fixture.terrain);
    expect(report.pending).toBe(false);
    expect(report.abril.found).toBe(true);
    expect(report.abril.edgeIds).toHaveLength(4);
    expect(report.abril.totalLength).toBeCloseTo(2000, 6);
    expect(report.abril.layer).toBe(1);
    expect(report.abril.minClearance).toBeGreaterThan(10);
    expect(report.abril.checks.every((check) => check.passed)).toBe(true);
    expect(report.marques.found).toBe(true);
    expect(report.marques.radius).toBeCloseTo(55, 6);
    expect(report.marques.entryCount).toBe(6);
    expect(report.marques.checks.every((check) => check.passed)).toBe(true);
    expect(report.summary).toBe("25 de Abril pass, Marquês pass");
  });

  it("finds the large roundabout ring in the landmark fixture", () => {
    const fixture = createLandmarkFixture();
    const graph = createRoadGraph(fixture.graphData);
    const rings = findRoundaboutRings(graph);
    const ring = rings.find((candidate) =>
      candidate.edgeIds.some((edgeId) => /marqu[eê]s/i.test(graph.edges.get(edgeId)?.name ?? "")),
    );
    expect(ring).toBeDefined();
    expect(ring?.edgeIds).toHaveLength(16);
    expect(ring?.oneWay).toBe(true);
  });
});
