import { describe, expect, it } from "vitest";
import type { RoadEdge, Vec2 } from "../../contracts";
import { createFixtureRoadGraph, createTrafficFixture, type TrafficFixtureKind } from "./fixtures";
import { createSeededRandom, createTrafficSystem } from "./system";
import type { TrafficConfig, TrafficObstacle } from "./types";

const DT = 1 / 60;

function drive(
  graphOrKind: TrafficFixtureKind | Parameters<typeof createFixtureRoadGraph>[0],
  config: Partial<TrafficConfig> = { maxVehicles: 0 },
  seed = 3,
  hour = 8,
) {
  const named = typeof graphOrKind === "string";
  const fixture = createTrafficFixture(named ? graphOrKind : "straight", { hour });
  const system = createTrafficSystem({
    graph: named ? fixture.graph : createFixtureRoadGraph(graphOrKind),
    vehicles: fixture.vehicles,
    clock: fixture.clock,
    seed,
    config,
  });
  return {
    system,
    run(
      seconds: number,
      focus: Vec2,
      obstacles: readonly TrafficObstacle[] = [],
      each?: () => void,
    ) {
      for (let t = 0; t < seconds; t += DT) {
        fixture.clock.tick(DT);
        system.update(DT, focus, obstacles);
        each?.();
      }
    },
    car: (id: string) => system.state.vehicles.find((vehicle) => vehicle.id === id)!,
  };
}

const still = { x: 0, y: 0, z: 0 };
const person = (x: number, z: number): TrafficObstacle => ({
  kind: "pedestrian",
  position: { x, y: 0, z },
  velocity: still,
  halfLength: 0.35,
  halfWidth: 0.35,
});
const tram = (x: number, z: number, heading = 0): TrafficObstacle => ({
  kind: "tram",
  position: { x, y: 0, z },
  velocity: still,
  halfLength: 4.3,
  halfWidth: 1.12,
  heading,
});
/** Lane 0 of the straight road runs north along x = 1.55. */
const onStraight = { edgeId: "straight:road", direction: "forward", lane: 0 } as const;
const middle = { x: 0, z: -50 };

describe("giving way in the street", () => {
  it("stops for someone in the lane, ignores the pavement and never waits for ever", () => {
    const { system, run, car } = drive("straight");
    const id = system.spawn({ ...onStraight, distanceM: 10 })!;
    let slowest = Infinity;
    run(6, middle, [person(6.4, -60)], () => {
      if (car(id).distanceM > 25) slowest = Math.min(slowest, car(id).speedMps);
    });
    expect(slowest).toBeGreaterThan(5);
    system.remove(id);

    const second = system.spawn({ ...onStraight, distanceM: 10 })!;
    let waited = 0;
    run(9, middle, [person(1.8, -60)], () => {
      if (car(second).speedMps < 0.5) waited += DT;
    });
    expect(waited).toBeGreaterThan(2);
    expect(car(second).position.z).toBeGreaterThan(-58);
    // Someone who stays put is nudged past at walking pace.
    run(14, middle, [person(1.8, -60)]);
    expect(car(second).position.z).toBeLessThan(-60);
  });

  it("slows for someone at the kerb who may step out, without stopping", () => {
    const { system, run, car } = drive("straight");
    const id = system.spawn({ ...onStraight, distanceM: 10 })!;
    let slowest = Infinity;
    run(16, middle, [person(3.75, -80)], () => {
      if (Math.abs(car(id).position.z + 80) < 12) slowest = Math.min(slowest, car(id).speedMps);
    });
    expect(car(id).position.z).toBeLessThan(-80);
    expect(slowest).toBeLessThan(5);
    expect(slowest).toBeGreaterThan(2);
  });

  it("waits behind a tram for as long as it stands, and passes one on the other track", () => {
    const { system, run, car } = drive("straight");
    const id = system.spawn({ ...onStraight, distanceM: 10 })!;
    // Longer than a tram stands at a terminus.
    run(35, middle, [tram(1.55, -76)]);
    expect(car(id).speedMps).toBeLessThan(0.3);
    expect(car(id).position.z).toBeGreaterThan(-70);
    run(5, middle, [tram(8, -76)]);
    expect(car(id).position.z).toBeLessThan(-76);
  });

  it("never creeps into the player or a parked car", () => {
    for (const kind of ["player", "parked"] as const) {
      const { system, run, car } = drive("straight");
      const id = system.spawn({ ...onStraight, distanceM: 10 })!;
      run(22, middle, [{ ...tram(1.55, -60), kind }]);
      expect(car(id).position.z).toBeGreaterThan(-54);
    }
  });
});

