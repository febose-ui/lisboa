import { describe, expect, it } from "vitest";
import type { RoadEdge } from "../../contracts";
import { createFixtureRoadGraph, createTrafficFixture } from "./fixtures";
import { createLanePath, laneCountFor, laneOffsetFor, projectOnLane, sampleLane } from "./lane";
import { createTrafficSystem } from "./system";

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
    expect(laneOffsetFor(edge({ lanes: 1 }), "forward", 0, 3)).toBe(0);
    expect(laneOffsetFor(edge({ lanes: 0 }), "forward", 0, 3)).toBe(0);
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

  it("shifts the directional divider and keeps all asymmetric lane centres inside the carriageway", () => {
    const straight = edge({ lanes: 6 });
    const mapped = { forward: 2, reverse: 4 };
    const forward = [0, 1].map((lane) => createLanePath(straight, "forward", lane, 3, mapped));
    const reverse = [0, 1, 2, 3].map((lane) =>
      createLanePath(straight, "reverse", lane, 3, mapped),
    );

    expect(forward.map((path) => path.laneCount)).toEqual([2, 2]);
    expect(reverse.map((path) => path.laneCount)).toEqual([4, 4, 4, 4]);
    expect(forward.map((path) => path.offsetM)).toEqual([4.5, 7.5]);
    expect(reverse.map((path) => path.offsetM)).toEqual([-1.5, 1.5, 4.5, 7.5]);
    expect(forward.map((path) => path.points[0]?.x)).toEqual([4.5, 7.5]);
    expect(reverse.map((path) => path.points[0]?.x)).toEqual([1.5, -1.5, -4.5, -7.5]);
    expect(forward[0]?.points[0]?.z).toBe(0);
    expect(reverse[0]?.points[0]?.z).toBe(-100);
  });

  it("keeps fallback and one-way lane positions when a mapped split is unusable", () => {
    const straight = edge({ lanes: 3 });
    const mismatched = { forward: 2, reverse: 2 };
    const fractional = { forward: 1.5, reverse: 1.5 };
    expect(laneCountFor(straight, "forward", mismatched)).toBe(2);
    expect(laneCountFor(straight, "reverse", mismatched)).toBe(1);
    expect(laneOffsetFor(straight, "reverse", 0, 3, mismatched)).toBe(1.5);
    expect(laneCountFor(straight, "reverse", fractional)).toBe(1);

    const oneway = edge({ lanes: 4, oneway: "reverse" });
    const mapped = { forward: 1, reverse: 3 };
    expect(laneCountFor(oneway, "forward", mapped)).toBe(0);
    expect(laneCountFor(oneway, "reverse", mapped)).toBe(4);
    expect(createLanePath(oneway, "reverse", 0, 3, mapped).points[0]?.x).toBe(4.5);
  });

  it("uses the directional lane resolver for spawning and reporting traffic", () => {
    const fixture = createTrafficFixture("straight");
    const graph = createFixtureRoadGraph({
      ...fixture.data,
      edges: fixture.data.edges.map((road) => ({ ...road, lanes: 6 })),
    });
    const system = createTrafficSystem({
      graph,
      vehicles: fixture.vehicles,
      clock: fixture.clock,
      config: { laneWidthM: 3 },
      directionalLanes: (road) =>
        road.id === "straight:road" ? { forward: 2, reverse: 4 } : undefined,
    });
    const forward = system.spawn({ edgeId: "straight:road", direction: "forward", lane: 8 });
    const reverse = system.spawn({ edgeId: "straight:road", direction: "reverse" });

    expect(system.state.vehicles.find((vehicle) => vehicle.id === forward)).toMatchObject({
      lane: 1,
      laneCount: 2,
      position: { x: 7.5, z: 0 },
    });
    expect(system.state.vehicles.find((vehicle) => vehicle.id === reverse)).toMatchObject({
      lane: 0,
      laneCount: 4,
      position: { x: 1.5, z: -400 },
    });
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
