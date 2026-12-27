import { describe, expect, it } from "vitest";
import type { GeoArea, RoadEdge, Vec2, WorldChunk } from "../contracts";
import { fitFacade, fitGarageDoor, garageFrontGeometry } from "./lisbon-garages";

const road = (
  id: string,
  points: [number, number][],
  cls: RoadEdge["class"] = "residential",
): RoadEdge => ({
  id,
  from: `${id}:a`,
  to: `${id}:b`,
  points: points.map(([x, z]) => ({ x, y: 0, z })),
  class: cls,
  lanes: 2,
  oneway: "both",
  speedKph: 30,
  layer: 0,
  bridge: false,
  tunnel: false,
});
const block = (
  id: string,
  minX: number,
  minZ: number,
  maxX: number,
  maxZ: number,
  clockwise = false,
): GeoArea => {
  const ring: Vec2[] = [
    { x: minX, z: minZ },
    { x: maxX, z: minZ },
    { x: maxX, z: maxZ },
    { x: minX, z: maxZ },
  ];
  return {
    id,
    tags: { building: "yes" },
    footprint: { outer: clockwise ? ring.reverse() : ring, holes: [] },
  };
};
const chunk = (buildings: GeoArea[], roads: RoadEdge[]) =>
  ({
    id: "t",
    bounds: { minX: -200, maxX: 200, minZ: -200, maxZ: 200 },
    buildings,
    roads,
  }) as unknown as WorldChunk;
const site = { id: "g", name: "Oficina Teste", anchor: { x: 0, z: 0 }, costEur: 150 };

describe("repaint garage doors (R7 C10)", () => {
  it("fits the door to the wall facing the street, whatever the ring winding", () => {
    for (const clockwise of [false, true]) {
      // Block north of a street running along z = 7; its south wall is z = 0.
      const tile = chunk(
        [block("b", -20, -20, 20, 0, clockwise)],
        [
          road("s", [
            [-60, 7],
            [60, 7],
          ]),
        ],
      );
      const garage = fitGarageDoor(site, [tile])!;
      expect(garage).toBeDefined();
      expect(garage.door.z).toBeGreaterThan(0);
      expect(garage.door.z).toBeLessThan(1);
      // Facing (−sin h, −cos h) points south, towards the street.
      expect(-Math.cos(garage.heading)).toBeCloseTo(1, 5);
    }
  });

  it("needs a drivable street in front", () => {
    const footway = chunk(
      [block("b", -20, -20, 20, 0)],
      [
        road(
          "p",
          [
            [-60, 7],
            [60, 7],
          ],
          "pedestrian",
        ),
      ],
    );
    expect(fitGarageDoor(site, [footway])).toBeUndefined();
    const far = chunk(
      [block("b", -20, -20, 20, 0)],
      [
        road("s", [
          [-60, 40],
          [60, 40],
        ]),
      ],
    );
    expect(fitGarageDoor(site, [far])).toBeUndefined();
  });

  it("fits a front door onto a pedestrian square for the enterable places (R7 C12)", () => {
    const square = chunk(
      [block("b", -20, -20, 20, 0)],
      [
        road(
          "p",
          [
            [-60, 7],
            [60, 7],
          ],
          "pedestrian",
        ),
      ],
    );
    const door = fitFacade({ x: 0, z: 0 }, [square], {
      classes: new Set(["pedestrian", "footway"]),
      minWall: 2.4,
    })!;
    expect(door).toBeDefined();
    expect(door.door.z).toBeGreaterThan(0);
    expect(-Math.cos(door.heading)).toBeCloseTo(1, 5);
    // A wall shorter than the door is skipped.
    expect(
      fitFacade({ x: 0, z: 0 }, [square], { classes: new Set(["pedestrian"]), minWall: 60 }),
    ).toBeUndefined();
  });

  it("builds a roller door taller than a car", () => {
    const geometry = garageFrontGeometry();
    geometry.computeBoundingBox();
    expect(geometry.boundingBox!.max.y).toBeGreaterThan(3.3);
    expect(geometry.boundingBox!.max.x - geometry.boundingBox!.min.x).toBeGreaterThan(3.4);
    geometry.dispose();
  });
});
