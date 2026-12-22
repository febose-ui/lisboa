import { describe, expect, it } from "vitest";
import type { RoadEdge, Vec2 } from "../../contracts";
import { arcKey, findDeadEnds } from "./dead-ends";

function street(from: string, to: string, a: Vec2, b: Vec2, oneway: RoadEdge["oneway"] = "both") {
  return {
    id: `${from}-${to}`,
    from,
    to,
    points: [
      { ...a, y: 0 },
      { ...b, y: 0 },
    ],
    class: "residential",
    lanes: 2,
    oneway,
    speedKph: 30,
    layer: 0,
    bridge: false,
    tunnel: false,
  } satisfies RoadEdge;
}

const square = [
  street("a", "b", { x: 0, z: 0 }, { x: 50, z: 0 }),
  street("b", "c", { x: 50, z: 0 }, { x: 50, z: 50 }),
  street("c", "d", { x: 50, z: 50 }, { x: 0, z: 50 }),
  street("d", "a", { x: 0, z: 50 }, { x: 0, z: 0 }),
];

describe("findDeadEnds", () => {
  it("leaves a block that cars can circle alone", () => {
    expect(findDeadEnds(square)).toEqual(new Set());
  });

  it("marks the whole way into a cul-de-sac, but not the way out", () => {
    const first = street("b", "e", { x: 50, z: 0 }, { x: 90, z: 0 });
    const second = street("e", "f", { x: 90, z: 0 }, { x: 120, z: 0 });
    expect(findDeadEnds([...square, first, second])).toEqual(
      new Set([arcKey(first, "forward"), arcKey(second, "forward")]),
    );
  });

  it("does not count a hairpin into a side street as a way on", () => {
    const hairpin = street("e", "g", { x: 90, z: 0 }, { x: 60, z: -4 }, "forward");
    const into = street("b", "e", { x: 50, z: 0 }, { x: 90, z: 0 });
    expect(findDeadEnds([...square, into, hairpin])).toContain(arcKey(into, "forward"));
  });
});
