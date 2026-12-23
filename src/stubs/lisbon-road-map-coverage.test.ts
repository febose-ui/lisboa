import { describe, expect, it } from "vitest";
import type { RoadEdge, RoadGraph, RoadNode } from "../contracts";
import { createNodeGrid, turnPolicy, withMotorRouting } from "./lisbon-road-map";

function edge(id: string, from: string, to: string, extra: Partial<RoadEdge> = {}): RoadEdge {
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
    ...extra,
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

describe("turn policy coverage", () => {
  const road = (id: string) => edge(id, "a", "b");
  it("applies no-turn and only-turn rules at the mapped node and incoming way", () => {
    const policy = turnPolicy([
      ["n1", "way/1", "no", ["way/2"]],
      ["n2", "way/1", "only", ["way/3"]],
    ]);
    expect(policy.tracksIncoming("n1")).toBe(true);
    expect(policy.tracksIncoming("n2")).toBe(true);
    expect(policy.tracksIncoming("n3")).toBe(false);
    expect(policy.allows("n1", road("way/1#0"), road("way/2#0"))).toBe(false);
    expect(policy.allows("n1", road("way/1#0"), road("way/3#0"))).toBe(true);
    expect(policy.allows("n1", road("way/4#0"), road("way/2#0"))).toBe(true);
    expect(policy.allows("n2", road("way/1#0"), road("way/3#0"))).toBe(true);
    expect(policy.allows("n2", road("way/1#0"), road("way/4#0"))).toBe(false);
    expect(policy.allows("n2", road("way/5#0"), road("way/4#0"))).toBe(true);
    expect(policy.allows("n3", road("way/1#0"), road("way/2#0"))).toBe(true);
  });

  it("blocks only a no-u-turn back onto the same edge", () => {
    const policy = turnPolicy([["n1", "way/1", "no", ["way/1"], "no_u_turn"]]);
    expect(policy.allows("n1", road("way/1#0"), road("way/1#0"))).toBe(false);
    expect(policy.allows("n1", road("way/1#0"), road("way/1#1"))).toBe(true);
  });
});

describe("motor routing coverage", () => {
  const nodes: RoadNode[] = ["a", "b", "c", "d"].map((id) => ({
    id,
    position: { x: id.charCodeAt(0), y: 0, z: 0 },
  }));
  const edges: RoadEdge[] = [
    edge("way/1", "a", "b", { lanes: 2 }),
    edge("way/2", "b", "c", { lanes: 0, class: "path" }),
    edge("way/3", "c", "d", { tunnel: true }),
    edge("way/4", "d", "a", { class: "pedestrian" }),
    edge("way/5", "a", "d", { bridge: true, lanes: 2 }),
    edge("ramp:way/6", "b", "d", { bridge: true, lanes: 2 }),
    edge("way/7", "c", "a", { lanes: 2 }),
    edge("way/8", "d", "b", { lanes: 1 }),
  ];
  function graph(): RoadGraph {
    return {
      nodes: new Map(nodes.map((node) => [node.id, node])),
      edges: new Map(edges.map((candidate) => [candidate.id, candidate])),
      junctions: new Map(),
      trafficLights: new Map(),
      outgoing: (id) =>
        edges.filter(
          (candidate) =>
            (candidate.from === id && candidate.oneway !== "reverse") ||
            (candidate.to === id && candidate.oneway !== "forward"),
        ),
      nearestNode: () => undefined,
    };
  }
  const ids = (items: readonly RoadEdge[]) => items.map((item) => item.id).sort();

  it("keeps only drivable roads and checks elevated ways", () => {
    const routing = withMotorRouting(graph(), {
      restrictedWays: new Set(["way/7"]),
      gradeCheckedElevatedWays: new Set(["way/6"]),
      turns: [],
    });
    expect(ids(routing.outgoing("a"))).toEqual(["way/1"]);
    expect(ids(routing.outgoing("b"))).toEqual(["ramp:way/6", "way/1", "way/8"]);
    expect(ids(routing.outgoing("c"))).toEqual([]);
    expect(ids(routing.outgoing("d"))).toEqual(["ramp:way/6", "way/8"]);
  });

  it("finds the nearest node through motor-usable edges only", () => {
    const routing = withMotorRouting(graph(), {
      restrictedWays: new Set(["way/7", "way/8"]),
      gradeCheckedElevatedWays: new Set(),
      turns: [],
    });
    expect(routing.nearestNode({ x: 99, z: 0 })?.id).toBe("b");
    expect(routing.nearestNode({ x: 99, z: 0 }, 0.5)).toBeUndefined();
  });
});
