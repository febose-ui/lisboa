import { expect, it } from "vitest";
import type { WorldChunk } from "../../../contracts";
import { fuelName, stationSignPosition } from "./fuel";

it("labels only fuel POIs, using the mapped brand before the operator", () => {
  const point = { id: "node/3", position: { x: 0, z: 0 } };
  expect(fuelName({ ...point, tags: { brand: "A" } })).toBeUndefined();
  expect(fuelName({ ...point, tags: { amenity: "fuel", brand: "Galp;B", operator: "A" } })).toBe(
    "GALP",
  );
  expect(fuelName({ ...point, tags: { amenity: "fuel", operator: "Área" } })).toBe("ÁREA");
});

it("faces approaching traffic without placing the sign in a house or a traffic lane", () => {
  const block = {
    bounds: { minX: -30, maxX: 30, minZ: -30, maxZ: 30 },
    buildings: [
      {
        tags: {},
        footprint: {
          outer: [
            { x: 4, z: -3 },
            { x: 20, z: -3 },
            { x: 20, z: 3 },
            { x: 4, z: 3 },
          ],
          holes: [],
        },
      },
    ],
    roads: [
      {
        class: "residential",
        layer: 0,
        lanes: 2,
        points: [
          { x: 0, z: 30 },
          { x: 0, z: -30 },
        ],
      },
    ],
  } as unknown as WorldChunk;
  const pose = stationSignPosition({ x: 9, z: 0 }, [block])!;
  expect(pose.x).toBeGreaterThan(4);
  expect(Math.abs(pose.z)).toBeGreaterThanOrEqual(4);
  expect(Math.abs(Math.sin(pose.heading))).toBeLessThan(0.01);
  expect(stationSignPosition({ x: 0, z: 0 }, [])).toBeUndefined();
});
