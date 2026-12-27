import { describe, expect, it } from "vitest";
import type { RoadEdge, Vec3 } from "../../contracts";
import { surveyNetwork } from "./dead-ends";
import { createFixtureClock, createFixtureRoadGraph, createTrafficFixture } from "./fixtures";
import { createTrafficSystem } from "./system";

const point = (x: number, z: number) => ({ x, y: 0, z });
function road(id: string, a: Vec3, b: Vec3, options: Partial<RoadEdge> = {}): RoadEdge {
  return {
    id,
    from: `${a.x},${a.z}`,
    to: `${b.x},${b.z}`,
    points: [a, b],
    lanes: 2,
    class: "residential",
    speedKph: 30,
    oneway: "both",
    layer: 0,
    bridge: false,
    tunnel: false,
    ...options,
  };
}
function streets(edges: RoadEdge[]) {
  const nodes = new Map<string, Vec3>();
  for (const edge of edges) {
    nodes.set(edge.from, edge.points[0]!);
    nodes.set(edge.to, edge.points.at(-1)!);
  }
  return createFixtureRoadGraph({
    nodes: Array.from(nodes, ([id, position]) => ({ id, position })),
    edges,
    junctions: [],
    trafficLights: [],
  });
}
const [nw, ne, se, sw] = [point(-60, -60), point(60, -60), point(60, 60), point(-60, 60)];
const block = [road("n", nw, ne), road("e", ne, se), road("s", se, sw), road("w", sw, nw)];
const closedEnds = () => false;

describe("street network survey", () => {
  it("leaves a block that cars can circle alone and marks the way into a cul-de-sac", () => {
    const mouth = road("mouth", ne, point(120, -60));
    const end = road("end", point(120, -60), point(160, -60));
    const { dead, closed } = surveyNetwork(streets([...block, mouth, end]), closedEnds);
    expect([...dead].sort()).toEqual(["end|forward", "mouth|forward"]);
    expect(closed.size).toBe(0);
  });

  it("does not take a cut at an unloaded tile for a dead end", () => {
    const mouth = road("mouth", ne, point(125, -60));
    const { dead } = surveyNetwork(
      streets([...block, mouth]),
      ({ position }) => position.x === 125,
    );
    expect(dead.size).toBe(0);
  });

  it("keeps one direction along a shared lane, even where the mapped pieces flip", () => {
    const lane = { lanes: 1 };
    const { closed } = surveyNetwork(
      streets([
        ...block,
        road("a", nw, point(-20, 0), lane),
        road("b", point(20, 10), point(-20, 0), lane),
        road("c", point(20, 10), se, lane),
      ]),
      closedEnds,
    );
    expect([...closed].sort()).toEqual(["a|reverse", "b|forward", "c|reverse"]);
  });

  it("turns a shared lane round when its mapped direction leads nowhere", () => {
    const { closed, dead } = surveyNetwork(
      streets([
        ...block,
        road("lane", nw, point(-120, -60), { lanes: 1 }),
        road("in", point(-180, -60), point(-120, -60), { oneway: "forward" }),
      ]),
      ({ position }) => position.x === -180,
    );
    expect([...closed]).toEqual(["lane|forward"]);
    expect(dead.size).toBe(0);
  });

  it("never sends two cars at each other down a shared lane", () => {
    const { vehicles } = createTrafficFixture("straight");
    const clock = createFixtureClock({ hour: 18 });
    const lane = { lanes: 1 };
    const system = createTrafficSystem({
      graph: streets([
        block[1]!,
        block[3]!,
        road("up", point(0, 60), point(0, 0), lane),
        road("down", point(0, -60), point(0, 0), lane),
        road("s2", point(0, 60), sw),
        road("s1", se, point(0, 60)),
        road("n2", point(0, -60), ne),
        road("n1", nw, point(0, -60)),
      ]),
      vehicles,
      clock,
      laneOpen: () => true,
      openEnd: closedEnds,
      config: { maxVehicles: 8, spawnRadiusM: 200, spawnClearanceM: 5 },
    });
    const ways = new Set<string>();
    for (let i = 0; i < 60 * 60; i++) {
      clock.tick(1 / 60);
      system.update(1 / 60, point(0, 0));
      for (const { edgeId, direction } of system.state.vehicles)
        if (edgeId === "up" || edgeId === "down") ways.add(`${edgeId}:${direction}`);
    }
    expect([...ways].sort()).toEqual(["down:reverse", "up:forward"]);
  });
});
