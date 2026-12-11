import { describe, expect, it } from "vitest";
import type { RoadEdge, WorldChunk } from "../contracts";
import { createFootpathNetwork, createStreamedFootRouter, routeOnFoot } from "./footpath";

function edge(
  id: string,
  from: string,
  to: string,
  points: readonly (readonly [number, number])[],
  overrides: Partial<RoadEdge> = {},
): RoadEdge {
  return {
    id,
    from,
    to,
    points: points.map(([x, z]) => ({ x, y: 0, z })),
    class: "residential",
    lanes: 2,
    oneway: "both",
    speedKph: 30,
    layer: 0,
    bridge: false,
    tunnel: false,
    ...overrides,
  };
}

function chunk(roads: readonly RoadEdge[]): WorldChunk {
  return { roads } as unknown as WorldChunk;
}

/**
 * A square block of streets: A(0,0) B(40,0) C(40,40) D(0,40), plus a diagonal
 * pedestrian shortcut is deliberately absent so a route from the south edge to
 * the north edge must travel around the block instead of through it.
 */
function squareNetwork() {
  const roads = [
    edge("ab", "a", "b", [
      [0, 0],
      [40, 0],
    ]),
    edge("bc", "b", "c", [
      [40, 0],
      [40, 40],
    ]),
    edge("cd", "c", "d", [
      [40, 40],
      [0, 40],
    ]),
    edge("da", "d", "a", [
      [0, 40],
      [0, 0],
    ]),
  ];
  return createFootpathNetwork([chunk(roads)]);
}

describe("footpath routing", () => {
  it("routes around a block instead of straight through it", () => {
    const network = squareNetwork();
    const route = routeOnFoot(network, { x: 20, z: 0 }, { x: 20, z: 40 });
    expect(route).toBeDefined();
    expect(route![0]).toEqual({ x: 20, z: 0 });
    expect(route![route!.length - 1]).toEqual({ x: 20, z: 40 });
    // The path must touch one of the corners: it cannot cross the block interior.
    const corners: readonly (readonly [number, number])[] = [
      [0, 0],
      [40, 0],
      [40, 40],
      [0, 40],
    ];
    const cornerHits = corners.filter(([cx, cz]) =>
      route!.some((p) => Math.hypot(p.x - cx, p.z - cz) < 1),
    );
    expect(cornerHits.length).toBeGreaterThanOrEqual(2);
    // No interior point far from every street.
    for (const point of route!) {
      const clear =
        Math.min(point.x, 40 - point.x) < 1.2 ||
        Math.min(point.z, 40 - point.z) < 1.2 ||
        point.x < 0.2 ||
        point.x > 39.8;
      // The first and last entries are the raw off-road endpoints.
      if (point === route![0] || point === route![route!.length - 1]) continue;
      expect(clear).toBe(true);
    }
  });

  it("routes along the same edge when start and goal share it", () => {
    const network = squareNetwork();
    const route = routeOnFoot(network, { x: 5, z: 0.4 }, { x: 30, z: 0.3 });
    expect(route).toBeDefined();
    const xs = route!.map((p) => p.x);
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(4.9);
    expect(Math.max(...xs)).toBeLessThanOrEqual(30.1);
    for (const point of route!) expect(Math.abs(point.z)).toBeLessThan(1);
  });

  it("ignores one-way restrictions for people on foot", () => {
    const oneWay = edge(
      "oneway",
      "a",
      "b",
      [
        [0, 0],
        [40, 0],
      ],
      { oneway: "forward" },
    );
    const back = edge("bc", "b", "c", [
      [40, 0],
      [40, 10],
    ]);
    const network = createFootpathNetwork([chunk([oneWay, back])]);
    // From x=35 back to x=5 means walking against the one-way direction.
    const route = routeOnFoot(network, { x: 35, z: 0 }, { x: 5, z: 0 });
    expect(route).toBeDefined();
    expect(route![route!.length - 1]).toEqual({ x: 5, z: 0 });
  });

  it("skips motorways, tunnels and bridges", () => {
    const motorway = edge(
      "m1",
      "a",
      "b",
      [
        [0, 0],
        [40, 0],
      ],
      { class: "motorway" },
    );
    const bridge = edge(
      "b1",
      "b",
      "c",
      [
        [40, 0],
        [80, 0],
      ],
      { bridge: true },
    );
    const tunnel = edge(
      "t1",
      "c",
      "d",
      [
        [80, 0],
        [120, 0],
      ],
      { tunnel: true },
    );
    expect(createFootpathNetwork([chunk([motorway, bridge, tunnel])]).edges).toHaveLength(0);
  });

  it("returns undefined when nothing walkable is nearby", () => {
    const network = squareNetwork();
    expect(routeOnFoot(network, { x: 500, z: 500 }, { x: 20, z: 40 })).toBeUndefined();
  });

  it("prefers the shorter side of the block", () => {
    const network = squareNetwork();
    // Start near corner A on edge ab; goal near corner A on edge da. Both share node a,
    // but the edges differ. Shortest path should go via corner A (short) not around B,C.
    const route = routeOnFoot(network, { x: 2, z: 0 }, { x: 0, z: 2 });
    expect(route).toBeDefined();
    let total = 0;
    for (let i = 1; i < route!.length; i += 1) {
      total += Math.hypot(route![i]!.x - route![i - 1]!.x, route![i]!.z - route![i - 1]!.z);
    }
    expect(total).toBeLessThan(20);
  });

  it("reuses the streamed network until the loaded chunks change", () => {
    const south = chunk([
      edge("ab", "a", "b", [
        [0, 0],
        [40, 0],
      ]),
    ]);
    const east = chunk([
      edge("bc", "b", "c", [
        [40, 0],
        [40, 40],
      ]),
    ]);
    let loaded = [south];
    let reads = 0;
    const route = createStreamedFootRouter(() => {
      reads += 1;
      return loaded;
    });
    expect(route({ x: 5, z: 0 }, { x: 40, z: 30 })?.at(-1)).toEqual({ x: 40, z: 30 });
    // Only the southern street is loaded, so the goal snaps to its far end.
    const before = route({ x: 5, z: 0 }, { x: 40, z: 30 })!;
    expect(before.some(({ z }) => z > 1 && z < 29)).toBe(false);
    loaded = [south, east];
    const after = route({ x: 5, z: 0 }, { x: 40, z: 30 })!;
    expect(after.some(({ x, z }) => Math.abs(x - 40) < 0.1 && z > 10 && z < 29)).toBe(true);
    expect(reads).toBe(3);
  });
});
