import { describe, expect, it } from "vitest";
import type { RoadEdge } from "../../contracts";
import { createLanePath, laneCountFor, laneOffsetFor, projectOnLane, sampleLane } from "./lane";

function edge(overrides: Partial<RoadEdge> = {}): RoadEdge {
  return {
    id: "test:edge",
    from: "a",
    to: "b",
    points: [
      { x: 0, y: 0, z: 0 },
      { x: 0, y: 0, z: -100 },
    ],
    class: "secondary",
    lanes: 4,
    oneway: "both",
    speedKph: 50,
    layer: 0,
    bridge: false,
    tunnel: false,
    ...overrides,
  };
}

describe("lane geometry", () => {
  it("splits marked lanes by travel direction", () => {
    expect(laneCountFor(edge({ lanes: 4, oneway: "both" }), "forward")).toBe(2);
    expect(laneCountFor(edge({ lanes: 4, oneway: "both" }), "reverse")).toBe(2);
    expect(laneCountFor(edge({ lanes: 3, oneway: "both" }), "forward")).toBe(2);
    expect(laneCountFor(edge({ lanes: 3, oneway: "both" }), "reverse")).toBe(1);
    expect(laneCountFor(edge({ lanes: 2, oneway: "forward" }), "forward")).toBe(2);
    expect(laneCountFor(edge({ lanes: 2, oneway: "forward" }), "reverse")).toBe(0);
    expect(laneCountFor(edge({ lanes: 2, oneway: "reverse" }), "reverse")).toBe(2);
  });

  it("keeps two-way lanes on the right of travel and reverses the side", () => {
    const straight = edge({ lanes: 2 });
    expect(laneOffsetFor(straight, "forward", 0, 3)).toBe(1.5);
    const forward = createLanePath(straight, "forward", 0, 3);
    const reverse = createLanePath(straight, "reverse", 0, 3);
    expect(forward.points[0]?.x).toBeCloseTo(1.5, 6);
    expect(reverse.points[0]?.x).toBeCloseTo(-1.5, 6);
    expect(forward.points[0]?.z).toBeCloseTo(0, 6);
    expect(reverse.points[0]?.z).toBeCloseTo(-100, 6);
    expect(forward.lengthM).toBeCloseTo(100, 6);
    expect(reverse.lengthM).toBeCloseTo(100, 6);
  });

  it("centres one-way lanes on the centreline", () => {
    const oneway = edge({ lanes: 2, oneway: "forward" });
    expect(laneOffsetFor(oneway, "forward", 0, 3)).toBeCloseTo(-1.5, 6);
    expect(laneOffsetFor(oneway, "forward", 1, 3)).toBeCloseTo(1.5, 6);
    const path = createLanePath(oneway, "forward", 0, 3);
    expect(path.points[0]?.x).toBeCloseTo(-1.5, 6);
  });

  it("samples heading with the contract convention and projects progress", () => {
    const path = createLanePath(edge({ lanes: 2 }), "forward", 0, 3);
    const middle = sampleLane(path, 50);
    expect(middle.position.x).toBeCloseTo(1.5, 6);
    expect(middle.position.z).toBeCloseTo(-50, 6);
    expect(middle.heading).toBeCloseTo(0, 6);
    const reversePath = createLanePath(edge({ lanes: 2 }), "reverse", 0, 3);
    expect(Math.abs(sampleLane(reversePath, 50).heading)).toBeCloseTo(Math.PI, 6);

    const projection = projectOnLane(path, { x: 1.5 + 0.4, z: -30 });
    expect(projection.distanceM).toBeCloseTo(30, 6);
    expect(projection.lateralM).toBeCloseTo(0.4, 6);
  });

  it("clamps samples at the path ends", () => {
    const path = createLanePath(edge({ lanes: 2 }), "forward", 0, 3);
    expect(sampleLane(path, -50).position.z).toBeCloseTo(0, 6);
    expect(sampleLane(path, 500).position.z).toBeCloseTo(-100, 6);
    const projection = projectOnLane(path, { x: 1.5, z: 80 });
    expect(projection.distanceM).toBeCloseTo(0, 6);
  });
});
