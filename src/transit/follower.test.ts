import { describe, expect, it } from "vitest";
import { createTransitFollower, type TransitFollowerSnapshot } from "./follower";
import { createFunicularFixtures, createTram28Fixture } from "./fixtures";
import { createTransitRoute } from "./route";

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
    const malformed = { ...snapshot, requestedStopIds: 42 } as unknown as TransitFollowerSnapshot;
    expect(() => restored.restore(malformed)).not.toThrow();
    expect(restored.restore(malformed)).toBe(false);
    expect(restored.restore({ ...snapshot, lapsCompleted: Number.NaN })).toBe(false);
    expect(restored.restore({ ...snapshot, tripsCompleted: Number.NaN })).toBe(false);
    expect(restored.restore({ ...snapshot, requestedStopIds: [7] as unknown as string[] })).toBe(
      false,
    );
    expect(restored.restore(snapshot)).toBe(true);
  });

  it("turns a shuttle toward a stop when placed past its terminals", () => {
    const route = createTransitRoute({
      id: "fixture:shuttle-bounds",
      name: "Shuttle bounds fixture",
      mode: "tram",
      points: [
        { x: 0, y: 0, z: 0 },
        { x: 0, y: 0, z: 100 },
      ],
      stops: [
        { id: "a", name: "A", distanceM: 10 },
        { id: "b", name: "B", distanceM: 90 },
      ],
      loopMode: "shuttle",
      cruiseSpeedMps: 8,
      accelerationMps2: 4,
      decelerationMps2: 4,
      dwellSeconds: 2,
    });
    const beforeFirst = createTransitFollower({ route, startDirection: -1, startDistanceM: 0 });
    expect(beforeFirst.state.direction).toBe(1);
    expect(beforeFirst.state.nextStopId).toBe("a");
    beforeFirst.step(1 / 30);
    expect(beforeFirst.state.status).toBe("moving");
    expect(beforeFirst.state.distanceM).toBeGreaterThan(0);

    const pastLast = createTransitFollower({ route, startDistanceM: 100 });
    expect(pastLast.state.direction).toBe(-1);
    expect(pastLast.state.nextStopId).toBe("b");
    pastLast.step(1 / 30);
    expect(pastLast.state.status).toBe("moving");
    expect(pastLast.state.distanceM).toBeLessThan(100);
  });

  it("keeps a finite dwell when stop or option dwell is not finite", () => {
    const route = createTransitRoute({
      id: "fixture:finite-dwell",
      name: "Finite dwell",
      mode: "tram",
      points: [
        { x: 0, y: 0, z: 0 },
        { x: 0, y: 0, z: 100 },
      ],
      stops: [
        { id: "a", name: "A", distanceM: 0, dwellSeconds: Number.NaN },
        { id: "b", name: "B", distanceM: 100, dwellSeconds: Number.POSITIVE_INFINITY },
      ],
      loopMode: "shuttle",
      dwellSeconds: 1,
      stopMode: "all",
    });
    const follower = createTransitFollower({ route, dwellSeconds: Number.NaN });
    follower.step(1 / 30);
    expect(follower.state.status).toBe("boarding");
    expect(follower.state.currentStopId).toBe("a");
    expect(Number.isFinite(follower.state.boardingRemainingSeconds)).toBe(true);
    expect(follower.state.boardingRemainingSeconds).toBeGreaterThan(0);
    for (let step = 0; step < 90 && follower.state.status === "boarding"; step += 1)
      follower.step(1 / 30);
    expect(follower.state.status).toBe("moving");
  });

  it("passes an unrequested stop without stopping", () => {
    const route = createTransitRoute({
      id: "fixture:request-stop",
      name: "Request stop fixture",
      mode: "tram",
      points: [
        { x: 0, y: 0, z: 0 },
        { x: 0, y: 0, z: 100 },
      ],
      stops: [
        { id: "a", name: "A", distanceM: 0 },
        { id: "b", name: "B", distanceM: 50 },
        { id: "c", name: "C", distanceM: 100 },
      ],
      loopMode: "shuttle",
      stopMode: "request",
      cruiseSpeedMps: 8,
      accelerationMps2: 4,
      decelerationMps2: 4,
      dwellSeconds: 2,
    });
    const follower = createTransitFollower({ route });
    let speedPastMiddle = 0;
    for (let step = 0; step < 300; step += 1) {
      follower.step(1 / 30);
      if (follower.state.distanceM > 50) {
        speedPastMiddle = follower.state.speedMps;
        break;
      }
    }
    expect(speedPastMiddle).toBeGreaterThan(1);
  });

  it("refuses boarding at a stop marked not boardable", () => {
    const route = createTransitRoute({
      id: "fixture:no-board",
      name: "Alight-only fixture",
      mode: "tram",
      points: [
        { x: 0, y: 0, z: 0 },
        { x: 0, y: 0, z: 20 },
      ],
      stops: [
        { id: "a", name: "A", distanceM: 0, boardable: false },
        { id: "b", name: "B", distanceM: 20 },
      ],
      loopMode: "shuttle",
      cruiseSpeedMps: 4,
      accelerationMps2: 4,
      decelerationMps2: 4,
      dwellSeconds: 1,
    });
    const follower = createTransitFollower({ route });
    follower.step(1 / 30);
    expect(follower.state.currentStopId).toBe("a");
    expect(follower.state.doorOpen).toBe(true);
    expect(follower.board("rider")).toBe(false);
    follower.depart();
    for (let step = 0; step < 200 && follower.state.currentStopId !== "b"; step += 1)
      follower.step(1 / 30);
    expect(follower.state.currentStopId).toBe("b");
    expect(follower.board("rider")).toBe(true);
  });

  it("accepts only valid stop requests", () => {
    const follower = createTransitFollower({ route: tram });
    expect(follower.requestStop(tram.stops[0]!.id)).toBe(true);
    expect(follower.requestStop("nope")).toBe(false);
  });
});
