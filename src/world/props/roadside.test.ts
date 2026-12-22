import { describe, expect, it } from "vitest";
import type { RoadEdge, TravelDirection } from "../../contracts";
import { headingToRoad, signalPose } from "./roadside";

const nodes: Record<string, [number, number]> = {
  west: [-60, 0],
  middle: [-20, 0],
  cross: [0, 0],
  east: [60, 0],
  north: [0, -60],
  south: [0, 60],
};

function edge(from: string, to: string, oneway: TravelDirection = "both"): RoadEdge {
  const at = (name: string) => ({ x: nodes[name]![0], y: 0, z: nodes[name]![1] });
  return {
    id: `${from}-${to}`,
    from,
    to,
    points: [at(from), at(to)],
    class: "residential",
    lanes: 2,
    oneway,
    speedKph: 30,
    layer: 0,
    bridge: false,
    tunnel: false,
  };
}

const crossroads = [
  edge("west", "middle"),
  edge("middle", "cross"),
  edge("cross", "east"),
  edge("north", "cross"),
  edge("cross", "south"),
];

describe("roadside furniture", () => {
  it("swings a lamp over the street it lights", () => {
    // South of an east-west street, so the arm points north (-Z).
    expect(Math.cos(headingToRoad({ x: -40, z: 6 }, crossroads)!)).toBeCloseTo(-1);
    expect(Math.cos(headingToRoad({ x: -40, z: -6 }, crossroads)!)).toBeCloseTo(1);
    expect(headingToRoad({ x: -40, z: 40 }, crossroads)).toBeUndefined();
  });

  it("stands a signal on the right-hand kerb, facing traffic bound for the junction", () => {
    // Eastbound traffic arrives from the west: right is south, and the lens looks west.
    const west = signalPose({ x: -10, z: 0 }, crossroads);
    expect(west.z).toBeGreaterThan(2.9);
    expect(west.x).toBeCloseTo(-10);
    expect(Math.sin(west.heading)).toBeCloseTo(-1);
    // The same kerb rule mirrored on the other side of the crossing.
    const east = signalPose({ x: 10, z: 0 }, crossroads);
    expect(east.z).toBeLessThan(-2.9);
    expect(Math.sin(east.heading)).toBeCloseTo(1);
  });

  it("follows one-way traffic and leaves a signal already on the kerb alone", () => {
    const pose = signalPose({ x: -40, z: 5 }, [edge("west", "middle", "reverse")]);
    expect(pose).toMatchObject({ x: -40, z: 5 });
    expect(Math.sin(pose.heading)).toBeCloseTo(1);
  });

  it("keeps a signal that has no road", () => {
    expect(signalPose({ x: 500, z: 500 }, crossroads)).toEqual({ x: 500, z: 500, heading: 0 });
  });
});
