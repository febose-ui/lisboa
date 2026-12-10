import { describe, expect, it } from "vitest";
import { createFixtureRoadGraph, createFixtureRoadGraphData } from "./fixture";

const P = { x: 0, z: 0 };

describe("W13 deterministic fixture", () => {
  it("has a stable, valid road graph", () => {
    const data = createFixtureRoadGraphData();
    const nodeIds = new Set(data.nodes.map((node) => node.id));
    const edgeIds = new Set(data.edges.map((edge) => edge.id));
    expect(nodeIds.size).toBe(data.nodes.length);
    expect(edgeIds.size).toBe(data.edges.length);
    expect(data.nodes.length).toBe(10);
    expect(data.edges.length).toBe(13);

    for (const edge of data.edges) {
      expect(nodeIds.has(edge.from)).toBe(true);
      expect(nodeIds.has(edge.to)).toBe(true);
      const from = data.nodes.find((node) => node.id === edge.from);
      const to = data.nodes.find((node) => node.id === edge.to);
      expect(edge.points.length).toBeGreaterThanOrEqual(2);
      expect(edge.points[0]).toMatchObject({ x: from?.position.x, z: from?.position.z });
      expect(edge.points[edge.points.length - 1]).toMatchObject({
        x: to?.position.x,
        z: to?.position.z,
      });
    }
  });

  it("is byte-identical between builds", () => {
    expect(createFixtureRoadGraphData()).toEqual(createFixtureRoadGraphData());
  });

  it("enforces one-way traversal through outgoing()", () => {
    const graph = createFixtureRoadGraph();
    expect(graph.outgoing("fx-a1").map((edge) => edge.id)).toContain("fx-rua-norte");
    expect(graph.outgoing("fx-b1").map((edge) => edge.id)).not.toContain("fx-rua-norte");

    // A reverse-only edge is traversable from `to` back to `from`.
    expect(graph.outgoing("fx-a3").map((edge) => edge.id)).not.toContain("fx-travessa-norte");
    expect(graph.outgoing("fx-b3").map((edge) => edge.id)).toContain("fx-travessa-norte");

    // Forward-only edge leaves the start node, never the end node.
    expect(graph.outgoing("fx-b2").map((edge) => edge.id)).toContain("fx-travessa-sul");
    expect(graph.outgoing("fx-c2").map((edge) => edge.id)).not.toContain("fx-travessa-sul");
  });

  it("snaps to the nearest node with a deterministic tie-break", () => {
    const graph = createFixtureRoadGraph();
    expect(graph.nearestNode({ x: 126, z: 4 })?.id).toBe("fx-a2");
    expect(graph.nearestNode({ x: 1000, z: 1000 }, 20)).toBeUndefined();
    // Midpoint between fx-a1 and fx-b1 is not a graph node, but the nearer one wins.
    expect(graph.nearestNode(P, 1)?.id).toBe("fx-a1");
  });
});
