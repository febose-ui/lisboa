import { describe, expect, it } from "vitest";
import {
  createCrossGraphData,
  createFixtureClock,
  createFixtureRoadGraph,
  createFixtureVehicleSystem,
  createGridGraphData,
  createStraightGraphData,
} from "./fixtures";
import { mapTrafficJunctions } from "./mapped-signals";
import { createTrafficSystem } from "./system";
import type { TrafficObstacle } from "./types";

const TIMING = { greenSeconds: 12, amberSeconds: 3, allRedSeconds: 4 };
const STILL = { x: 0, y: 0, z: 0 };
const STEP = 1 / 60;

function mapped(
  data: ReturnType<typeof createGridGraphData>,
  markers: readonly { x: number; z: number }[],
) {
  const split = mapTrafficJunctions(
    new Map(data.nodes.map((node) => [node.id, node])),
    data.edges,
    markers,
  );
  return {
    split,
    graph: createFixtureRoadGraph({
      ...data,
      junctions: split.junctions,
      trafficLights: split.lights,
    }),
  };
}

describe("streamed traffic life", () => {
  it("maps opposing signals to the same phase and gives cross traffic a separate green", () => {
    const east = { x: 7, z: 0 };
    const west = { x: -7, z: 0 };
    const north = { x: 0, z: -7 };
    const { split, graph } = mapped(createCrossGraphData(), [east, west, north]);
    const eastFacing = split.faces.get(east)!;
    const westFacing = split.faces.get(west)!;
    const northFacing = split.faces.get(north)!;
    expect(eastFacing.id).toBe(westFacing.id);
    expect(northFacing.id).not.toBe(eastFacing.id);
    expect(Math.abs(eastFacing.yaw - westFacing.yaw)).toBeCloseTo(Math.PI);
    const clock = createFixtureClock({ hour: 15 });
    const system = createTrafficSystem({
      graph,
      vehicles: createFixtureVehicleSystem(),
      clock,
      config: { signalTiming: TIMING },
    });
    expect(system.aspect(eastFacing.id)).toBe("green");
    expect(system.aspect(northFacing.id)).toBe("red");
    clock.tick(12.1);
    expect(system.aspect(eastFacing.id)).toBe("amber");
    clock.tick(3.1);
    expect(system.aspect(eastFacing.id)).toBe("red");
    expect(system.aspect(northFacing.id)).toBe("red");
    clock.tick(4);
    expect(system.aspect(northFacing.id)).toBe("green");
  });

  it("stops behind a pedestrian on its route and starts after the crossing clears", () => {
    const graph = createFixtureRoadGraph(createStraightGraphData());
    const clock = createFixtureClock({ hour: 14 });
    const system = createTrafficSystem({
      graph,
      clock,
      vehicles: createFixtureVehicleSystem(),
      config: { maxVehicles: 0 },
    });
    const focus = { x: 0, z: -110 };
    const id = system.spawn({ edgeId: "straight:road", distanceM: 60 })!;
    const crossing: TrafficObstacle = {
      kind: "pedestrian",
      position: { x: 1.55, y: 0, z: -95 },
      velocity: STILL,
      halfLength: 0.35,
      halfWidth: 0.35,
    };
    for (let frame = 0; frame < 60 * 9; frame++) {
      clock.tick(STEP);
      system.update(STEP, focus, [crossing]);
    }
    const waiting = system.state.vehicles.find((vehicle) => vehicle.id === id)!;
    expect(waiting.waitReason).toBe("hazard");
    expect(waiting.reaction).toBe("yield");
    expect(waiting.speedMps).toBeLessThan(0.8);
    expect(waiting.position.z).toBeGreaterThan(-93);
    for (let frame = 0; frame < 60 * 4; frame++) {
      clock.tick(STEP);
      system.update(STEP, focus);
    }
    expect(system.state.vehicles.find((vehicle) => vehicle.id === id)!.position.z).toBeLessThan(
      -102,
    );
  });

  it("spawns traffic when the nearest node is on a pedestrian street (R7 C9)", () => {
    const data = createStraightGraphData();
    const walk = (id: string, x: number) => ({ id, position: { x, y: 0, z: -200 } });
    const mall = {
      ...data.edges[0]!,
      id: "mall",
      from: "mall:a",
      to: "mall:b",
      class: "pedestrian" as const,
      lanes: 0,
      points: [walk("", 60).position, walk("", 100).position],
    };
    const graph = createFixtureRoadGraph({
      ...data,
      nodes: [...data.nodes, walk("mall:a", 60), walk("mall:b", 100)],
      edges: [...data.edges, mall],
    });
    const clock = createFixtureClock({ hour: 12 });
    const system = createTrafficSystem({
      graph,
      clock,
      vehicles: createFixtureVehicleSystem(),
      config: { maxVehicles: 4, spawnRadiusM: 165, spawnClearanceM: 34, spawnIntervalSeconds: 0 },
    });
    for (let frame = 0; frame < 30; frame++) {
      clock.tick(STEP);
      system.update(STEP, { x: 70, z: -200 });
    }
    expect(system.state.vehicles.length).toBeGreaterThan(0);
    expect(system.state.vehicles.every((vehicle) => vehicle.edgeId === "straight:road")).toBe(true);
  });

  it("keeps buses on their route through a junction while cars choose freely (R7 C9)", () => {
    const turns = { bus: new Set<string>(), hatchback: new Set<string>() };
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      for (const type of ["bus", "hatchback"] as const) {
        const clock = createFixtureClock({ hour: 15 });
        const system = createTrafficSystem({
          graph: createFixtureRoadGraph(createCrossGraphData()),
          clock,
          seed,
          vehicles: createFixtureVehicleSystem(),
          routeWeight: (kind, edge) => (kind === "bus" ? (edge.id === "cross:n" ? 4 : 0) : 1),
          config: { maxVehicles: 0, signalTiming: { ...TIMING, greenSeconds: 60 } },
        });
        const id = system.spawn({ edgeId: "cross:w", distanceM: 8, type })!;
        let edge = "cross:w";
        for (let frame = 0; frame < 60 * 12 && edge === "cross:w"; frame++) {
          clock.tick(STEP);
          system.update(STEP, { x: 0, z: 0 });
          edge = system.state.vehicles.find((vehicle) => vehicle.id === id)?.edgeId ?? edge;
        }
        turns[type].add(edge);
      }
    }
    expect([...turns.bus]).toEqual(["cross:n"]);
    expect(turns.hatchback.size).toBeGreaterThan(1);
  });

  it("keeps a ten-minute headless district simulation moving through mapped phases", () => {
    const markers = [
      { x: 126, z: 120 },
      { x: 120, z: 126 },
      { x: 66, z: 120 },
      { x: 120, z: 62 },
    ];
    const { graph } = mapped(createGridGraphData(), markers);
    const clock = createFixtureClock({ hour: 16 });
    const system = createTrafficSystem({
      graph,
      clock,
      vehicles: createFixtureVehicleSystem(),
      seed: 338,
      config: { maxVehicles: 13, signalTiming: TIMING, spawnIntervalSeconds: 0.3 },
    });
    const focus = { x: 120, z: 120 };
    let gridlock = 0;
    let longestGridlock = 0;
    let peak = 0;
    let turns = 0;
    const edges = new Map<string, string>();
    const stationary = new Map<string, number>();
    let longestStationary = 0;
    for (let frame = 0; frame < 600 * 60; frame++) {
      clock.tick(STEP);
      system.update(STEP, focus);
      if (frame % 60 !== 0) continue;
      const active = system.state.vehicles;
      peak = Math.max(peak, active.length);
      gridlock =
        active.length > 3 && active.every(({ speedMps }) => speedMps < 0.3) ? gridlock + 1 : 0;
      longestGridlock = Math.max(longestGridlock, gridlock);
      for (const { id, edgeId, speedMps } of active) {
        const previous = edges.get(id);
        if (previous !== undefined && previous !== edgeId) turns++;
        edges.set(id, edgeId);
        const duration = speedMps < 0.3 ? (stationary.get(id) ?? 0) + 1 : 0;
        longestStationary = Math.max(longestStationary, duration);
        stationary.set(id, duration);
      }
    }
    console.log(
      `600 s, peak ${peak}, ${turns} junction crossings, longest gridlock ${longestGridlock}s, longest stopped vehicle ${longestStationary}s`,
    );
    expect(peak).toBeGreaterThanOrEqual(8);
    expect(peak).toBeLessThanOrEqual(13);
    expect(longestGridlock).toBeLessThan(5);
    expect(longestStationary).toBeLessThan(46);
    expect(turns).toBeGreaterThan(360);
  }, 20_000);
});
