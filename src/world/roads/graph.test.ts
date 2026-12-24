import { describe, expect, it } from "vitest";
import type { RoadGraphData } from "../../contracts";
import {
  RoadGraphError,
  canReach,
  createRoadGraph,
  findBridgeApproachGaps,
  parseRoadGraphData,
  reachableNodes,
  validateRoadGraphData,
} from "./graph";
import { createLayerCrossingFixture, createRoadsFixture } from "./fixtures";
import { findRoundaboutRings } from "./roundabouts";

describe("RoadGraph traversal", () => {
  const fixture = createRoadsFixture();
  const graph = createRoadGraph(fixture.graphData);

  it("indexes the serialized contract data", () => {
    expect(graph.nodes.size).toBe(fixture.graphData.nodes.length);
    expect(graph.edges.size).toBe(fixture.graphData.edges.length);
    expect(graph.junctions.size).toBeGreaterThan(0);
    expect(graph.trafficLights.size).toBe(1);
    expect(graph.trafficLights.get("tl:n:ave/2@0")?.controlledEdgeIds.length).toBe(4);
  });

  it("only lets traffic leave a forward one-way edge at its target", () => {
    const edge = graph.edges.get("fixture/roundabout/0");
    expect(edge?.oneway).toBe("forward");
    expect(graph.outgoing("n:fixture/roundabout/0@0").map((item) => item.id)).toContain(
      "fixture/roundabout/0",
    );
    expect(
      graph.outgoing("n:fixture/roundabout/0@0").some((item) => item.id === "fixture/roundabout/7"),
    ).toBe(false);
    expect(
      graph.outgoing("n:fixture/roundabout/1@0").some((item) => item.id === "fixture/roundabout/0"),
    ).toBe(false);
    expect(graph.canTraverse(edge!, "n:fixture/roundabout/1@0")).toBe(false);
  });

  it("follows a reverse one-way street in exactly one direction", () => {
    const southbound = graph.edges.get("fixture/beco/0");
    expect(southbound?.oneway).toBe("reverse");
    expect(graph.outgoing("n:beco/0@0").some((edge) => edge.id === "fixture/beco/0")).toBe(false);
    expect(graph.outgoing("n:beco/1@0").some((edge) => edge.id === "fixture/beco/0")).toBe(true);
    expect(canReach(graph, "n:beco/2@0", "n:beco/0@0")).toBe(true);
    expect(canReach(graph, "n:beco/0@0", "n:beco/2@0")).toBe(false);
  });

  it("keeps a bridge deck apart from the road below it", () => {
    const bridgeNode = graph.nodes.get("n:bridge/mid@1");
    const lowerNode = graph.nodes.get("n:lower/2@0");
    expect(bridgeNode).toBeDefined();
    expect(lowerNode).toBeDefined();
    expect(bridgeNode?.position.x).toBeCloseTo(lowerNode?.position.x ?? 0, 9);
    expect(bridgeNode?.position.z).toBeCloseTo(lowerNode?.position.z ?? 0, 9);
    expect(bridgeNode?.position.y).toBeGreaterThan((lowerNode?.position.y ?? 0) + 10);
    expect(canReach(graph, "n:lower/2@0", "n:bridge/mid@1")).toBe(false);
    expect(canReach(graph, "n:bridge/mid@1", "n:lower/2@0")).toBe(false);
    expect(reachableNodes(graph, "n:bridge/mid@1").has("n:lower/2@0")).toBe(false);
  });

  it("finds the nearest node and honours a distance limit", () => {
    const near = graph.nearestNode({ x: 401, z: 121 }, 10);
    expect(near?.id).toBe("n:ave/3@0");
    expect(graph.nearestNode({ x: 1000, z: 1000 }, 100)).toBeUndefined();
    // Coincident layer nodes tie; the id makes the result deterministic.
    expect(graph.nearestNode({ x: 250, z: 330 })?.id).toBe("n:bridge/mid@1");
  });

  it("parses the JSON form emitted next to the manifest", () => {
    const text = `${JSON.stringify(fixture.graphData)}\n`;
    const parsed = parseRoadGraphData(text);
    const rebuilt = createRoadGraph(parsed);
    expect(rebuilt.nodes.size).toBe(graph.nodes.size);
    expect(rebuilt.edges.size).toBe(graph.edges.size);
    expect(rebuilt.junctions.size).toBe(graph.junctions.size);
  });

  it("rejects broken references with a descriptive error", () => {
    const broken = JSON.parse(JSON.stringify(fixture.graphData)) as RoadGraphData;
    const edge = broken.edges[0];
    expect(edge).toBeDefined();
    const invalid = {
      ...broken,
      edges: [{ ...edge!, to: "missing-node" }, ...broken.edges.slice(1)],
    } as RoadGraphData;
    expect(() => validateRoadGraphData(invalid)).toThrow(RoadGraphError);
    expect(() => validateRoadGraphData(invalid)).toThrow(/unknown node missing-node/);
  });

  it("rejects duplicate ids", () => {
    const broken = JSON.parse(JSON.stringify(fixture.graphData)) as RoadGraphData;
    const node = broken.nodes[0]!;
    expect(() => validateRoadGraphData({ ...broken, nodes: [...broken.nodes, node] })).toThrow(
      /Duplicate node id/,
    );
  });
});

