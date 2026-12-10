import { describe, expect, it } from "vitest";
import type { RoadEdge, RoadGraphData, Vec2 } from "../contracts";
import { createFixtureRoadGraph } from "./fixture";
import { createRoadGraph } from "./graph";
import { edgeSpeedMps, planRoute, polylineLength, routeDiagnostics } from "./route";

function rawEdge(overrides: Partial<RoadEdge> & Pick<RoadEdge, "id" | "from" | "to">): RoadEdge {
  return {
    id: overrides.id,
    from: overrides.from,
    to: overrides.to,
    points: overrides.points ?? [
      { x: 0, y: 0, z: 0 },
      { x: 100, y: 0, z: 0 },
    ],
    class: overrides.class ?? "residential",
    lanes: overrides.lanes ?? 2,
    oneway: overrides.oneway ?? "both",
    speedKph: overrides.speedKph ?? 30,
    layer: overrides.layer ?? 0,
    bridge: overrides.bridge ?? false,
    tunnel: overrides.tunnel ?? false,
    name: overrides.name,
  };
}

function graphData(edges: readonly RoadEdge[], positions: readonly Vec2[]): RoadGraphData {
  return {
    nodes: positions.map((position, index) => ({
      id: `n${index}`,
      position: { x: position.x, y: 0, z: position.z },
    })),
    edges,
    junctions: [],
    trafficLights: [],
  };
}

