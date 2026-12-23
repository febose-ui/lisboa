import { describe, expect, it } from "vitest";
import type { GameClock, RoadGraph, Vec2 } from "../../contracts";
import { createRoadGraph } from "../../world/roads";
import type { SignalAspect } from "./signals";
import { createTrafficSystem } from "./system";
import { createFixtureRoadGraph, createTrafficFixture, type TrafficFixtureKind } from "./fixtures";
import type { TrafficConfig, TrafficObstacle, TrafficState, TrafficSystem } from "./types";

const DT = 1 / 60;
const GRID_FOCUS: Vec2 = { x: 120, z: 120 };

function step(
  system: TrafficSystem,
  clock: GameClock,
  seconds: number,
  focus: Vec2,
  onStep?: (state: TrafficState) => void,
): void {
  const steps = Math.max(1, Math.round(seconds / DT));
  for (let index = 0; index < steps; index += 1) {
    clock.tick(DT);
    system.update(DT, focus);
    onStep?.(system.state);
  }
}

function fixtureSystem(
  kind: TrafficFixtureKind,
  options: { seed?: number; hour?: number; config?: Partial<TrafficConfig> } = {},
) {
  const fixture = createTrafficFixture(kind, { hour: options.hour ?? 8 });
  const system = createTrafficSystem({
    graph: fixture.graph,
    vehicles: fixture.vehicles,
    clock: fixture.clock,
    seed: options.seed ?? 1,
    config: options.config,
  });
  return { ...fixture, system };
}

function legalDirections(graph: RoadGraph, state: TrafficState): void {
  for (const vehicle of state.vehicles) {
    const edge = graph.edges.get(vehicle.edgeId);
    expect(edge, `missing edge ${vehicle.edgeId}`).toBeDefined();
    if (!edge) continue;
    if (vehicle.direction === "forward") expect(edge.oneway).not.toBe("reverse");
    else expect(edge.oneway).not.toBe("forward");
    expect(vehicle.lane).toBeGreaterThanOrEqual(0);
    expect(vehicle.lane).toBeLessThan(vehicle.laneCount);
    expect(Number.isFinite(vehicle.position.x)).toBe(true);
    expect(Number.isFinite(vehicle.position.z)).toBe(true);
  }
}

