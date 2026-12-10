import { describe, expect, it } from "vitest";
import { createTransitFollower, type TransitFollowerSnapshot } from "./follower";
import { createFunicularFixtures, createTram28Fixture } from "./fixtures";

function runUntil(
  follower: ReturnType<typeof createTransitFollower>,
  predicate: () => boolean,
  maxSteps = 4000,
): number {
  for (let step = 0; step < maxSteps; step += 1) {
    if (predicate()) return step;
    follower.step(1 / 30);
  }
  throw new Error("Follower did not reach the expected state");
}

describe("transit follower", () => {
  const tram = createTram28Fixture();

  it("runs a loop, stops, boards to capacity and departs", () => {
    const follower = createTransitFollower({ route: tram });
    expect(follower.state.status).toBe("moving");
    expect(follower.state.direction).toBe(1);
    runUntil(follower, () => follower.state.status === "boarding");
    expect(follower.state.doorOpen).toBe(true);
    expect(follower.state.currentStopId).not.toBeNull();
    expect(follower.state.speedMps).toBe(0);

    for (let index = 0; index < follower.capacity; index += 1) {
      expect(follower.board(`actor-${index}`)).toBe(true);
    }
    expect(follower.board("overflow")).toBe(false);
    expect(follower.board("actor-0")).toBe(false);
    expect(follower.state.passengers).toHaveLength(follower.capacity);
    expect(follower.alight("actor-0")).toBe(true);
    expect(follower.state.passengers).toHaveLength(follower.capacity - 1);

    const stop = follower.state.currentStopId;
    follower.depart();
    expect(follower.state.doorOpen).toBe(false);
    expect(follower.state.status).toBe("moving");
    follower.step(1 / 30);
    expect(follower.state.speedMps).toBeGreaterThan(0);
    expect(follower.state.currentStopId).toBeNull();
    expect(follower.state.nextStopId).not.toBe(stop);
  });

  it("reverses a funicular at each terminal", () => {
    const funicular = createFunicularFixtures()[0]!;
    const follower = createTransitFollower({ route: funicular });
    runUntil(follower, () => follower.state.status === "boarding");
    expect(follower.state.currentStopId).toContain("lower");
    follower.depart();
    expect(follower.state.direction).toBe(1);
    runUntil(follower, () => follower.state.status === "boarding");
    expect(follower.state.currentStopId).toContain("upper");
    follower.depart();
    expect(follower.state.direction).toBe(-1);
    runUntil(follower, () => follower.state.status === "boarding");
    expect(follower.state.currentStopId).toContain("lower");
    expect(follower.state.tripsCompleted).toBeGreaterThanOrEqual(1);
  });

  it("recovers from an off-route teleport", () => {
    const follower = createTransitFollower({ route: tram, startDistanceM: 20 });
    for (let step = 0; step < 120; step += 1) follower.step(1 / 30);
    const sample = tram.path.at(120);
    const offset = {
      x: sample.x + sample.normalX * 14,
      y: sample.y,
      z: sample.z + sample.normalZ * 14,
    };
    const recovered = follower.recover(offset);
    expect(recovered.status).toBe("moving");
    expect(Math.abs(recovered.distanceM - 120)).toBeLessThan(5);
    expect(recovered.speedMps).toBe(0);
    for (let step = 0; step < 60; step += 1) follower.step(1 / 30);
    expect(follower.state.distanceM).not.toBeCloseTo(120, 5);
  });

  it("round-trips a save snapshot and rejects bad ones", () => {
    const follower = createTransitFollower({ route: tram, startDistanceM: 40 });
    runUntil(follower, () => follower.state.status === "boarding");
    follower.board("saved-rider");
    const snapshot = follower.snapshot();
    const restored = createTransitFollower({ route: tram });
    expect(restored.restore(snapshot)).toBe(true);
    expect(restored.state.routeId).toBe(snapshot.routeId);
    expect(restored.state.distanceM).toBeCloseTo(snapshot.distanceM, 6);
    expect(restored.state.passengers).toEqual(["saved-rider"]);
    expect(restored.state.currentStopId).toBe(snapshot.lastStopId);

    expect(restored.restore({ ...snapshot, routeId: "other" })).toBe(false);
    expect(restored.restore({ ...snapshot, distanceM: Number.NaN })).toBe(false);
    expect(restored.restore({ ...snapshot, cursor: 999 } as TransitFollowerSnapshot)).toBe(false);
    expect(restored.restore(snapshot)).toBe(true);
  });

  it("accepts only valid stop requests", () => {
    const follower = createTransitFollower({ route: tram });
    expect(follower.requestStop(tram.stops[0]!.id)).toBe(true);
    expect(follower.requestStop("nope")).toBe(false);
  });
});
