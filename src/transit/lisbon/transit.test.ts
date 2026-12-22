import * as THREE from "three";
import { afterAll, describe, expect, it } from "vitest";
import type { TerrainSampler } from "../../contracts";
import { createLisbonTransit, TRAM_28E } from "./index";

const terrain = { getHeightAt: () => 0 } as unknown as TerrainSampler;
const scene = new THREE.Scene();
const transit = createLisbonTransit(scene, terrain);

afterAll(() => {
  transit.dispose();
});

describe("transit traffic obstacles", () => {
  it("covers every tram car with discs and leaves ferries out", () => {
    const discs = transit.trafficObstacles();
    // Six 28E trams and two Glória cars, three discs each; ferries stay on the river.
    expect(discs).toHaveLength((transit.tramCars.length + 2) * 3);
    expect(discs.every((disc) => disc.transit && disc.radiusM > 1.1)).toBe(true);
    for (const car of transit.tramCars) {
      const near = discs.filter(
        (disc) => Math.hypot(disc.position.x - car.x, disc.position.z - car.z) < disc.radiusM + 4,
      );
      expect(near.length).toBeGreaterThanOrEqual(3);
    }
  });

  it("spans the car length along its heading", () => {
    const car = transit.tramCars[0]!;
    const discs = transit
      .trafficObstacles()
      .filter((disc) => Math.hypot(disc.position.x - car.x, disc.position.z - car.z) < 5);
    const forward = { x: -Math.sin(car.heading), z: -Math.cos(car.heading) };
    const along = discs.map(
      (disc) => (disc.position.x - car.x) * forward.x + (disc.position.z - car.z) * forward.z,
    );
    expect(Math.min(...along)).toBeLessThan(-2);
    expect(Math.max(...along)).toBeGreaterThan(2);
    expect(TRAM_28E.points.length).toBeGreaterThan(10);
  });
});