describe("traffic system traversal", () => {
  it("follows a one-way edge and never traverses against the serialized direction", () => {
    const { graph, system, clock } = fixtureSystem("grid", { seed: 7, config: { maxVehicles: 0 } });
    expect(graph.outgoing("grid:1:0").map((edge) => edge.id)).not.toContain("grid:h:0:0");
    expect(graph.outgoing("grid:0:0").map((edge) => edge.id)).toContain("grid:h:0:0");

    const id = system.spawn({
      edgeId: "grid:h:0:0",
      direction: "forward",
      distanceM: 40,
      type: "hatchback",
    });
    expect(id).toBeDefined();
    expect(system.spawn({ edgeId: "grid:h:0:0", direction: "reverse" })).toBeUndefined();
    expect(system.spawn({ edgeId: "grid:v:4:0", direction: "forward" })).toBeUndefined();
    expect(
      system.spawn({ edgeId: "grid:v:4:0", direction: "reverse", distanceM: 20 }),
    ).toBeDefined();

    step(system, clock, 6, { x: 40, z: 20 }, (state) => legalDirections(graph, state));
    const first = system.state.vehicles.find((vehicle) => vehicle.id === id);
    expect(first).toBeDefined();
    expect(first?.edgeId).not.toBe("grid:h:0:0");
  });

  it("holds its lane while traversing a straight edge", () => {
    const { system, clock } = fixtureSystem("straight", { seed: 3, config: { maxVehicles: 0 } });
    const id = system.spawn({
      edgeId: "straight:road",
      direction: "forward",
      lane: 0,
      distanceM: 10,
    });
    expect(id).toBeDefined();
    step(system, clock, 4, { x: 0, z: -50 });
    const vehicle = system.state.vehicles.find((candidate) => candidate.id === id);
    expect(vehicle?.edgeId).toBe("straight:road");
    expect(vehicle?.distanceM ?? 0).toBeGreaterThan(30);
    expect(vehicle?.position.x ?? 0).toBeGreaterThan(1);
    expect(vehicle?.position.x ?? 0).toBeLessThan(2.5);
    expect(vehicle?.position.z ?? 0).toBeLessThan(-10);
  });

  it("turns corners at walking-to-jogging pace and joins the next street", () => {
    const { system, clock } = fixtureSystem("grid", { seed: 7, config: { maxVehicles: 0 } });
    system.spawn({ edgeId: "grid:h:0:0", direction: "forward", distanceM: 10, type: "hatchback" });
    const speeds: number[] = [];
    const edges = new Set<string>();
    let last = "";
    step(system, clock, 45, { x: 60, z: 20 }, (state) => {
      const [car] = state.vehicles;
      if (!car) return;
      edges.add(car.edgeId);
      const turned =
        last !== "" && last !== car.edgeId && last.split(":")[1] !== car.edgeId.split(":")[1];
      if (turned) speeds.push(car.speedMps);
      last = car.edgeId;
    });
    expect(edges.size).toBeGreaterThan(3);
    expect(speeds.length).toBeGreaterThan(0);
    expect(Math.max(...speeds)).toBeLessThan(6);
  });

  it("stops for someone standing in the lane and drives on once they leave", () => {
    const fixture = createTrafficFixture("straight", { hour: 8 });
    let obstacles = [{ position: { x: 1.6, y: 0, z: -60 }, radiusM: 0.4 }];
    const system = createTrafficSystem({
      graph: fixture.graph,
      vehicles: fixture.vehicles,
      clock: fixture.clock,
      seed: 3,
      config: { maxVehicles: 0 },
      obstacles: () => obstacles,
    });
    system.spawn({ edgeId: "straight:road", direction: "forward", lane: 0, distanceM: 10 });
    step(system, fixture.clock, 14, { x: 0, z: -50 });
    const [waiting] = system.state.vehicles;
    expect(waiting?.waitReason).toBe("obstacle");
    expect(waiting?.speedMps).toBeLessThan(0.3);
    expect(waiting?.position.z).toBeGreaterThan(-60 + 2);
    const stoppedAt = waiting?.position.z ?? 0;
    // On a bridge overhead they are not in the way.
    obstacles = [{ position: { x: 1.6, y: 8, z: -60 }, radiusM: 0.4 }];
    step(system, fixture.clock, 4, { x: 0, z: -50 });
    expect(system.state.vehicles[0]?.position.z).toBeLessThan(stoppedAt - 10);
  });

  it("stops for people on foot in its lane, not beside it, and never waits for ever", () => {
    const fixture = createTrafficFixture("straight", { hour: 8 });
    let people = [{ position: { x: 5.2, y: 0, z: -60 }, radiusM: 0.45, person: true }];
    const system = createTrafficSystem({
      graph: fixture.graph,
      vehicles: fixture.vehicles,
      clock: fixture.clock,
      seed: 3,
      config: { maxVehicles: 0 },
      obstacles: () => people,
    });
    const drive = () => {
      const id = system.spawn({
        edgeId: "straight:road",
        direction: "forward",
        lane: 0,
        distanceM: 10,
      })!;
      return () => system.state.vehicles.find((car) => car.id === id)!;
    };
    // Someone on the pavement does not slow the car.
    let car = drive();
    let slowest = Infinity;
    step(system, fixture.clock, 6, { x: 0, z: -50 }, () => {
      if (car().distanceM > 25) slowest = Math.min(slowest, car().speedMps);
    });
    expect(car().position.z).toBeLessThan(-60);
    expect(slowest).toBeGreaterThan(4);
    system.remove(car().id);

    // Someone crossing does.
    people = [{ position: { x: 1.8, y: 0, z: -60 }, radiusM: 0.45, person: true }];
    car = drive();
    let waited = 0;
    step(system, fixture.clock, 9, { x: 0, z: -50 }, () => {
      if (car().waitReason === "person" && car().speedMps < 0.5) waited += DT;
    });
    expect(waited).toBeGreaterThan(2);
    expect(car().position.z).toBeGreaterThan(-60 + 2);
    // If they never move, the car creeps on instead of blocking the street.
    step(system, fixture.clock, 12, { x: 0, z: -50 });
    expect(car().position.z).toBeLessThan(-60);
  });

  it("slows for someone about to step into the lane without stopping", () => {
    const fixture = createTrafficFixture("straight", { hour: 8 });
    // Lane centre is x = 1.55; this person stands 2.2 m to the side, at the lane edge.
    const people = [{ position: { x: 3.75, y: 0, z: -80 }, radiusM: 0.45, person: true }];
    const system = createTrafficSystem({
      graph: fixture.graph,
      vehicles: fixture.vehicles,
      clock: fixture.clock,
      seed: 3,
      config: { maxVehicles: 0 },
      obstacles: () => people,
    });
    const id = system.spawn({
      edgeId: "straight:road",
      direction: "forward",
      lane: 0,
      distanceM: 10,
    })!;
    let slowest = Number.POSITIVE_INFINITY;
    step(system, fixture.clock, 16, { x: 0, z: -50 }, () => {
      const car = system.state.vehicles.find((vehicle) => vehicle.id === id);
      if (!car) return;
      if (Math.abs(car.position.z + 80) < 12) slowest = Math.min(slowest, car.speedMps);
    });
    const car = system.state.vehicles.find((vehicle) => vehicle.id === id);
    expect(car?.position.z).toBeLessThan(-80);
    expect(slowest).toBeLessThan(5);
    expect(slowest).toBeGreaterThan(2);
  });

  it("gives way to a tram on its route and drives on once it clears", () => {
    const fixture = createTrafficFixture("straight", { hour: 8 });
    let transit: TrafficObstacle[] = [
      { position: { x: 1.55, y: 0, z: -70 }, radiusM: 1.42, transit: true },
      { position: { x: 1.55, y: 0, z: -76 }, radiusM: 1.42, transit: true },
      { position: { x: 1.55, y: 0, z: -82 }, radiusM: 1.42, transit: true },
    ];
    const system = createTrafficSystem({
      graph: fixture.graph,
      vehicles: fixture.vehicles,
      clock: fixture.clock,
      seed: 3,
      config: { maxVehicles: 0 },
      obstacles: () => transit,
    });
    const id = system.spawn({
      edgeId: "straight:road",
      direction: "forward",
      lane: 0,
      distanceM: 10,
    })!;
    const find = () => system.state.vehicles.find((car) => car.id === id);
    let waited = 0;
    step(system, fixture.clock, 10, { x: 0, z: -50 }, () => {
      if (find()?.waitReason === "transit" && (find()?.speedMps ?? 9) < 0.5) waited += DT;
    });
    const waiting = find();
    expect(waited).toBeGreaterThan(1);
    expect(waiting?.waitReason).toBe("transit");
    expect(waiting?.speedMps).toBeLessThan(0.3);
    expect(waiting?.position.z).toBeGreaterThan(-70 + 4);

    // A tram on the other side of the street does not block this lane.
    transit = [{ position: { x: 8, y: 0, z: -70 }, radiusM: 1.42, transit: true }];
    const stoppedAt = waiting?.position.z ?? 0;
    step(system, fixture.clock, 3, { x: 0, z: -50 });
    expect(find()?.position.z).toBeLessThan(stoppedAt - 2);

    transit = [];
    step(system, fixture.clock, 8, { x: 0, z: -50 });
    expect(find()?.position.z ?? 0).toBeLessThan(-82);
  });

  it("does not wait for ever behind a tram that never moves", () => {
    const fixture = createTrafficFixture("straight", { hour: 8 });
    const transit: TrafficObstacle[] = [
      { position: { x: 1.55, y: 0, z: -50 }, radiusM: 1.42, transit: true },
    ];
    const system = createTrafficSystem({
      graph: fixture.graph,
      vehicles: fixture.vehicles,
      clock: fixture.clock,
      seed: 3,
      config: { maxVehicles: 0 },
      obstacles: () => transit,
    });
    const id = system.spawn({
      edgeId: "straight:road",
      direction: "forward",
      lane: 0,
      distanceM: 10,
    })!;
    step(system, fixture.clock, 12, { x: 0, z: -50 });
    expect(system.state.vehicles.find((car) => car.id === id)?.position.z ?? 0).toBeGreaterThan(
      -50 + 4,
    );
    step(system, fixture.clock, 16, { x: 0, z: -50 });
    expect(system.state.vehicles.find((car) => car.id === id)?.position.z ?? 0).toBeLessThan(-50);
  });

  it("keeps a safe following gap behind a slower leader", () => {
    const { system, clock } = fixtureSystem("straight", { seed: 5, config: { maxVehicles: 0 } });
    const leaderId = system.spawn({
      edgeId: "straight:road",
      direction: "forward",
      lane: 0,
      distanceM: 120,
      type: "bus",
    });
    const followerId = system.spawn({
      edgeId: "straight:road",
      direction: "forward",
      lane: 0,
      distanceM: 60,
      type: "motorbike",
    });
    expect(leaderId).toBeDefined();
    expect(followerId).toBeDefined();

    let minGap = Number.POSITIVE_INFINITY;
    step(system, clock, 15, { x: 0, z: -100 }, (state) => {
      const leader = state.vehicles.find((vehicle) => vehicle.id === leaderId);
      const follower = state.vehicles.find((vehicle) => vehicle.id === followerId);
      if (!leader || !follower) return;
      const gap = leader.distanceM - follower.distanceM - (12 + 2.1) / 2;
      minGap = Math.min(minGap, gap);
      expect(follower.distanceM).toBeLessThan(leader.distanceM);
    });
    expect(minGap).toBeGreaterThan(0.5);
    expect(minGap).toBeLessThan(20);
  });
});

