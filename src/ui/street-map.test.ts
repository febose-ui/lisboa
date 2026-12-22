import { describe, expect, it } from "vitest";
import type { RoadEdge } from "../contracts";
import { nearestStreet } from "./street-map";

function road(name: string, z: number): RoadEdge {
  return {
    id: name,
    name,
    class: "residential",
    speedKph: 30,
    lanes: 1,
    layer: 0,
    bridge: false,
    tunnel: false,
    oneway: "both",
    from: "a",
    to: "b",
    points: [
      { x: 0, y: 0, z },
      { x: 100, y: 0, z },
    ],
  };
}

describe("street names", () => {
  it("uses distance to a segment, excluding tunnels and unnamed paths", () => {
    const streets = [
      road("", 0),
      { ...road("Tunnel", 0), tunnel: true },
      road("Far", 10),
      road("Near", 3),
    ];
    expect(nearestStreet(streets, { x: 50, z: 0 })).toEqual({ name: "Near", distance: 3 });
  });
  it("stops at endpoints and handles repeated points", () => {
    const lane = road("Lane", 0);
    const point = lane.points[0]!;
    expect(nearestStreet([lane], { x: 150, z: 0 }).name).toBeUndefined();
    expect(nearestStreet([{ ...lane, points: [point, point] }], { x: -3, z: 4 })).toEqual({
      name: "Lane",
      distance: 5,
    });
  });
});
