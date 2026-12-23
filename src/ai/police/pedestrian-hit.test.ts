import { describe, expect, it } from "vitest";
import type { Vec3 } from "../../contracts";
import { createPedestrianHitDetector, type PedestrianHitBox } from "./pedestrian-hit";

const at = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
const car = (heading = 0, position = at(0, 0, 0)): PedestrianHitBox => ({
  position,
  heading,
  halfExtents: { x: 0.9, z: 2.1 },
});

describe("pedestrian hits", () => {
  it("counts a person in the car's path once per cooldown", () => {
    const hits = createPedestrianHitDetector();
    const person = at(0, 0, 0);
    expect(hits.scan(car(), 10, [person], 0)).toEqual([person]);
    expect(hits.scan(car(), 10, [person], 0.1)).toEqual([]);
    expect(hits.scan(car(), 10, [person], 2.6)).toEqual([person]);
    hits.reset();
    expect(hits.scan(car(), 10, [person], 2.7)).toEqual([person]);
  });

  it("ignores someone beside the car or at another height", () => {
    const hits = createPedestrianHitDetector();
    expect(hits.scan(car(), 10, [at(3, 0, 0)], 0)).toEqual([]);
    expect(hits.scan(car(), 10, [at(0, 0, 3)], 0)).toEqual([]);
    expect(hits.scan(car(), 10, [at(0, 4, 0)], 0)).toEqual([]);
    expect(hits.scan(car(), 10, [at(0, 0, 2.4)], 0)).toHaveLength(1);
  });

  it("rotates the footprint with the car heading", () => {
    const hits = createPedestrianHitDetector({ cooldownSeconds: 0 });
    const sideways = car(Math.PI / 2);
    expect(hits.scan(sideways, 8, [at(2.4, 0, 0)], 0)).toHaveLength(1);
    expect(hits.scan(sideways, 8, [at(0, 0, 2)], 1)).toEqual([]);
  });

  it("ignores kerb bumps and rolling contact below the speed floor", () => {
    const hits = createPedestrianHitDetector();
    expect(hits.scan(car(), 10, [], 0)).toEqual([]);
    expect(hits.scan(car(), 0.5, [at(0, 0, 0)], 0)).toEqual([]);
    expect(hits.scan(car(), -10, [at(0, 0, 0)], 0)).toHaveLength(1);
  });

  it("accepts obstacle records with a position", () => {
    const hits = createPedestrianHitDetector();
    const obstacle = { position: at(0, 0, 0), radiusM: 0.45, person: true };
    expect(hits.scan(car(), 9, [obstacle], 0)).toEqual([at(0, 0, 0)]);
  });
});