describe("traffic system right of way", () => {
  it("stops at a red light and proceeds on the next green", () => {
    const { system, clock } = fixtureSystem("cross", { seed: 9, config: { maxVehicles: 0 } });
    const id = system.spawn({ edgeId: "cross:n", direction: "forward", distanceM: 20 });
    expect(id).toBeDefined();

    step(system, clock, 5, { x: 0, z: 0 });
    let vehicle = system.state.vehicles.find((candidate) => candidate.id === id);
    expect(vehicle?.edgeId).toBe("cross:n");
    expect(vehicle?.waitReason).toBe("signal");
    expect(vehicle?.speedMps ?? 99).toBeLessThan(0.6);
    expect(vehicle?.remainingM ?? 0).toBeGreaterThan(0.2);
    expect(vehicle?.remainingM ?? 99).toBeLessThan(10);
    expect(system.state.activeCount).toBe(1);

    clock.tick(9);
    step(system, clock, 3, { x: 0, z: 0 });
    vehicle = system.state.vehicles.find((candidate) => candidate.id === id);
    expect(vehicle?.waitReason).not.toBe("signal");
    expect(vehicle?.edgeId !== "cross:n" || (vehicle?.remainingM ?? 99) < 0.5).toBe(true);
  });

  it("still stops at a red light with a pedestrian at the kerb and a tram behind", () => {
    const fixture = createTrafficFixture("cross", { hour: 8 });
    const obstacles: TrafficObstacle[] = [
      { position: { x: -3.8, y: 0, z: -20 }, radiusM: 0.45, person: true },
      { position: { x: -1.55, y: 0, z: -35 }, radiusM: 1.42, transit: true },
    ];
    const system = createTrafficSystem({
      graph: fixture.graph,
      vehicles: fixture.vehicles,
      clock: fixture.clock,
      seed: 9,
      config: { maxVehicles: 0 },
      obstacles: () => obstacles,
    });
    const id = system.spawn({ edgeId: "cross:n", direction: "forward", distanceM: 20 })!;
    step(system, fixture.clock, 5, { x: 0, z: 0 });
    let car = system.state.vehicles.find((vehicle) => vehicle.id === id);
    expect(car?.edgeId).toBe("cross:n");
    expect(car?.waitReason).toBe("signal");
    expect(car?.speedMps ?? 99).toBeLessThan(0.6);
    expect(car?.remainingM ?? 0).toBeGreaterThan(0.2);
    expect(car?.remainingM ?? 99).toBeLessThan(10);

    obstacles.length = 0;
    fixture.clock.tick(9);
    step(system, fixture.clock, 3, { x: 0, z: 0 });
    car = system.state.vehicles.find((vehicle) => vehicle.id === id);
    expect(car?.waitReason).not.toBe("signal");
    expect(car?.edgeId !== "cross:n" || (car?.remainingM ?? 99) < 0.5).toBe(true);
  });

  it("sees a red light and the queue behind it across short street pieces", () => {
    const pieces = Array.from({ length: 14 }, (_, index) => ({
      id: `piece:${index}`,
      from: `n${index}`,
      to: `n${index + 1}`,
      points: [
        { x: 0, y: 0, z: -index * 9 },
        { x: 0, y: 0, z: -(index + 1) * 9 },
      ],
      class: "secondary" as const,
      lanes: 1,
      oneway: "forward" as const,
      speedKph: 50,
      layer: 0,
      bridge: false,
      tunnel: false,
    }));
    const nodes = Array.from({ length: 15 }, (_, index) => ({
      id: `n${index}`,
      position: { x: 0, y: 0, z: -index * 9 },
    }));
    const { vehicles, clock } = createTrafficFixture("straight", { hour: 8 });
    let aspect: SignalAspect = "red";
    const system = createTrafficSystem({
      graph: createRoadGraph({ nodes, edges: pieces, junctions: [], trafficLights: [] }),
      vehicles,
      clock,
      seed: 2,
      config: { maxVehicles: 0 },
      signalAt: (edge) => (edge.id === "piece:9" ? { aspect, setbackM: 0 } : undefined),
    });
    const first = system.spawn({ edgeId: "piece:2", distanceM: 4 })!;
    const second = system.spawn({ edgeId: "piece:0", distanceM: 4 })!;
    const find = (id: string) => system.state.vehicles.find((car) => car.id === id);
    step(system, clock, 14, { x: 0, z: -60 });
    // The stop line is at z = -90. The nose waits behind it.
    expect(find(first)?.waitReason).toBe("signal");
    expect(find(first)?.position.z).toBeGreaterThan(-90 + 2);
    expect(find(first)?.position.z).toBeLessThan(-90 + 7);
    expect(find(second)?.speedMps).toBeLessThan(0.3);
    expect(find(second)!.position.z - find(first)!.position.z).toBeGreaterThan(4.4);
    aspect = "green";
    step(system, clock, 5, { x: 0, z: -60 });
    expect(find(first)?.position.z ?? -999).toBeLessThan(-95);
  });

  it("yields to traffic already circulating on a roundabout", () => {
    const { system, clock } = fixtureSystem("roundabout", { seed: 13, config: { maxVehicles: 0 } });
    const ringId = system.spawn({
      edgeId: "ra:ring:0",
      direction: "forward",
      distanceM: 20,
      type: "hatchback",
    });
    const approachId = system.spawn({
      edgeId: "ra:arm:1",
      direction: "forward",
      distanceM: 12,
      type: "hatchback",
    });
    expect(ringId).toBeDefined();
    expect(approachId).toBeDefined();

    step(system, clock, 4, { x: 0, z: 0 });
    let approach = system.state.vehicles.find((vehicle) => vehicle.id === approachId);
    expect(approach?.edgeId).toBe("ra:arm:1");
    expect(approach?.waitReason).toBe("roundabout");
    expect(approach?.remainingM ?? 0).toBeGreaterThan(0.5);

    expect(system.remove(ringId ?? "")).toBe(true);
    step(system, clock, 6, { x: 0, z: 0 });
    approach = system.state.vehicles.find((vehicle) => vehicle.id === approachId);
    expect(approach?.edgeId === "ra:arm:1" && (approach?.remainingM ?? 99) > 1).toBe(false);
  });
});

