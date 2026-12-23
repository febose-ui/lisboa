import { describe, expect, it } from "vitest";
import type { VehicleState } from "../../contracts";
import { assessTrafficHazards, type HazardSweep } from "./reactions";
import type { TrafficObstacle } from "./types";

// A car heading west (heading π/2 faces −X) at 8 m/s, on a lane that bends north
// (−Z) by 2 m over the next 10 m, like the Baixa corner where the review saw a
// traffic car plough into the player's car parked across the street.
const car = {
  id: "t",
  type: "hatchback",
  position: { x: 0, y: 0, z: 0 },
  heading: Math.PI / 2,
  speedMps: 8,
  velocity: { x: -8, y: 0, z: 0 },
  integrity: 1,
  driverId: null,
} as VehicleState;
const bend: HazardSweep = {
  halfWidth: 0.84,
  at: (ahead) => {
    const x = -ahead;
    const z = -2 * Math.min(1, ahead / 10) ** 2;
    const heading = Math.PI / 2 - (ahead < 10 ? Math.atan((4 * ahead) / 100) : 0);
    return { x, z, heading };
  },
};
// Parked lengthways north–south, its south end 1.7 m north of the car's lane.
const across: TrafficObstacle = {
  kind: "player",
  position: { x: -9, y: 0, z: -3.6 },
  velocity: { x: 0, y: 0, z: 0 },
  halfWidth: 0.84,
  halfLength: 1.86,
  heading: 0,
};

describe("traffic hazards", () => {
  it("brakes for a car parked across a lane that bends into it (R7 C6)", () => {
    const ray = assessTrafficHazards(car, 4.3, [across]);
    expect(ray.brakeFor).toBeUndefined();
    const swept = assessTrafficHazards(car, 4.3, [across], bend);
    expect(swept.brakeFor).toBe(across);
    expect(swept.pace).toBeLessThan(car.speedMps);
  });

  it("ignores the same car once the lane bends away from it", () => {
    const away: HazardSweep = {
      ...bend,
      at: (ahead) => {
        const pose = bend.at(ahead);
        return { x: pose.x, z: -pose.z, heading: Math.PI - pose.heading };
      },
    };
    const straight: HazardSweep = {
      halfWidth: 0.84,
      at: (ahead) => ({ x: -ahead, z: 0, heading: Math.PI / 2 }),
    };
    expect(assessTrafficHazards(car, 4.3, [across], straight).brakeFor).toBeUndefined();
    expect(assessTrafficHazards(car, 4.3, [across], away).brakeFor).toBeUndefined();
  });

  it("drives away from something touching its rear bumper", () => {
    const behind: TrafficObstacle = {
      ...across,
      position: { x: 4, y: 0, z: 0 },
      heading: Math.PI / 2,
    };
    const straight: HazardSweep = {
      halfWidth: 0.84,
      at: (ahead) => ({ x: -ahead, z: 0, heading: Math.PI / 2 }),
    };
    expect(assessTrafficHazards(car, 4.3, [behind], straight).brakeFor).toBeUndefined();
  });
});
