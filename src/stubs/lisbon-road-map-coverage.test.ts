import { describe, expect, it } from "vitest";
import type { RoadEdge, RoadGraph, RoadNode } from "../contracts";
import { createNodeGrid } from "./lisbon-road-map";

function edge(id: string, from: string, to: string): RoadEdge {
  return {
    id,
    from,
    to,
    class: "residential",
    speedKph: 30,
    lanes: 1,
    layer: 0,
    bridge: false,
    tunnel: false,
    oneway: "both",
    points: [],
  };
}

function graph(): RoadGraph {
  const nodes = new Map<string, RoadNode>([
    ["a", { id: "a", position: { x: 10, y: 0, z: 10 } }],
    ["b", { id: "b", position: { x: 420, y: 0, z: 0 } }],
    ["c", { id: "c", position: { x: -300, y: 0, z: 250 } }],
    ["orphan", { id: "orphan", position: { x: 0, y: 0, z: 0 } }],
  ]);
  const edges = new Map<string, RoadEdge>([
    ["e1", edge("e1", "a", "b")],
    ["e2", edge("e2", "b", "c")],
    ["e3", edge("e3", "orphan", "orphan")],
  ]);
  return {
    nodes,
    edges,
    junctions: new Map(),
    trafficLights: new Map(),
    outgoing: () => [],
    nearestNode: () => undefined,
  };
}

describe("node grid coverage", () => {
  it("finds the nearest usable node across cells", () => {
    const grid = createNodeGrid(graph(), () => true);
    expect(grid.nearest({ x: 15, z: 12 })?.id).toBe("a");
    expect(grid.nearest({ x: -290, z: 240 })?.id).toBe("c");
    expect(grid.nearest({ x: 380, z: 30 })?.id).toBe("b");
  });

  it("ignores nodes whose edges are not usable", () => {
    const grid = createNodeGrid(
      graph(),
      (candidate) => candidate.id !== "e2" && candidate.id !== "e3",
    );
    expect(grid.nearest({ x: -290, z: 240 })?.id).toBe("a");
    expect(grid.nearest({ x: 420, z: 0 })?.id).toBe("b");
  });

  it("returns nothing for a graph with no usable edges", () => {
    const grid = createNodeGrid(graph(), () => false);
    expect(grid.nearest({ x: 0, z: 0 })).toBeUndefined();
  });

  it("respects the maximum search distance", () => {
    const grid = createNodeGrid(graph(), () => true);
    expect(grid.nearest({ x: 15, z: 12 }, 1)).toBeUndefined();
    expect(grid.nearest({ x: 15, z: 12 }, 10)?.id).toBe("a");
  });

  it("searching far away from mapped cells still finds nodes within range", () => {
    const grid = createNodeGrid(graph(), () => true);
    expect(grid.nearest({ x: 5000, z: 5000 }, 100)).toBeUndefined();
    expect(grid.nearest({ x: 5000, z: 5000 }, 100000)?.id).toBe("b");
  });

  it("skips edges that point at missing nodes", () => {
    const base = graph();
    const withMissing = {
      ...base,
      edges: new Map([...base.edges, ["missing", edge("missing", "ghost", "phantom")]]),
    };
    const grid = createNodeGrid(withMissing, () => true);
    expect(grid.nearest({ x: 15, z: 12 })?.id).toBe("a");
  });
});