describe("traffic density and lifecycle", () => {
  it("scales the population with the shared clock and stays within bounds", () => {
    const { system, clock } = fixtureSystem("grid", {
      seed: 11,
      hour: 3,
      config: { maxVehicles: 36 },
    });
    step(system, clock, 8, GRID_FOCUS);
    const night = system.state.activeCount;
    expect(night).toBeGreaterThan(0);
    expect(night).toBeLessThanOrEqual(8);

    clock.setTimeOfDay(8);
    step(system, clock, 12, GRID_FOCUS);
    const morning = system.state.activeCount;
    expect(morning).toBeGreaterThan(night + 5);
    expect(morning).toBeLessThanOrEqual(36);
    expect(system.state.targetCount).toBeGreaterThanOrEqual(morning - 1);

    clock.setTimeOfDay(18);
    step(system, clock, 10, GRID_FOCUS);
    expect(system.state.activeCount).toBeLessThanOrEqual(36);
    expect(system.state.activeCount).toBeGreaterThanOrEqual(morning - 2);
    expect(system.state.density).toBeGreaterThan(0.99);
  });

  it("despawns far from a moved focus and respawns near it", () => {
    const fixture = fixtureSystem("grid", {
      seed: 17,
      hour: 18,
      config: { maxVehicles: 12 },
    });
    const { system, clock, vehicles } = fixture;
    step(system, clock, 10, GRID_FOCUS);
    expect(system.state.activeCount).toBeGreaterThan(5);
    expect(vehicles.size).toBe(system.state.activeCount);

    step(system, clock, 4, { x: 5000, z: 5000 });
    expect(system.state.activeCount).toBe(0);
    expect(vehicles.size).toBe(0);

    step(system, clock, 10, GRID_FOCUS, (state) => {
      expect(state.activeCount).toBeLessThanOrEqual(12);
      for (const vehicle of state.vehicles) {
        expect(
          Math.hypot(vehicle.position.x - GRID_FOCUS.x, vehicle.position.z - GRID_FOCUS.z),
        ).toBeLessThanOrEqual(281);
      }
    });
    expect(system.state.activeCount).toBeGreaterThan(0);
    expect(vehicles.size).toBe(system.state.activeCount);
  });

  it("is deterministic for a seed and diverges across seeds", () => {
    const run = (seed: number): string => {
      const { system, clock } = fixtureSystem("grid", {
        seed,
        config: { maxVehicles: 18 },
      });
      step(system, clock, 5, GRID_FOCUS);
      return JSON.stringify(system.state.vehicles);
    };
    const first = run(1234);
    const second = run(1234);
    const other = run(99);
    expect(first).toBe(second);
    expect(first).not.toBe(other);
  });

  it("releases every owned vehicle on dispose and ignores later updates", () => {
    const { system, clock, vehicles } = fixtureSystem("grid", {
      seed: 21,
      config: { maxVehicles: 10 },
    });
    step(system, clock, 4, GRID_FOCUS);
    expect(system.state.activeCount).toBeGreaterThan(0);
    expect(vehicles.stepCount).toBeGreaterThan(0);
    expect(system.remove("not-owned")).toBe(false);

    system.dispose();
    expect(system.state.activeCount).toBe(0);
    expect(vehicles.size).toBe(0);
    const report = system.update(DT, GRID_FOCUS);
    expect(report.spawned).toBe(0);
    expect(report.activeCount).toBe(0);
    system.dispose();
  });
});