describe("bridge approach diagnostics", () => {
  it("reports both dangling deck ends when a crossing has no ramps", () => {
    const fixture = createLayerCrossingFixture();
    const graph = createRoadGraph(fixture.graphData);
    const gaps = findBridgeApproachGaps(graph);
    expect(gaps).toHaveLength(2);
    expect(gaps.map((gap) => gap.edgeId)).toEqual([
      "fixture/bridge/deck",
      "fixture/bridge/deck-south",
    ]);
    expect(gaps.map((gap) => gap.nodeId)).toEqual(["n:bridge/north@1", "n:bridge/south@1"]);
    for (const gap of gaps) {
      expect(gap.coincidentNodeIds).toEqual([]);
      expect(gap.sameLayerNeighbours).toEqual([]);
    }

    // The two layers share a coordinate, not a node.
    const lower = graph.nodes.get("n:lower/mid@0");
    const deck = graph.nodes.get("n:bridge/mid@1");
    expect(lower).toBeDefined();
    expect(deck).toBeDefined();
    expect(deck?.position.x).toBeCloseTo(lower?.position.x ?? 0, 9);
    expect(deck?.position.z).toBeCloseTo(lower?.position.z ?? 0, 9);
    expect(canReach(graph, "n:lower/mid@0", "n:bridge/mid@1")).toBe(false);
    expect(canReach(graph, "n:bridge/mid@1", "n:lower/mid@0")).toBe(false);
  });

  it("does not report a deck that has same-layer approach connectors", () => {
    const fixture = createRoadsFixture();
    const graph = createRoadGraph(fixture.graphData);
    expect(findBridgeApproachGaps(graph)).toEqual([]);
  });
});

describe("roundabouts", () => {
  it("extracts the one-way ring and its entry count from the fixture", () => {
    const fixture = createRoadsFixture();
    const graph = createRoadGraph(fixture.graphData);
    const rings = findRoundaboutRings(graph);
    expect(rings).toHaveLength(1);
    const ring = rings[0]!;
    expect(ring.edgeIds).toHaveLength(8);
    expect(ring.oneWay).toBe(true);
    expect(ring.radius).toBeCloseTo(24, 3);
    expect(ring.center.x).toBeCloseTo(400, 2);
    expect(ring.center.z).toBeCloseTo(180, 2);
    for (let index = 0; index < ring.edgeIds.length; index += 1) {
      const edge = graph.edges.get(ring.edgeIds[index]!)!;
      expect(graph.canTraverse(edge, ring.nodeIds[index]!)).toBe(true);
    }
  });

  it("rejects an open ring", () => {
    const fixture = createLayerCrossingFixture();
    const graph = createRoadGraph(fixture.graphData);
    expect(findRoundaboutRings(graph)).toEqual([]);
  });

  it("follows a ring whose one-way edges run in reverse", () => {
    const fixture = createRoadsFixture();
    const ringIds = new Set(
      fixture.graphData.edges
        .filter((edge) => /^fixture\/roundabout\/\d+$/.test(edge.id))
        .map((edge) => edge.id),
    );
    const graphData = {
      ...fixture.graphData,
      edges: fixture.graphData.edges.map((edge) =>
        ringIds.has(edge.id) ? { ...edge, oneway: "reverse" as const } : edge,
      ),
    };
    const reversed = createRoadGraph(graphData);
    const rings = findRoundaboutRings(reversed);
    expect(rings).toHaveLength(1);
    const ring = rings[0]!;
    expect(ring.edgeIds).toHaveLength(8);
    expect(ring.oneWay).toBe(true);
    for (let index = 0; index < ring.edgeIds.length; index += 1) {
      const edge = reversed.edges.get(ring.edgeIds[index]!)!;
      expect(edge.oneway).toBe("reverse");
      expect(reversed.canTraverse(edge, ring.nodeIds[index]!)).toBe(true);
    }
  });
});
