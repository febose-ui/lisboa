import { describe, expect, it } from "vitest";
import { createLocalNavGraph, LocalNavError } from "./nav";
import { createPedestrianChunkFixture, createPlazaFixture } from "./fixtures";
import { createSeededRandom } from "./random";

describe("local pedestrian nav", () => {
  const fixture = createPlazaFixture();
  const nav = createLocalNavGraph(fixture.navData);

  it("indexes the injected NavData without touching a city graph", () => {
    expect(nav.nodeCount).toBe(fixture.navData.nodes.length);
    expect(nav.linkCount).toBeGreaterThan(0);
    expect(nav.linkCount).toBeLessThanOrEqual(fixture.navData.links.length);
    expect(nav.bounds.minX).toBeLessThan(nav.bounds.maxX);
    expect(nav.bounds.minZ).toBeLessThan(nav.bounds.maxZ);
    expect([...nav.edges].every((edge) => edge.length > 0)).toBe(true);
  });

  it("finds the nearest node and a connected path between plaza rims", () => {
    const first = fixture.spawnPoints[0]!;
    const last = fixture.spawnPoints[fixture.spawnPoints.length - 1]!;
    const start = nav.nearest(first.position);
    const goal = nav.nearest(last.position);
    expect(start?.id).toBeDefined();
    expect(goal?.id).toBeDefined();
    const path = nav.findPath(start!.id, goal!.id);
    expect(path?.length ?? 0).toBeGreaterThan(1);
    expect(path?.[0]).toBe(start!.id);
    expect(path?.[path.length - 1]).toBe(goal!.id);
    expect(nav.findPath("missing", goal!.id)).toBeUndefined();
  });

  it("keeps disconnected components disconnected", () => {
    const graph = createLocalNavGraph({
      nodes: [
        { id: "a", position: { x: 0, y: 0, z: 0 } },
        { id: "b", position: { x: 1, y: 0, z: 0 } },
        { id: "island", position: { x: 50, y: 0, z: 50 } },
      ],
      links: [{ from: "a", to: "b" }],
    });
    expect(graph.findPath("a", "b")).toEqual(["a", "b"]);
    expect(graph.findPath("a", "island")).toBeUndefined();
    expect(graph.randomWalkNode("a", () => 0.5)).toBe("b");
    expect(graph.randomWalkNode("island", () => 0.5)).toBe("island");
  });

  it("rejects malformed and oversized input loudly", () => {
    expect(() => createLocalNavGraph({ nodes: [], links: [{ from: "x", to: "y" }] })).toThrow(
      LocalNavError,
    );
    expect(() =>
      createLocalNavGraph({
        nodes: [
          { id: "a", position: { x: 0, y: 0, z: 0 } },
          { id: "a", position: { x: 1, y: 0, z: 0 } },
        ],
        links: [],
      }),
    ).toThrow(/Duplicate/);
    expect(() =>
      createLocalNavGraph(
        {
          nodes: Array.from({ length: 5 }, (_, index) => ({
            id: `n${index}`,
            position: { x: index, y: 0, z: 0 },
          })),
          links: [],
        },
        { maxNodes: 4 },
      ),
    ).toThrow(/limit/);
  });

  it("random walks deterministically for a given seed", () => {
    const left = createSeededRandom(7);
    const right = createSeededRandom(7);
    const first = fixture.spawnPoints[0]!;
    const node = nav.nearest(first.position)!.id;
    const leftSteps = Array.from({ length: 12 }, () => nav.randomWalkNode(node, left));
    const rightSteps = Array.from({ length: 12 }, () => nav.randomWalkNode(node, right));
    expect(leftSteps).toEqual(rightSteps);
  });

  it("wraps plaza NavData in a contract WorldChunk shape", () => {
    const chunk = createPedestrianChunkFixture();
    expect(chunk.id).toBe("0,0");
    expect(chunk.bounds).toEqual({ minX: 0, minZ: 0, maxX: 250, maxZ: 250 });
    expect(chunk.navData.nodes.length).toBe(createPlazaFixture().navData.nodes.length);
    expect(chunk.navData.nodes.length).toBeGreaterThan(0);
    expect(chunk.terrain.heightmap.samples).toHaveLength(9);
    expect(createLocalNavGraph(chunk.navData).nodeCount).toBeGreaterThan(0);
  });
});