describe("traffic signal lookahead", () => {
  it("brakes ahead for a red signal at the end of short street pieces", () => {
    const nodes = Array.from({ length: 11 }, (_, index) => ({
      id: `n${index}`,
      position: { x: 0, y: 0, z: -9 * index },
    }));
    const edges = Array.from({ length: 10 }, (_, index) => ({
      id: `p${index}`,
      from: `n${index}`,
      to: `n${index + 1}`,
      points: [
        { x: 0, y: 0, z: -9 * index },
        { x: 0, y: 0, z: -9 * (index + 1) },
      ],
      class: "secondary" as const,
      lanes: 2,
      oneway: "forward" as const,
      speedKph: 50,
      layer: 0,
      bridge: false,
      tunnel: false,
    }));
    const graph = createFixtureRoadGraph({
      nodes,
      edges,
      junctions: [
        {
          id: "j:end",
          nodeIds: ["n10"],
          kind: "intersection",
          trafficLightIds: ["tl:green", "tl:red"],
        },
      ],
      trafficLights: [
        { id: "tl:green", nodeId: "n10", controlledEdgeIds: ["unused"] },
        { id: "tl:red", nodeId: "n10", controlledEdgeIds: ["p9"] },
      ],
    });
    const fixture = createTrafficFixture("grid", { hour: 8 });
    const system = createTrafficSystem({
      graph,
      vehicles: fixture.vehicles,
      clock: fixture.clock,
      seed: 1,
      config: { maxVehicles: 0 },
    });
    const id = system.spawn({
      edgeId: "p0",
      direction: "forward",
      distanceM: 0,
      type: "motorbike",
    });
    expect(id).toBeDefined();
    let crossed = false;
    for (let tick = 0; tick < 11 / DT; tick += 1) {
      fixture.clock.tick(DT);
      system.update(DT, { x: 0, z: -45 });
      const vehicle = system.state.vehicles.find((candidate) => candidate.id === id);
      if (vehicle && vehicle.position.z <= -89.5) {
        crossed = true;
        break;
      }
    }
    expect(crossed).toBe(false);
    system.dispose();
  });
});

