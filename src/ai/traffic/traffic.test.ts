import { describe, expect, it } from "vitest";
import type { GameClock, RoadGraph, Vec2 } from "../../contracts";
import { createTrafficSystem } from "./system";
import { createFixtureRoadGraph, createTrafficFixture, type TrafficFixtureKind } from "./fixtures";
import type { TrafficConfig, TrafficState, TrafficSystem } from "./types";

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
  it("releases a claimed vehicle without deleting or rerouting its body", () => {
    const { system, vehicles, clock } = fixtureSystem("straight", { config: { maxVehicles: 0 } });
    const id = system.spawn({ edgeId: "straight:road", type: "taxi", distanceM: 15 })!;
    const taxi = vehicles.get(id)!;
    expect(taxi.enter("player")).toBe(true);
    expect(system.release(id)).toBe(true);
    expect(system.release(id)).toBe(false);
    step(system, clock, 1, { x: 700, z: 700 });
    expect(vehicles.get(id)).toBe(taxi);
    expect(taxi.state.driverId).toBe("player");
    expect(system.state.vehicles).toHaveLength(0);
    taxi.exit("player");
    system.dispose();
    expect(vehicles.get(id)).toBe(taxi);
  });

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

  it("hands over near an intersection instead of orbiting the exact node", () => {
    const { system, vehicles, clock } = fixtureSystem("grid", {
      seed: 7,
      config: { maxVehicles: 0 },
    });
    const id = system.spawn({
      edgeId: "grid:h:0:1",
      direction: "forward",
      lane: 0,
      distanceM: 55,
      type: "hatchback",
    })!;
    const vehicle = vehicles.get(id)!;
    Object.assign(vehicle.state, { position: { x: 59.1, y: 0, z: vehicle.state.position.z } });

    step(system, clock, 0.2, { x: 60, z: 60 });
    expect(system.state.vehicles.find((entry) => entry.id === id)?.edgeId).not.toBe("grid:h:0:1");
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

describe("police pursuit control", () => {
  it("pulls up behind a slow suspect on the same lane instead of driving through them", () => {
    const { system, clock } = fixtureSystem("straight", { config: { maxVehicles: 0 } });
    const id = system.spawn({
      edgeId: "straight:road",
      direction: "forward",
      lane: 0,
      distanceM: 10,
      type: "police",
    })!;
    const start = system.state.vehicles.find((vehicle) => vehicle.id === id)!;
    const suspect = { x: start.position.x, z: -85 };
    system.setPoliceOrder(id, {
      mode: "pursuit",
      position: suspect,
      suspectSpeedMps: 0,
    });

    step(system, clock, 7, { x: 0, z: -60 });
    const unit = system.state.vehicles.find((vehicle) => vehicle.id === id)!;
    expect(unit.position.z).toBeGreaterThan(suspect.z);
    expect(unit.position.z).toBeLessThan(-64);
    expect(Math.hypot(unit.position.x - suspect.x, unit.position.z - suspect.z)).toBeGreaterThan(3);
    expect(unit.speedMps).toBeLessThan(4);
  });

  it("contraflows cautiously on a one-way street only during an emergency response", () => {
    const fixture = createTrafficFixture("straight", { hour: 8 });
    const graph = createFixtureRoadGraph({
      ...fixture.data,
      edges: fixture.data.edges.map((edge) => ({ ...edge, oneway: "forward" as const })),
    });
    const system = createTrafficSystem({
      graph,
      vehicles: fixture.vehicles,
      clock: fixture.clock,
      seed: 7,
      config: { maxVehicles: 0 },
    });
    const id = system.spawn({
      edgeId: "straight:road",
      direction: "forward",
      lane: 0,
      distanceM: 392,
      type: "police",
    })!;
    system.setPoliceOrder(id, {
      mode: "search",
      position: { x: 0, z: -20 },
      suspectSpeedMps: 0,
    });

    step(system, fixture.clock, 3, { x: 0, z: -380 });
    const unit = system.state.vehicles.find((vehicle) => vehicle.id === id);
    expect(unit?.edgeId).toBe("straight:road");
    expect(unit?.direction).toBe("reverse");
    expect(unit?.targetSpeedMps).toBeLessThanOrEqual(5.7);
  });

  it("uses a pedestrian street at walking pace only while responding", () => {
    const makeSystem = () => {
      const fixture = createTrafficFixture("grid", { hour: 8 });
      const graph = createFixtureRoadGraph({
        ...fixture.data,
        edges: fixture.data.edges.map((edge) =>
          edge.id === "grid:v:1:1"
            ? { ...edge, class: "pedestrian" as const, lanes: 0, speedKph: 0 }
            : edge,
        ),
      });
      return {
        ...fixture,
        system: createTrafficSystem({
          graph,
          vehicles: fixture.vehicles,
          clock: fixture.clock,
          seed: 31,
          config: { maxVehicles: 0 },
        }),
      };
    };

    const policeRun = makeSystem();
    const police = policeRun.system.spawn({
      edgeId: "grid:h:0:1",
      direction: "forward",
      lane: 0,
      distanceM: 52,
      type: "police",
    })!;
    policeRun.system.setPoliceOrder(police, {
      mode: "search",
      position: { x: 60, z: 70 },
      suspectSpeedMps: 0,
    });
    step(policeRun.system, policeRun.clock, 4.5, { x: 60, z: 60 });
    const unit = policeRun.system.state.vehicles.find((vehicle) => vehicle.id === police);
    expect(unit?.edgeId).toBe("grid:v:1:1");
    expect(unit?.targetSpeedMps).toBeLessThanOrEqual(5.3);

    const civilianRun = makeSystem();
    const civilian = civilianRun.system.spawn({
      edgeId: "grid:h:0:1",
      direction: "forward",
      lane: 0,
      distanceM: 52,
      type: "hatchback",
    })!;
    step(civilianRun.system, civilianRun.clock, 4.5, { x: 60, z: 60 });
    const car = civilianRun.system.state.vehicles.find((vehicle) => vehicle.id === civilian);
    expect(car?.edgeId).not.toBe("grid:v:1:1");
  });

  it("turns from the closest node onto the street the suspect is actually on", () => {
    const { system, clock } = fixtureSystem("grid", { seed: 31, config: { maxVehicles: 0 } });
    const id = system.spawn({
      edgeId: "grid:h:0:1",
      direction: "forward",
      lane: 0,
      distanceM: 52,
      type: "police",
    })!;
    system.setPoliceOrder(id, {
      mode: "search",
      position: { x: 60, z: 70 },
      suspectSpeedMps: 0,
    });

    step(system, clock, 4, { x: 60, z: 60 });
    const unit = system.state.vehicles.find((vehicle) => vehicle.id === id);
    expect(unit?.edgeId).toBe("grid:v:1:1");
    expect(unit?.direction).toBe("forward");
  });
});

describe("traffic density and lifecycle", () => {
  it("lets civilian drivers flee a nearby shot or a direct hit but leaves patrols on duty", () => {
    const { system, clock } = fixtureSystem("straight", { config: { maxVehicles: 0 } });
    const car = system.spawn({ edgeId: "straight:road", type: "taxi", distanceM: 90 })!;
    const patrol = system.spawn({ edgeId: "straight:road", type: "police", distanceM: 20 })!;
    const focus = { x: 0, z: -90 };
    const driver = () => system.state.vehicles.find(({ id }) => car === id)!;
    step(system, clock, 0.1, focus);
    const cruise = driver().targetSpeedMps;
    expect(system.startle({ x: 0, z: 0 }, 34)).toBe(0);
    expect(system.startle(focus, 100)).toBe(1);
    expect(system.alarm(patrol)).toBe(false);
    step(system, clock, 0.1, focus);
    expect(driver().reaction).toBe("flee");
    expect(driver().targetSpeedMps).toBeGreaterThan(cruise);
    step(system, clock, 9, focus);
    expect(driver().reaction).toBe("normal");
    expect(system.alarm(car)).toBe(true);
    step(system, clock, 0.1, focus);
    expect(driver().reaction).toBe("flee");
  });

  it("keeps a disabled car stopped past the stuck timeout until the player moves away", () => {
    const { system, clock, vehicles } = fixtureSystem("straight", { config: { maxVehicles: 0 } });
    const id = system.spawn({ edgeId: "straight:road", type: "taxi", distanceM: 70 })!;
    const taxi = vehicles.get(id)!;
    const focus = taxi.state.position;
    step(system, clock, 1, focus);
    Object.assign(taxi.state, { integrity: 0 });
    step(system, clock, 30, focus);
    expect(system.state.vehicles[0]).toMatchObject({
      id,
      waitReason: "disabled",
      targetSpeedMps: 0,
      speedMps: 0,
    });
    step(system, clock, 0.1, { x: focus.x + 85, z: focus.z });
    expect(vehicles.get(id)).toBeUndefined();
  });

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

describe("traffic spawn lifecycle", () => {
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
