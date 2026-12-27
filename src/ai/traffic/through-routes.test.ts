import { describe, expect, it, vi } from "vitest";
import type { RoadEdge, Vec3 } from "../../contracts";
import { createVehicleSystem } from "../../vehicles/system";
import { initRapier } from "../../vehicles/test-support";
import { createFixtureClock, createFixtureRoadGraph, createTrafficFixture } from "./fixtures";
import { createLanePath } from "./lane";
import { createTrafficSystem } from "./system";
import { createThroughRoutes } from "./through-routes";

const point = (x: number, z: number, y = 0) => ({ x, y, z });
function road(id: string, start: Vec3, end: Vec3, options: Partial<RoadEdge> = {}): RoadEdge {
  return {
    id,
    from: `${start.x},${start.z}`,
    to: `${end.x},${end.z}`,
    points: [start, end],
    lanes: 2,
    class: "residential",
    speedKph: 30,
    oneway: "forward",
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

const avenue = Array.from({ length: 18 }, (_, i) =>
  road(`link${i}`, point(0, 25 * (1 - i)), point(0, -25 * i)),
);
const main = avenue[0]!;
const side = road("side", point(0, 0), point(30, 0), { oneway: "both" });
const stub = road("stub", point(30, 0), point(50, 0), { oneway: "both" });
const walk = road("walk", point(50, 0), point(58, 0), { class: "pedestrian", lanes: 0 });

describe("through traffic on streamed streets", () => {
  it("keeps automatic drivers out of a two-way chain ending on a footway", () => {
    const { vehicles, clock } = createTrafficFixture("straight", { hour: 8 });
    const system = createTrafficSystem({
      graph: streets([...avenue, side, stub, walk]),
      vehicles,
      clock,
      laneOpen: () => true,
      routeWeight: (_, edge) => (edge.id === side.id ? 10 : 0),
      config: { maxVehicles: 5, spawnRadiusM: 100, spawnClearanceM: 15 },
    });
    const id = system.spawn({ edgeId: main.id, lane: 1 })!;
    const visited = new Set<string>();
    const entering = new Set<string>();
    for (let i = 0; i < 60 * 9; i++) {
      clock.tick(1 / 60);
      system.update(1 / 60, point(0, 0));
      for (const car of system.state.vehicles) {
        if (car.id === id) visited.add(`${car.edgeId}:${car.lane}`);
        if (car.direction === "forward") entering.add(car.edgeId);
      }
    }
    expect(visited).toContain("link1:1");
    expect(entering).not.toContain("side");
    expect(entering).not.toContain("stub");
    expect(system.state.activeCount).toBeGreaterThan(2);
    expect(system.spawn({ edgeId: side.id })).toBeDefined();
  });

  it("checks connected descents for buses without excluding small cars or flatter bus routes", () => {
    const descent = road("slope", point(0, 0, 4.58), point(0, -25));
    const graph = streets([main, descent, ...avenue.slice(2)]);
    const routes = createThroughRoutes(graph, 3.1, undefined, () => true);
    expect(routes.permits(main, "forward", 0, "bus")).toBe(false);
    expect(routes.permits(descent, "forward", 0, "bus")).toBe(false);
    expect(routes.permits(main, "forward", 0, "hatchback")).toBe(true);
    expect(routes.permits(avenue[2]!, "forward", 0, "bus")).toBe(true);
  });

  it("probes both ends for abrupt deck steps, caching only until the road index changes", () => {
    let graph = streets(avenue);
    const height = vi.fn((x: number, z: number) => (x > 0 && z < 2 ? 0.55 : 0));
    const routes = createThroughRoutes(
      {
        ...graph,
        get edges() {
          return graph.edges;
        },
        outgoing: (id) => graph.outgoing(id),
      },
      3.1,
      undefined,
      () => true,
      height,
    );
    expect(routes.permits(main, "forward", 1, "taxi")).toBe(false);
    expect(routes.permits(main, "forward", 0, "taxi")).toBe(true);
    height.mockClear();
    expect(routes.permits(main, "forward", 1, "taxi")).toBe(false);
    expect(height).not.toHaveBeenCalled();
    graph = streets(avenue);
    height.mockReturnValue(0);
    expect(routes.permits(main, "forward", 1, "taxi")).toBe(true);
    expect(height).toHaveBeenCalled();
  });

  it("joins the usable lane before crossing a pair of short links", () => {
    const link = road("elbow", point(0, 0), point(2, 0));
    const short = road("short", point(2, 0), point(5, 0));
    const out = road("out", point(5, 0), point(60, 0));
    const graph = streets([main, link, short, out]);
    const routes = createThroughRoutes(
      graph,
      3.1,
      undefined,
      (points) => points.at(-1)!.x < 60 || points[0]!.z > 0,
    );
    const from = createLanePath(main, "forward", 0, 3.1);
    expect(routes.choices(from, main.to, [link], "hatchback").get(link)?.lane).toBe(1);
  });

  it("checks the diagonal across the inside corner as well as both straight lanes", () => {
    const exit = road("exit", point(0, 0), point(50, 0));
    const graph = streets([main, exit]);
    const routes = createThroughRoutes(
      graph,
      3.1,
      undefined,
      ([a, b]) => a!.x === b!.x || a!.z === b!.z || b!.z > 0,
    );
    const from = createLanePath(main, "forward", 0, 3.1);
    expect(routes.choices(from, main.to, [exit], "taxi").get(exit)?.lane).toBe(1);
    expect(routes.choices(from, main.to, [exit], "bus").size).toBe(0);
  });

  it("takes the wider exit when the long van cannot cut the inside corner", () => {
    const exit = road("exit", point(0, 0), point(-40, 0));
    const graph = streets([main, exit]);
    const routes = createThroughRoutes(
      graph,
      3.1,
      undefined,
      ([a, b]) => a!.x === b!.x || a!.z === b!.z,
    );
    const from = createLanePath(main, "forward", 0, 3.1);
    expect(routes.choices(from, main.to, [exit], "van").get(exit)?.lane).toBe(1);
  });

  it("brakes and steers a physical van before the node, clearing the opposite facade", async () => {
    const physics = await initRapier();
    const world = new physics.World({ x: 0, y: -9.81, z: 0 });
    const vehicles = createVehicleSystem({ world, physics });
    const clock = createFixtureClock();
    const approach = road("in", point(0, 32), point(0, 0), { lanes: 1 });
    const exit = road("out", point(0, 0), point(80, 0), { lanes: 1 });
    const system = createTrafficSystem({
      graph: streets([approach, exit]),
      vehicles,
      clock,
      config: { maxVehicles: 0 },
      laneOpen: () => true,
    });
    try {
      world.createCollider(physics.ColliderDesc.cuboid(100, 1, 100).setTranslation(0, -1, 0));
      const wall = world.createCollider(
        physics.ColliderDesc.cuboid(30, 2, 1).setTranslation(0, 2, -6),
      );
      world.step();
      const id = system.spawn({ edgeId: "in", type: "van" })!;
      const van = vehicles.get(id)!;
      let hit = false;
      let anticipated = false;
      let peakSpeed = 0;
      for (let i = 0; i < 60 * 10; i++) {
        clock.tick(1 / 60);
        system.update(1 / 60, point(0, 0));
        world.step();
        world.contactPairsWith(wall, (other) => {
          world.contactPair(other, wall, (manifold) => {
            hit ||= manifold.numContacts() > 0;
          });
        });
        const { position, speedMps } = van.state;
        peakSpeed = Math.max(peakSpeed, speedMps);
        if (position.z > 2 && van.pose.wheels[0]!.steering < -0.1 && speedMps < peakSpeed - 1)
          anticipated = true;
      }
      expect(anticipated).toBe(true);
      expect(hit).toBe(false);
      expect(van.state.position.x).toBeGreaterThan(20);
      expect(Math.abs(van.state.position.z)).toBeLessThan(1);
      expect(van.state.speedMps).toBeGreaterThan(5);
    } finally {
      system.dispose();
      vehicles.dispose();
      world.free();
    }
  });
});