describe("traffic update scheduling", () => {
  it("reuses spawn candidates between updates and refreshes them when the focus moves", () => {
    const fixture = createTrafficFixture("grid", { hour: 18 });
    let nearestCalls = 0;
    const graph: RoadGraph = {
      ...fixture.graph,
      nearestNode: (point, distance) => {
        nearestCalls += 1;
        return fixture.graph.nearestNode(point, distance);
      },
    };
    const system = createTrafficSystem({
      graph,
      vehicles: fixture.vehicles,
      clock: fixture.clock,
      seed: 5,
      config: { maxVehicles: 200, spawnsPerUpdate: 1 },
    });
    step(system, fixture.clock, 0.05, GRID_FOCUS);
    const first = nearestCalls;
    expect(first).toBeGreaterThan(0);
    step(system, fixture.clock, 0.1, GRID_FOCUS);
    expect(nearestCalls).toBe(first);
    step(system, fixture.clock, 0.05, { x: GRID_FOCUS.x + 40, z: GRID_FOCUS.z });
    expect(nearestCalls).toBeGreaterThan(first);
  });

  it("rebuilds the state snapshot after each update", () => {
    const { system, clock } = fixtureSystem("grid", { seed: 9, config: { maxVehicles: 8 } });
    step(system, clock, 2, GRID_FOCUS);
    const first = system.state.vehicles;
    expect(system.state.vehicles).toBe(first);
    system.update(DT, GRID_FOCUS);
    expect(system.state.vehicles).not.toBe(first);
  });
});

