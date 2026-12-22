import { BoxGeometry, Group, Mesh } from "three";
import { describe, expect, it } from "vitest";
import type { VehicleHandle } from "../vehicles";
import { carObstacles, createBeacons, distanceToCar } from "./lisbon-traffic";

const car = {
  position: { x: 10, y: 0, z: 0 },
  heading: Math.PI / 2,
  halfExtents: { x: 1, z: 6 },
};

describe("reaching for a car", () => {
  it("measures to the side, not to the middle", () => {
    // Heading π/2 lays the length of the car along x.
    expect(distanceToCar({ x: 14, y: 0, z: 3 }, car)).toBeCloseTo(2);
    expect(distanceToCar({ x: 19, y: 0, z: 0 }, car)).toBeCloseTo(3);
    expect(distanceToCar({ x: 11, y: 0, z: 0.5 }, car)).toBe(0);
  });

  it("does not reach a car on the bridge overhead", () => {
    expect(distanceToCar({ x: 10, y: -6, z: 2 }, car)).toBe(Infinity);
  });
});

describe("what other drivers must stop for", () => {
  const vehicle = (x: number, z: number) =>
    ({
      state: { position: car.position, heading: car.heading },
      spec: { halfExtents: { x, y: 0.5, z } },
    }) as unknown as VehicleHandle;

  it("covers a bus from end to end", () => {
    const discs = carObstacles(vehicle(1.25, 6));
    for (let x = 4; x <= 16; x += 0.5)
      expect(discs.some((disc) => Math.hypot(disc.position.x - x, 0) <= disc.radiusM)).toBe(true);
  });

  it("needs a single spot for a motorbike", () => {
    expect(carObstacles(vehicle(0.32, 1))).toHaveLength(1);
  });
});

describe("police beacons", () => {
  it("sit on the roof wherever the car stands", () => {
    const police = new Group();
    police.position.set(5, 30, 5);
    police.add(new Mesh(new BoxGeometry(1.8, 1.4, 4)));
    const [left, right] = createBeacons(police).children;
    expect(left!.position.y).toBeCloseTo(0.65);
    expect(left!.position.x).toBe(-right!.position.x);
  });
});
