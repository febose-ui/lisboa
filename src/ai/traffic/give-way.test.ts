import { describe, expect, it } from "vitest";
import type { RoadEdge, Vec3 } from "../../contracts";
import { createFixtureClock, createFixtureRoadGraph, createTrafficFixture } from "./fixtures";
import { hazardReach } from "./reactions";
import { createTrafficSystem } from "./system";
import type { TrafficObstacle, TrafficSystemOptions } from "./types";

const STEP = 1 / 60;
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
function traffic(edges: RoadEdge[], options: Partial<TrafficSystemOptions> = {}) {
  const nodes = new Map<string, Vec3>();
  for (const edge of edges) {
    nodes.set(edge.from, edge.points[0]!);
    nodes.set(edge.to, edge.points.at(-1)!);
  }
  const { vehicles } = createTrafficFixture("straight");
  const clock = createFixtureClock({ hour: 18 });
  const system = createTrafficSystem({
    graph: createFixtureRoadGraph({
      nodes: Array.from(nodes, ([id, position]) => ({ id, position })),
      edges,
      junctions: [],
      trafficLights: [],
    }),
    vehicles,
    clock,
    ...options,
  });
  const run = (seconds: number, focus: Vec3, each = () => {}, seen: TrafficObstacle[] = []) => {
    for (let i = 0; i < seconds / STEP; i++) {
      clock.tick(STEP);
      system.update(STEP, focus, seen);
      each();
    }
  };
  return { system, vehicles, run };
}

describe("cars that meet where no junction is mapped", () => {
  it("lets one go first at a plain crossing", () => {
    const oneway = { oneway: "forward" as const, lanes: 1 };
    const { system, vehicles, run } = traffic(
      [
        road("south", point(0, 60), point(0, 0), oneway),
        road("north", point(0, 0), point(0, -60), oneway),
        road("west", point(-60, 0), point(60, 0.001), oneway),
      ],
      { config: { maxVehicles: 0 } },
    );
    const a = vehicles.get(system.spawn({ edgeId: "south", distanceM: 20 })!)!;
    const b = vehicles.get(system.spawn({ edgeId: "west", distanceM: 20 })!)!;
    let closest = Infinity;
    let crossed = 0;
    run(12, point(0, 0), () => {
      const [p, q] = [a.state.position, b.state.position];
      closest = Math.min(closest, Math.hypot(p.x - q.x, p.z - q.z));
      crossed = Math.max(crossed, Number(p.z < -8) + Number(q.x > 8));
    });
    expect(closest).toBeGreaterThan(2.6);
    expect(crossed).toBe(2);
  });
});

describe("motorway traffic", () => {
  const motorway = { class: "motorway" as const, speedKph: 120, oneway: "forward" as const };

  it("looks far enough ahead to stop from any speed", () => {
    for (const speed of [5, 14, 25, 34])
      expect(hazardReach(speed, 14)).toBeGreaterThan((speed * speed) / (2 * 4.1));
  });

  it("starts new cars at road speed and never just ahead of a faster one", () => {
    const launched: { id: string; pace: number }[] = [];
    const { system, vehicles, run } = traffic(
      [road("m", point(0, 400), point(0, -400), motorway)],
      {
        launch: (id, pace) => launched.push({ id, pace }),
        config: { maxVehicles: 12, spawnRadiusM: 300, despawnRadiusM: 390, spawnClearanceM: 34 },
      },
    );
    let count = 0;
    let tightest = Infinity;
    run(25, point(40, 0), () => {
      if (launched.length === count) return;
      count = launched.length;
      const { id, pace } = launched.at(-1)!;
      const at = vehicles.get(id)!.state.position;
      for (const { id: other, position, speedMps } of system.state.vehicles) {
        if (other === id || position.z < at.z) continue;
        const stop = Math.max(0, speedMps ** 2 - pace ** 2) / 6.8;
        tightest = Math.min(tightest, Math.hypot(position.x - at.x, position.z - at.z) - stop);
      }
    });
    expect(launched.length).toBeGreaterThan(3);
    expect(Math.min(...launched.map(({ pace }) => pace))).toBeGreaterThan(14);
    expect(tightest).toBeGreaterThan(8);
  });
});

describe("streets cut off from the nearest one", () => {
  it("still fills the rest of the neighbourhood", () => {
    const { system, run } = traffic(
      [
        road("yard", point(-4, 0), point(4, 0)),
        road("n", point(-90, -90), point(90, -90)),
        road("e", point(90, -90), point(90, 90)),
        road("s", point(90, 90), point(-90, 90)),
        road("w", point(-90, 90), point(-90, -90)),
      ],
      { config: { maxVehicles: 10, spawnClearanceM: 34, spawnRadiusM: 165 } },
    );
    run(5, point(0, 0));
    expect(system.state.activeCount).toBeGreaterThan(5);
  });
});