describe("traffic spawn lifecycle", () => {
  it("can spawn on a long edge whose middle is inside the spawn clearance", () => {
    const fixture = createTrafficFixture("straight", { hour: 18 });
    const system = createTrafficSystem({
      graph: fixture.graph,
      vehicles: fixture.vehicles,
      clock: fixture.clock,
      seed: 1,
      config: { maxVehicles: 10 },
    });
    step(system, fixture.clock, 10, { x: 0, z: -200 });
    expect(system.state.activeCount).toBeGreaterThan(0);
    system.dispose();
  });

  it("spawns from an edge that only enters the nearest node one way", () => {
    const fixture = createTrafficFixture("grid", { hour: 18 });
    const graph = createFixtureRoadGraph({
      nodes: [
        { id: "oneway:a", position: { x: 0, y: 0, z: 0 } },
        { id: "oneway:b", position: { x: 0, y: 0, z: -400 } },
      ],
      edges: [
        {
          id: "oneway:road",
          from: "oneway:a",
          to: "oneway:b",
          points: [
            { x: 0, y: 0, z: 0 },
            { x: 0, y: 0, z: -400 },
          ],
          class: "secondary",
          lanes: 2,
          oneway: "forward",
          speedKph: 50,
          layer: 0,
          bridge: false,
          tunnel: false,
        },
      ],
      junctions: [],
      trafficLights: [],
    });
    const system = createTrafficSystem({
      graph,
      vehicles: fixture.vehicles,
      clock: fixture.clock,
      seed: 1,
      config: { maxVehicles: 10 },
    });
    step(system, fixture.clock, 10, { x: 60, z: -350 });
    expect(system.state.activeCount).toBeGreaterThan(0);
    system.dispose();
  });

  it("does not recycle an explicit vehicle under a zero density target", () => {
    const { system, clock } = fixtureSystem("cross", { seed: 2, config: { maxVehicles: 0 } });
    const id = system.spawn({ edgeId: "cross:w", direction: "forward", distanceM: 10 });
    expect(id).toBeDefined();
    step(system, clock, 3, { x: 0, z: 0 });
    expect(system.state.activeCount).toBe(1);
    expect(system.remove(id ?? "")).toBe(true);
    expect(system.state.activeCount).toBe(0);
  });
});