describe("A* road routing", () => {
  const graph = createFixtureRoadGraph();

  it("routes a one-way street in its legal direction", () => {
    const plan = planRoute(graph, { x: 0, z: 0 }, { x: 0, z: 110 });
    expect(plan.status).toBe("ok");
    expect(plan.edgeIds).toEqual(["fx-rua-norte"]);
    expect(plan.nodeIds).toEqual(["fx-a1", "fx-b1"]);
    expect(plan.distanceM).toBeCloseTo(110, 6);
  });

  it("detours instead of driving the one-way street backwards", () => {
    const plan = planRoute(graph, { x: 0, z: 110 }, { x: 0, z: 0 });
    expect(plan.status).toBe("ok");
    expect(plan.edgeIds).not.toContain("fx-rua-norte");
    expect(plan.nodeIds).toEqual(["fx-b1", "fx-b2", "fx-a2", "fx-a1"]);
    expect(plan.distanceM).toBeGreaterThan(300);
  });

  it("uses reverse-only edges only in their allowed direction", () => {
    const plan = planRoute(graph, { x: 260, z: 110 }, { x: 260, z: 0 });
    expect(plan.status).toBe("ok");
    expect(plan.edgeIds).toEqual(["fx-travessa-norte"]);
    // Reversed points: the edge is stored a3 -> b3 but driven b3 -> a3.
    expect(plan.points[0]).toEqual({ x: 260, z: 110 });
    expect(plan.points[plan.points.length - 1]).toEqual({ x: 260, z: 0 });
  });

  it("reverses a two-way edge when traversed back to its start", () => {
    const plan = planRoute(graph, { x: 130, z: 110 }, { x: 0, z: 110 });
    expect(plan.status).toBe("ok");
    expect(plan.edgeIds).toEqual(["fx-rua-meio-1"]);
    expect(plan.points[0]).toEqual({ x: 130, z: 110 });
    expect(plan.points[1]).toEqual({ x: 0, z: 110 });
  });

  it("preserves the curved shape of every traversed edge", () => {
    const plan = planRoute(graph, { x: 0, z: 0 }, { x: 260, z: 0 });
    expect(plan.status).toBe("ok");
    expect(plan.edgeIds).toEqual(["fx-avenida-1", "fx-avenida-2"]);
    expect(plan.points).toEqual([
      { x: 0, z: 0 },
      { x: 64, z: 7 },
      { x: 130, z: 0 },
      { x: 196, z: -7 },
      { x: 260, z: 0 },
    ]);
    expect(plan.points).toHaveLength(5);
  });

  it("computes distance from the shaped polyline, not the straight line", () => {
    const plan = planRoute(graph, { x: 0, z: 0 }, { x: 260, z: 0 });
    const straight = 260;
    expect(plan.distanceM).toBeGreaterThan(straight);
    expect(plan.distanceM).toBeCloseTo(polylineLength(plan.points), 6);
    expect(plan.durationS).toBeGreaterThan(0);
  });

  it("takes the fastest legal loop when one-ways reshape the network", () => {
    const plan = planRoute(graph, { x: 0, z: 220 }, { x: 260, z: 0 });
    expect(plan.status).toBe("ok");
    expect(plan.nodeIds.slice(-3)).toEqual(["fx-b2", "fx-a2", "fx-a3"]);
    // The direct west route is blocked by the northbound one-way.
    expect(plan.edgeIds).not.toContain("fx-rua-norte");
    // Time-optimal A* prefers the faster primary avenue over the shorter service loop.
    expect(plan.edgeIds).toEqual([
      "fx-rua-oeste",
      "fx-rua-meio-1",
      "fx-travessa-central",
      "fx-avenida-2",
    ]);
  });

  it("routes through a different arrival when the shortest approach has a prohibited turn", () => {
    const start = { x: 0, z: 0 };
    const junction = { x: 100, z: 0 };
    const north = { x: 60, z: 80 };
    const goal = { x: 200, z: 0 };
    const nodes = [start, junction, north, goal] as const;
    type NodeIndex = 0 | 1 | 2 | 3;
    const approach = (id: string, from: NodeIndex, to: NodeIndex) =>
      rawEdge({
        id,
        from: `n${from}`,
        to: `n${to}`,
        oneway: "forward",
        points: [nodes[from], nodes[to]].map((point) => ({ ...point, y: 0 })),
      });
    const custom = createRoadGraph(
      graphData(
        [
          approach("direct", 0, 1),
          approach("bypass", 0, 2),
          approach("alternate", 2, 1),
          approach("exit", 1, 3),
        ],
        nodes,
      ),
    );

    expect(planRoute(custom, start, goal).edgeIds).toEqual(["direct", "exit"]);
    const restricted = planRoute(custom, start, goal, {
      turnPolicy: {
        tracksIncoming: (nodeId) => nodeId === "n1",
        allows: (viaNodeId, incoming, outgoing) =>
          !(viaNodeId === "n1" && incoming.id === "direct" && outgoing.id === "exit"),
      },
    });
    expect(restricted.status).toBe("ok");
    expect(restricted.edgeIds).toEqual(["bypass", "alternate", "exit"]);
    expect(restricted.points).toEqual([start, north, junction, goal]);
  });

  it("leaves ordinary routing unchanged at untracked nodes", () => {
    const start = { x: 0, z: 220 };
    const goal = { x: 260, z: 0 };
    expect(
      planRoute(graph, start, goal, {
        turnPolicy: {
          tracksIncoming: () => false,
          allows: () => {
            throw new Error("Untracked turns do not consult the turn policy");
          },
        },
      }),
    ).toEqual(planRoute(graph, start, goal));
  });

  it("returns a deterministic plan for repeated calls", () => {
    const first = planRoute(graph, { x: 0, z: 220 }, { x: 260, z: 0 });
    const second = planRoute(graph, { x: 0, z: 220 }, { x: 260, z: 0 });
    expect(second).toEqual(first);
  });

  it("snaps both endpoints and reports off-network failures", () => {
    const snapped = planRoute(graph, { x: 3, z: 3 }, { x: 257, z: 2 });
    expect(snapped.status).toBe("ok");
    expect(snapped.start?.nodeId).toBe("fx-a1");
    expect(snapped.goal?.nodeId).toBe("fx-a3");

    const farStart = planRoute(
      graph,
      { x: 5000, z: 5000 },
      { x: 0, z: 0 },
      {
        maxSnapDistanceM: 50,
      },
    );
    expect(farStart.status).toBe("start-off-network");
    expect(farStart.points).toEqual([]);

    const farGoal = planRoute(
      graph,
      { x: 0, z: 0 },
      { x: 5000, z: 5000 },
      {
        maxSnapDistanceM: 50,
      },
    );
    expect(farGoal.status).toBe("goal-off-network");
  });

  it("handles the same-node case without inventing a path", () => {
    const plan = planRoute(graph, { x: 1, z: 1 }, { x: 2, z: 2 });
    expect(plan.status).toBe("ok");
    expect(plan.distanceM).toBe(0);
    expect(plan.points).toHaveLength(1);
    expect(routeDiagnostics(plan)).toBeNull();
  });

  it("reports unreachable networks instead of guessing", () => {
    const custom = createRoadGraph(
      graphData(
        [rawEdge({ id: "a", from: "n0", to: "n1" }), rawEdge({ id: "b", from: "n2", to: "n3" })],
        [
          { x: 0, z: 0 },
          { x: 100, z: 0 },
          { x: 5000, z: 5000 },
          { x: 5100, z: 5000 },
        ],
      ),
    );
    const plan = planRoute(
      custom,
      { x: 0, z: 0 },
      { x: 5000, z: 5000 },
      {
        maxSnapDistanceM: 200,
        maxExpansions: 20,
      },
    );
    expect(plan.status).toBe("unreachable");
    expect(plan.points).toEqual([]);
    expect(routeDiagnostics(plan)).toBeNull();
  });

  it("publishes a rounded diagnostics payload only for drawable routes", () => {
    const plan = planRoute(graph, { x: 0, z: 0 }, { x: 260, z: 0 });
    const diagnostics = routeDiagnostics(plan);
    expect(diagnostics).not.toBeNull();
    expect(diagnostics?.points).toBe(plan.points.length);
    expect(diagnostics?.distanceM).toBe(Math.round(plan.distanceM * 10) / 10);
    expect(diagnostics?.points).toBeGreaterThanOrEqual(2);
    expect(diagnostics?.distanceM).toBeGreaterThan(0);
  });

  it("falls back to class speeds when speedKph is missing", () => {
    const edge = rawEdge({ id: "slow", from: "n0", to: "n1", speedKph: 0, class: "service" });
    expect(edgeSpeedMps(edge)).toBeCloseTo(20 / 3.6, 6);
  });
});
