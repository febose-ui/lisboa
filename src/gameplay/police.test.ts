import { describe, expect, it } from "vitest";
import { createTrafficSystem } from "../ai/traffic";
import {
  createCrossGraphData,
  createFixtureClock,
  createFixtureRoadGraph,
  createFixtureVehicleSystem,
  createGridGraphData,
} from "../ai/traffic/fixtures";
import type { TrafficVehicleSnapshot } from "../ai/traffic";
import { canWitness, createPoliceResponse, nearestPatrol } from "./police";
import { createWantedSystem } from "./wanted";

const subject = { position: { x: 0, y: 1, z: 0 }, driving: true, speedMps: 0, heading: 0 };

function patrol(id: string, z: number): TrafficVehicleSnapshot {
  return {
    id,
    type: "police",
    edgeId: "road",
    direction: "forward",
    lane: 0,
    laneCount: 1,
    distanceM: 0,
    edgeLengthM: 120,
    remainingM: 120,
    targetSpeedMps: 0,
    speedMps: 0,
    position: { x: 0, y: 1, z },
    heading: 0,
    waitReason: "none",
    reaction: "normal",
  };
}

describe("police response", () => {
  it("adds witnessed vehicle damage to gunfire heat and replaces disabled pursuit cars", () => {
    const heat = createWantedSystem({ cooloffSeconds: 14, decayPerSecond: 0.02 });
    const snapshots = [patrol("near", 5), patrol("far", 22)];
    const response = createPoliceResponse({
      wanted: {
        get wanted() {
          return heat.state;
        },
        reportCrime: heat.report,
      },
      traffic: {
        snapshots,
        dispatchPolice: () => undefined,
        setPoliceOrder: () => undefined,
        releasePolice: () => undefined,
      },
      probe: () => undefined,
      civilians: () => [],
    });
    expect(response.report("vandalism", subject.position)).toBe(true);
    response.update(0.25, subject, () => undefined);
    expect(response.state.units[0]?.id).toBe("near");
    snapshots[0] = { ...snapshots[0]!, waitReason: "disabled" };
    expect(response.report("gunfire", subject.position)).toBe(true);
    expect(heat.state.heat).toBeCloseTo(0.22);
    response.update(0.25, subject, () => undefined);
    expect(response.state.units.map(({ id }) => id)).toEqual(["far"]);
    expect(nearestPatrol(snapshots, subject.position).distanceM).toBe(22);
  });

  it("uses distance, level and walls to decide whether a crime has a witness", () => {
    const suspect = { x: 8, y: 0, z: 8 };
    const nearby = { x: 3, y: 1, z: 6 };
    expect(canWitness(nearby, suspect, 18, () => undefined)).toBe(true);
    expect(canWitness(nearby, suspect, 18, () => 1)).toBe(false);
    expect(canWitness({ ...nearby, y: 12 }, suspect, 18, () => undefined)).toBe(false);
  });

  it("hears gunfire round corners, but not across the city", () => {
    const heat = createWantedSystem({ cooloffSeconds: 14, decayPerSecond: 0.02 });
    let bystander = { x: 40, y: 1, z: 30 };
    const snapshots: TrafficVehicleSnapshot[] = [];
    const response = createPoliceResponse({
      wanted: {
        get wanted() {
          return heat.state;
        },
        reportCrime: heat.report,
      },
      traffic: {
        snapshots,
        dispatchPolice: () => undefined,
        setPoliceOrder: () => undefined,
        releasePolice: () => undefined,
      },
      probe: () => 1, // Walls everywhere: nobody sees anything.
      civilians: () => [bystander],
    });
    expect(response.report("assault", subject.position)).toBe(false);
    expect(response.report("gunfire", subject.position)).toBe(true);
    expect(heat.state).toMatchObject({ level: 1, pursuit: true, incidents: 1 });
    expect(heat.state.heat).toBeCloseTo(0.12);
    expect(response.report("gunfire", subject.position)).toBe(true);
    expect(heat.state.level).toBe(2);
    bystander = { x: 80, y: 1, z: 0 };
    expect(response.report("gunfire", subject.position)).toBe(false);
    snapshots.push(patrol("far", 120));
    expect(response.report("gunfire", subject.position)).toBe(true);
    // The heat then cools off as for any other crime, and clears on arrest.
    heat.step(13.9);
    expect(heat.state.evading).toBe(false);
    heat.step(0.2);
    expect(heat.state.evading).toBe(true);
    heat.clear();
    expect(heat.state).toMatchObject({ heat: 0, level: 0, pursuit: false, evading: false });
  });

  it("reaches three stars through reports, holds heat in sight and clears it after escape", () => {
    const heat = createWantedSystem();
    let behindWall = true;
    const traffic = {
      snapshots: [patrol("first", 16), patrol("second", 45)],
      dispatchPolice: () => undefined,
      setPoliceOrder: () => undefined,
      releasePolice: () => undefined,
    };
    const response = createPoliceResponse({
      wanted: {
        get wanted() {
          return heat.state;
        },
        reportCrime: heat.report,
      },
      traffic,
      probe: () => (behindWall ? 1 : undefined),
      civilians: () => [{ x: 2, y: 1, z: 3 }],
    });
    expect(response.report("theft", subject.position)).toBe(false);
    behindWall = false;
    expect(response.report("theft", subject.position)).toBe(true);
    expect(response.report("assault", subject.position)).toBe(true);
    expect(heat.state.level).toBe(3);
    const step = (player = subject) => {
      heat.step(
        0.25,
        response.update(0.25, player, () => undefined),
      );
    };
    for (let i = 0; i < 80; i++) step();
    expect(heat.state.level).toBe(3);
    expect(response.state.units.map(({ mode }) => mode)).toEqual(["pursuit", "intercept"]);
    behindWall = true;
    const hidden = { ...subject, position: { x: 20, y: 1, z: 0 } };
    for (let i = 0; i < 20; i++) step(hidden);
    expect(heat.state.level).toBe(3);
    expect(response.state.search?.center).toEqual(subject.position);
    expect(response.state.units.every(({ mode }) => mode === "search")).toBe(true);
    for (let i = 0; i < 48; i++) step(hidden);
    expect(heat.state.level).toBe(0);
    expect(response.state.units).toHaveLength(0);
  });

  it("steers a police car onto the road leading to the subject", () => {
    const clock = createFixtureClock();
    const traffic = createTrafficSystem({
      graph: createFixtureRoadGraph(createCrossGraphData()),
      vehicles: createFixtureVehicleSystem(),
      clock,
      config: { maxVehicles: 0 },
    });
    const id = traffic.spawn({ type: "police", edgeId: "cross:s", distanceM: 22 })!;
    const target = { x: 40, z: 0 };
    traffic.setPoliceOrder(id, { mode: "pursuit", contact: true, position: target });
    for (let i = 0; i < 360; i++) {
      clock.tick(1 / 60);
      traffic.update(1 / 60, target);
      if (traffic.state.vehicles[0]?.edgeId === "cross:e") break;
    }
    expect(traffic.state.vehicles[0]?.edgeId).toBe("cross:e");
    expect(traffic.state.vehicles[0]?.policeMode).toBe("pursuit");
  });

  it("dispatches a roadblock ahead and keeps it stationary until released", () => {
    const clock = createFixtureClock();
    const traffic = createTrafficSystem({
      graph: createFixtureRoadGraph(createGridGraphData()),
      vehicles: createFixtureVehicleSystem(),
      clock,
      config: { maxVehicles: 0 },
    });
    const id = traffic.dispatchPolice({ x: 120, z: 120 }, { x: 120, z: 220 });
    expect(id).toBeDefined();
    for (let i = 0; i < 600; i++) traffic.update(1 / 60, { x: 120, z: 120 });
    expect(traffic.state.vehicles[0]).toMatchObject({ id, speedMps: 0, policeMode: "blockade" });
    traffic.releasePolice(id!);
    expect(traffic.state.vehicles[0]?.policeMode).toBeUndefined();
  });
});

