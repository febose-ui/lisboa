import { describe, expect, it } from "vitest";
import type { GeoArea, RoadEdge, Vec2, WorldChunk } from "../contracts";
import { insideBuilding } from "../game/placement";
import { buskerGeometry, planBuskers } from "./lisbon-buskers";

const road = (id: string, points: [number, number][], cls: RoadEdge["class"]): RoadEdge => ({
  id,
  from: `${id}:a`,
  to: `${id}:b`,
  points: points.map(([x, z]) => ({ x, y: 4, z })),
  class: cls,
  lanes: cls === "pedestrian" ? 0 : 2,
  oneway: "both",
  speedKph: 30,
  layer: 0,
  bridge: false,
  tunnel: false,
});
const block = (minX: number, minZ: number, maxX: number, maxZ: number): GeoArea => ({
  id: `b${minX}`,
  tags: { building: "yes" },
  footprint: {
    outer: [
      { x: minX, z: minZ },
      { x: maxX, z: minZ },
      { x: maxX, z: maxZ },
      { x: minX, z: maxZ },
    ],
    holes: [],
  },
});

// A pedestrian street running north–south between two blocks, plus a car street.
const chunk = {
  id: "t",
  bounds: { minX: -100, maxX: 100, minZ: -100, maxZ: 100 },
  roads: [
    road(
      "way/1",
      [
        [0, -80],
        [0, 80],
      ],
      "pedestrian",
    ),
    road(
      "way/2",
      [
        [-90, 0],
        [-20, 0],
      ],
      "residential",
    ),
    road(
      "way/3",
      [
        [40, 10],
        [40, 18],
      ],
      "pedestrian",
    ),
  ],
  buildings: [block(-30, -90, -6, 90), block(6, -90, 30, 90)],
} as unknown as WorldChunk;

describe("street musicians (R7 C9)", () => {
  it("stands one musician on the paving of a long pedestrian street, facing it", () => {
    const spots = planBuskers(chunk, [chunk], () => "alfama");
    expect(spots).toHaveLength(1);
    const [spot] = spots;
    expect(spot!.id).toBe("busker:way/1");
    expect(Math.abs(spot!.x)).toBeGreaterThan(0.8);
    expect(Math.abs(spot!.x)).toBeLessThan(6);
    expect(insideBuilding([chunk], spot!, 0.5)).toBe(false);
    // Facing (−sin h, −cos h) points back towards x = 0.
    const facing: Vec2 = { x: -Math.sin(spot!.heading), z: -Math.cos(spot!.heading) };
    expect(Math.sign(facing.x)).toBe(-Math.sign(spot!.x));
  });

  it("takes the other side of the street when a wall hugs the first", () => {
    for (const wall of [block(1, -90, 30, 90), block(-30, -90, -1, 90)]) {
      const narrow = { ...chunk, buildings: [wall] } as unknown as WorldChunk;
      const [spot] = planBuskers(narrow, [narrow], () => "alfama");
      expect(spot).toBeDefined();
      expect(insideBuilding([narrow], spot!, 1)).toBe(false);
    }
    const shut = { ...chunk, buildings: [block(-30, -90, -1, 90), block(1, -90, 30, 90)] };
    expect(planBuskers(shut as unknown as WorldChunk, [], () => "alfama")).toHaveLength(1);
    expect(
      planBuskers(shut as unknown as WorldChunk, [shut as unknown as WorldChunk], () => "alfama"),
    ).toHaveLength(0);
  });

  it("plays only in the music districts", () => {
    expect(planBuskers(chunk, [chunk], () => "belem")).toHaveLength(0);
    expect(planBuskers(chunk, [chunk], () => "baixa").length).toBeGreaterThan(0);
  });

  it("builds a guitarist and an accordion player with an open case", () => {
    for (const instrument of ["guitar", "accordion"] as const) {
      const geometry = buskerGeometry({ id: `x-${instrument}`, instrument });
      geometry.computeBoundingBox();
      const box = geometry.boundingBox!;
      expect(box.max.y).toBeGreaterThan(1.65);
      expect(box.max.y).toBeLessThan(1.85);
      // The case lies in front (−Z) of the figure.
      expect(box.min.z).toBeLessThan(-0.65);
      expect(geometry.getAttribute("color")).toBeDefined();
      geometry.dispose();
    }
  });
});
