import { describe, expect, it } from "vitest";
import { createFunicularFixtures } from "./fixtures";
import { createTransitFollower } from "./follower";
import { advanceService } from "./service-clock";

describe("passenger service timing", () => {
  it("keeps a funicular moving through slow frames without skipping its stop", () => {
    const route = createFunicularFixtures()[1]!;
    const ride = (frame: number) => {
      const car = createTransitFollower({ route });
      car.step(1 / 60);
      expect(car.board("player")).toBe(true);
      car.depart();
      let elapsed = 0;
      while (!car.state.doorOpen && elapsed < 180) {
        advanceService(frame, car.step);
        elapsed += frame;
      }
      expect(car.state.currentStopId).toBe(route.stops[1]!.id);
      expect(car.state.distanceM).toBe(route.stops[1]!.distanceM);
      expect(car.alight("player")).toBe(true);
      return elapsed;
    };
    expect(Math.abs(ride(0.47) - ride(1 / 60))).toBeLessThan(1);
  });

  it("limits catch-up after suspension and ignores frozen or invalid frames", () => {
    const steps: number[] = [];
    for (const dt of [0, -1, NaN, Infinity, 90]) advanceService(dt, (step) => steps.push(step));
    expect(steps).toHaveLength(6);
    expect(Math.max(...steps)).toBeLessThanOrEqual(0.1);
    expect(steps.reduce((sum, step) => sum + step, 0)).toBeCloseTo(0.6);
  });
});