describe("dispatch out of view", () => {
  it("sends an ordinary patrol when no roadblock can be placed unseen", () => {
    const heat = createWantedSystem({ initial: { heat: 1, secondsSinceCrime: 0, incidents: 1 } });
    const asked: boolean[] = [];
    const response = createPoliceResponse({
      wanted: {
        get wanted() {
          return heat.state;
        },
        reportCrime: heat.report,
      },
      traffic: {
        snapshots: [],
        dispatchPolice(_focus, blockadeAt) {
          asked.push(blockadeAt !== undefined);
          return blockadeAt ? undefined : "patrol";
        },
        setPoliceOrder: () => undefined,
        releasePolice: () => undefined,
      },
      probe: () => undefined,
      civilians: () => [],
    });
    response.update(
      0.25,
      { position: { x: 0, y: 0, z: 0 }, heading: 0, speedMps: 12, driving: true },
      () => undefined,
    );
    expect(asked).toEqual([true, false]);
    expect(response.state.units).toEqual([{ id: "patrol", mode: "search" }]);
  });
});

describe("patrol within reach", () => {
  it("skips the car under the viaduct for the one on the suspect's own street", () => {
    const at = (type: "police" | "taxi", x: number, y: number, speedMps: number) => ({
      type,
      position: { x, y, z: 0 },
      speedMps,
    });
    const suspect = { x: 0, y: 14, z: 0 };
    const below = at("police", 1, 0, 0);
    expect(nearestPatrol([below, at("taxi", 2, 14, 0)], suspect).distanceM).toBe(Infinity);
    expect(nearestPatrol([below, at("police", 9, 13, -4)], suspect)).toEqual({
      distanceM: 9,
      speedMps: 4,
    });
  });
});