/** Streets come out of the tile pipeline in pieces a few metres long. */
function pieces(count: number, bend = count): Parameters<typeof createFixtureRoadGraph>[0] {
  const at = (index: number) => ({
    x: 9 * Math.max(0, index - bend),
    y: 0,
    z: -9 * Math.min(index, bend),
  });
  return {
    nodes: Array.from({ length: count + 1 }, (_, i) => ({ id: `n${i}`, position: at(i) })),
    edges: Array.from({ length: count }, (_, i) => ({
      id: `p${i}`,
      from: `n${i}`,
      to: `n${i + 1}`,
      points: [at(i), at(i + 1)],
      class: "secondary" as const,
      lanes: 1,
      oneway: "forward" as const,
      speedKph: 50,
      layer: 0,
      bridge: false,
      tunnel: false,
    })),
    junctions: [
      { id: "j", nodeIds: [`n${count}`], kind: "intersection", trafficLightIds: ["go", "stop"] },
    ],
    trafficLights: [
      { id: "go", nodeId: `n${count}`, controlledEdgeIds: ["unused"] },
      { id: "stop", nodeId: `n${count}`, controlledEdgeIds: [`p${count - 1}`] },
    ],
  };
}

describe("looking past the end of a short street piece", () => {
  it("brakes in time for a red light several pieces ahead", () => {
    const { system, run, car } = drive(pieces(10), { maxVehicles: 0 }, 1);
    const id = system.spawn({ edgeId: "p0", type: "motorbike" })!;
    run(11, { x: 0, z: -45 }, [], () => expect(car(id).position.z).toBeGreaterThan(-89.5));
    expect(car(id).waitReason).toBe("signal");
  });

  it("queues behind a car that stands on the next piece", () => {
    const { system, run, car } = drive(pieces(10), { maxVehicles: 0 }, 1);
    const first = system.spawn({ edgeId: "p5" })!;
    const second = system.spawn({ edgeId: "p0" })!;
    let closest = Infinity;
    run(12, { x: 0, z: -45 }, [], () => {
      const [a, b] = [car(first), car(second)];
      closest = Math.min(
        closest,
        Math.hypot(a.position.x - b.position.x, a.position.z - b.position.z),
      );
    });
    expect(closest).toBeGreaterThan(4.2);
  });

  it("sees a tram round the corner, and none straight on past the turn", () => {
    const corner = pieces(12, 6);
    const around = drive(corner, { maxVehicles: 0 }, 1);
    const id = around.system.spawn({ edgeId: "p1" })!;
    // The street turns east at z = -54.
    around.run(9, { x: 0, z: -45 }, [tram(24, -54, Math.PI / 2)]);
    expect(around.car(id).speedMps).toBeLessThan(0.3);
    expect(around.car(id).position.x).toBeLessThan(18.5);
    const past = drive(corner, { maxVehicles: 0 }, 1);
    const free = past.system.spawn({ edgeId: "p1" })!;
    past.run(9, { x: 0, z: -45 }, [tram(0, -72)]);
    expect(past.car(free).position.x).toBeGreaterThan(20);
  });
});

describe("filling the streets", () => {
  const spawning = { maxVehicles: 10 };
  it("uses a long street that passes the player", () => {
    const { system, run } = drive("straight", spawning, 1, 18);
    run(4, { x: 0, z: -200 });
    expect(system.state.activeCount).toBeGreaterThan(0);
  });

  it("finds a one-way street that only enters the nearest node", () => {
    const road = { ...pieces(1).edges[0]!, id: "in", points: [still, { x: 0, y: 0, z: -400 }] };
    const { system, run } = drive(
      {
        nodes: [
          { id: "n0", position: still },
          { id: "n1", position: { x: 0, y: 0, z: -400 } },
        ],
        edges: [road as RoadEdge],
        junctions: [],
        trafficLights: [],
      },
      spawning,
      1,
      18,
    );
    run(4, { x: 60, z: -350 });
    expect(system.state.activeCount).toBeGreaterThan(0);
  });

  it("keeps seeds 0 and 1 apart and matches mulberry32", () => {
    const zero = createSeededRandom(0);
    expect([zero(), zero(), zero()]).toEqual([
      0.2645847375970334, 0.5636422582902014, 0.4631680033635348,
    ]);
    expect(createSeededRandom(1)()).toBe(0.5305187217891216);
  });

  it("builds the vehicle snapshots once per update", () => {
    const { system, run } = drive("grid", spawning, 1, 18);
    run(2, { x: 120, z: 120 });
    const before = system.state.vehicles;
    expect(system.state.vehicles).toBe(before);
    run(DT, { x: 120, z: 120 });
    expect(system.state.vehicles).not.toBe(before);
  });
});
