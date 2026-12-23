import { describe, expect, it } from "vitest";
import type { Vec3 } from "../../contracts";
import { createFixtureRoadGraph, createTrafficFixture } from "./fixtures";
import { createPursuit, type PursuitOptions, type PursuitTarget } from "./pursuit";
import { createTrafficSystem } from "./system";

const DT = 1 / 60;
const at = (x: number, z: number): Vec3 => ({ x, y: 0, z });
const still = (x: number, z: number, onFoot = true): PursuitTarget => ({
  position: at(x, z),
  velocity: { x: 0, z: 0 },
  onFoot,
});

function chase(options: Partial<PursuitOptions> = {}) {
  const { graph, vehicles } = createTrafficFixture("grid", { hour: 8 });
  const pursuit = createPursuit({ graph, vehicles, seed: 5, ...options });
  const run = (seconds: number, target: PursuitTarget | undefined, units: number) => {
    for (let step = 0; step < seconds / DT; step += 1) pursuit.update(DT, target, units);
    return pursuit.state;
  };
  return { pursuit, vehicles, run };
}

describe("police pursuit", () => {
  it("comes from out of reach, finds the way and stops beside the target", () => {
    const { pursuit, vehicles, run } = chase();
    const target = still(30, 180);
    run(0.1, target, 1);
    const [first] = pursuit.state.units;
    expect(first).toBeDefined();
    expect(Math.hypot(first!.position.x - 30, first!.position.z - 180)).toBeGreaterThan(65);
    expect(vehicles.get(first!.id)?.state.type).toBe("police");
    const { units, arrest } = run(40, target, 1);
    const near = Math.hypot(units[0]!.position.x - 30, units[0]!.position.z - 180);
    expect(near).toBeLessThan(9);
    expect(near).toBeGreaterThan(2.5);
    expect(arrest).toBe(1);
  });

  it("considers a street by its whole alignment, not just its first point", () => {
    const graph = createFixtureRoadGraph({
      nodes: [
        { id: "west", position: at(-100, 10) },
        { id: "east", position: at(700, 10) },
        { id: "north", position: at(700, 120) },
      ],
      edges: [
        {
          id: "main",
          from: "west",
          to: "east",
          points: [at(-100, 10), at(700, 10)],
          class: "primary",
          lanes: 2,
          oneway: "both",
          speedKph: 50,
          layer: 0,
          bridge: false,
          tunnel: false,
        },
        {
          id: "side",
          from: "east",
          to: "north",
          points: [at(700, 10), at(700, 120)],
          class: "residential",
          lanes: 2,
          oneway: "both",
          speedKph: 30,
          layer: 0,
          bridge: false,
          tunnel: false,
        },
      ],
      junctions: [],
      trafficLights: [],
    });
    const { vehicles } = createTrafficFixture("grid", { hour: 8 });
    const pursuit = createPursuit({ graph, vehicles, seed: 5 });
    const target = still(600, 10);
    let state = pursuit.update(DT, target, 1);
    for (let step = 0; step < 30 / DT; step += 1) state = pursuit.update(DT, target, 1);
    expect(state.units).toHaveLength(1);
    expect(state.arrest).toBe(1);
    pursuit.dispose();
  });

  it("sends as many cars as asked for and never two on one spot", () => {
    const { run } = chase();
    const { units } = run(12, still(120, 120), 3);
    expect(units).toHaveLength(3);
    for (const [index, a] of units.entries())
      for (const b of units.slice(index + 1))
        expect(
          Math.hypot(a.position.x - b.position.x, a.position.z - b.position.z),
        ).toBeGreaterThan(2);
  });

  it("waits at the kerb for someone it cannot reach", () => {
    const { run } = chase({ clearLine: () => false });
    // In the middle of a block, 30 m from the streets around it.
    const { units, arrest } = run(30, still(30, 150), 1);
    const waiting = units[0]!.position;
    const offStreet = (value: number) => Math.abs(value - Math.round(value / 60) * 60);
    expect(Math.min(offStreet(waiting.x), offStreet(waiting.z))).toBeLessThan(3);
    expect(Math.hypot(waiting.x - 30, waiting.z - 150)).toBeLessThan(36);
    expect(run(3, still(30, 150), 1).units[0]!.position).toEqual(waiting);
    expect(arrest).toBe(0);
  });

  it("drives round a car left across the street", () => {
    const { graph, vehicles } = createTrafficFixture("grid", { hour: 8 });
    const pursuit = createPursuit({ graph, vehicles, seed: 5 });
    const target = still(120, 122);
    const across: { position: Vec3; radiusM: number }[] = [];
    let closest = Infinity;
    for (let step = 0; step < 40 / DT && pursuit.state.arrest < 1; step += 1) {
      const [unit] = pursuit.update(DT, target, 1, across).units;
      if (!unit) continue;
      if (!across.length) {
        // Sideways, halfway along the patrol car's own street.
        const { x, z } = unit.position;
        const alongX = Math.abs(z - Math.round(z / 60) * 60) < 1;
        for (const offset of [-1, 0, 1])
          across.push({
            position: alongX
              ? at(x + Math.sign(120 - x) * 25, z + offset)
              : at(x + offset, z + Math.sign(120 - z) * 25),
            radiusM: 1.5,
          });
      }
      for (const { position } of across)
        closest = Math.min(
          closest,
          Math.hypot(position.x - unit.position.x, position.z - unit.position.z),
        );
    }
    expect(pursuit.state.arrest).toBe(1);
    expect(closest).toBeGreaterThan(1.9);
  });

  it("does not arrest someone who keeps running, or through a wall", () => {
    const { run } = chase();
    const running = { ...still(30, 180), velocity: { x: 4, z: 0 } };
    expect(run(40, running, 1).arrest).toBe(0);
    const walled = chase({ clearLine: () => false });
    const { sighted, arrest } = walled.run(40, still(30, 180), 1);
    expect(sighted).toBe(false);
    expect(arrest).toBe(0);
  });

  it("appears only out of sight, unless there is nowhere to hide", () => {
    const { run } = chase({ visible: () => true });
    expect(run(5, still(0, 0), 1).units).toHaveLength(0);
    const { units } = run(4, still(0, 0), 1);
    expect(units).toHaveLength(1);
  });

  it("leaves once the chase is over and nobody is watching", () => {
    let watched = false;
    const { run, vehicles } = chase({ visible: () => watched });
    const [unit] = run(6, still(120, 120), 1).units;
    watched = true;
    expect(run(3, undefined, 0).units).toHaveLength(1);
    watched = false;
    expect(run(0.1, undefined, 0).units).toHaveLength(0);
    expect(vehicles.get(unit!.id)).toBeUndefined();
  });

  it("hands a car over without taking it off the road", () => {
    const { pursuit, vehicles, run } = chase();
    const [unit] = run(1, still(120, 120), 1).units;
    expect(pursuit.release(unit!.id)).toBe(true);
    expect(pursuit.owns(unit!.id)).toBe(false);
    expect(vehicles.get(unit!.id)).toBeDefined();
  });

  it("spawns on a lone street from the target's own edge", () => {
    const { graph, vehicles } = createTrafficFixture("straight", { hour: 8 });
    const pursuit = createPursuit({ graph, vehicles, seed: 5 });
    const target = still(0, -100);
    let state = pursuit.update(DT, target, 1);
    for (let step = 0; step < 10 / DT; step += 1) state = pursuit.update(DT, target, 1);
    expect(state.units).toHaveLength(1);
    pursuit.dispose();
  });

  it("does not see or arrest a target far above the street", () => {
    const { run } = chase({ visible: () => true });
    const [unit] = run(9, still(0, 0), 1).units;
    expect(unit).toBeDefined();
    const elevated: PursuitTarget = {
      position: { x: 0, y: 40, z: 0 },
      velocity: { x: 0, z: 0 },
      onFoot: true,
    };
    const state = run(20, elevated, 1);
    expect(state.units).toHaveLength(1);
    expect(state.sighted).toBe(false);
    expect(state.arrest).toBe(0);
  });

  it("eventually removes a stood-down patrol car even while it stays visible", () => {
    let watched = false;
    const { run } = chase({ visible: () => watched });
    const [unit] = run(6, still(120, 120), 1).units;
    expect(unit).toBeDefined();
    watched = true;
    expect(run(3, undefined, 0).units).toHaveLength(1);
    expect(run(4, undefined, 0).units).toHaveLength(0);
  });

  it("stays empty after dispose even when updates continue", () => {
    const { pursuit, vehicles, run } = chase();
    const [unit] = run(0.1, still(120, 120), 1).units;
    expect(unit).toBeDefined();
    pursuit.dispose();
    expect(vehicles.get(unit!.id)).toBeUndefined();
    const later = run(5, still(120, 120), 1);
    expect(later.units).toHaveLength(0);
    expect(vehicles.get(unit!.id)).toBeUndefined();
  });
});

describe("taking a car out of traffic", () => {
  it("keeps the car but stops driving it", () => {
    const { graph, vehicles, clock } = createTrafficFixture("straight", { hour: 8 });
    const traffic = createTrafficSystem({ graph, vehicles, clock, config: { maxVehicles: 0 } });
    const id = traffic.spawn({ edgeId: "straight:road", distanceM: 10 })!;
    expect(traffic.release(id)).toBe(true);
    expect(traffic.release(id)).toBe(false);
    expect(traffic.state.vehicles).toHaveLength(0);
    const before = vehicles.get(id)!.state.position;
    traffic.update(DT, { x: 0, z: 0 });
    expect(vehicles.get(id)!.state.position).toEqual(before);
  });
});
