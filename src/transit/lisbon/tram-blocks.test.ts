import { describe, expect, it } from "vitest";
import { tramBlocks } from "../../../tools/osm/tram-blocks";
import { tramService, TRAM_28E } from "./index";
import { createLineService, polylinePath, type LineCar } from "./line-service";
import { TRAM_HALF_LENGTH as length, TRAM_HALF_WIDTH as width } from "./models";
import data from "./tram-blocks.json";

function overlap(a: LineCar, b: LineCar) {
  const x = b.x - a.x,
    z = b.z - a.z;
  if (x * x + z * z > 4 * (length ** 2 + width ** 2)) return false;
  const dot = Math.abs(Math.cos(a.heading - b.heading)),
    cross = Math.abs(Math.sin(a.heading - b.heading));
  const test = (h: number) =>
    Math.abs(x * Math.sin(h) + z * Math.cos(h)) < length * (1 + dot) + width * cross &&
    Math.abs(x * Math.cos(h) - z * Math.sin(h)) < width * (1 + dot) + length * cross;
  return test(a.heading) && test(b.heading);
}

describe("28E shared rails", () => {
  const path = polylinePath(TRAM_28E.points);
  it("keeps the baked approach limits aligned with the actual rails and car dimensions", () => {
    expect(tramBlocks(path, length, width)).toEqual(data.blocks);
    for (const block of data.blocks) {
      expect(block.start).toBeGreaterThan(32);
      expect(block.otherEnd).toBeLessThan(path.length - 32);
    }
  });
  it("holds an opposing tram even when it would normally creep through a traffic jam", () => {
    const service = createLineService({
      path,
      loop: true,
      blocks: data.blocks,
      stations: [],
      cars: [
        { id: "occupied", direction: 1, distance: 4234 },
        { id: "approach", direction: 1, distance: 6910 },
      ],
      cruiseMps: 6.5,
    });
    const [occupied, approach] = service.cars as readonly LineCar[];
    occupied!.dwell = 35;
    approach!.creep = 60;
    for (let t = 0; t < 340; t++) service.step(0.1);
    expect(approach!.blocked).toBe(true);
    expect(approach!.distance).toBeLessThan(6938);
    for (let t = 0; t < 300; t++) service.step(0.1);
    expect(approach!.distance).toBeGreaterThan(6938);
  });
  function audit(steps: number, obstructed: boolean) {
    const service = tramService(path);
    const runs = service.cars.map((car) => ({ car, last: car.distance, metres: 0 }));
    for (let tick = 0; tick < steps; tick++) {
      const parked =
        obstructed && tick % 7000 < 1200
          ? [path.at(6000 + ((1800 * Math.floor(tick / 7000)) % 8000))]
          : [];
      const traffic = obstructed && tick % 1000 < 200 ? [path.at(4234)] : [];
      service.step(0.1, parked, traffic);
      for (const run of runs) {
        const { car } = run;
        run.metres += (car.distance - run.last + path.length) % path.length;
        run.last = car.distance;
        for (const other of service.cars)
          if (other.id > car.id && overlap(car, other))
            throw Error(`${car.id} overlaps ${other.id} after ${tick / 10}s`);
      }
    }
    return Math.min(...runs.map((run) => run.metres)) / path.length;
  }
  it("completes a circuit without contact, including the original conflict at 325 s", () => {
    expect(audit(32000, false)).toBeGreaterThan(1);
  });
  if (process.env.LISBOA_TRANSIT_SOAK)
    it("keeps all six trams moving during long shared-track runs", { timeout: 60000 }, () => {
      expect(audit(108000, false)).toBeGreaterThan(3.9);
      expect(audit(216000, true)).toBeGreaterThan(7);
    });
});
