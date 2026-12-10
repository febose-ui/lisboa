import { describe, expect, it } from "vitest";
import type { GeoRoad, RoadEdge, RoadGraphData } from "../../contracts";
import {
  buildRoadGraph,
  buildWorld,
  parseBridgeDeckProfiles,
  type BridgeDeckProfile,
} from "./index";
import {
  BRIDGE_FIXTURE_COLUMNS,
  BRIDGE_FIXTURE_ROWS,
  createBridgeApproachFixture,
} from "../../../tools/chunks/fixture";

const fixture = createBridgeApproachFixture();

const DECK_PROFILES: readonly BridgeDeckProfile[] = [
  { roadId: "bridge-test/deck", startY: 60, endY: 64 },
  { roadId: "bridge-test/reverse-deck", startY: 40 },
];

function horizontalLength(edge: RoadEdge): number {
  const first = edge.points[0]!;
  const last = edge.points[edge.points.length - 1]!;
  return Math.hypot(last.x - first.x, last.z - first.z);
}

/** One-way-aware reachability over serialized contract edges. */
function reachable(data: RoadGraphData, start: string): ReadonlySet<string> {
  const incident = new Map<string, RoadEdge[]>();
  for (const edge of data.edges) {
    for (const nodeId of [edge.from, edge.to]) {
      const list = incident.get(nodeId);
      if (list) list.push(edge);
      else incident.set(nodeId, [edge]);
    }
  }
  const seen = new Set<string>([start]);
  const queue = [start];
  let head = 0;
  while (head < queue.length) {
    const nodeId = queue[head];
    head += 1;
    if (nodeId === undefined) break;
    for (const edge of incident.get(nodeId) ?? []) {
      let next: string | undefined;
      if (edge.from === nodeId && edge.oneway !== "reverse") next = edge.to;
      else if (edge.to === nodeId && edge.oneway !== "forward") next = edge.from;
      if (!next || seen.has(next)) continue;
      seen.add(next);
      queue.push(next);
    }
  }
  return seen;
}

function edgesFor(data: RoadGraphData, roadId: string): readonly RoadEdge[] {
  return data.edges.filter((edge) => edge.id.startsWith(`${roadId}#`));
}

it("keeps an aligned one-way surface road connected through a mapped layer change", () => {
  const approach = (
    id: string,
    from: string,
    to: string,
    startX: number,
    endX: number,
    layer: number,
  ): GeoRoad => ({
    id,
    nodeIds: [from, to],
    points: [
      { x: startX, z: 100 },
      { x: endX, z: 100 },
    ],
    tags: { name: "Duarte Pacheco" },
    class: "trunk",
    lanes: 2,
    oneway: "forward",
    speedKph: 70,
    layer,
    bridge: false,
    tunnel: false,
  });
  const upper = approach("way/1", "west", "join", 80, 120, 1);
  const lower = approach("way/2", "join", "east", 120, 190, 0);
  const data = buildRoadGraph({ ...fixture, roads: [upper, lower] }).data;
  expect(reachable(data, "n:west@1").has("n:east@0")).toBe(true);
  expect(reachable(data, "n:east@0").has("n:west@1")).toBe(false);
  expect(edgesFor(data, "way/1")[0]?.to).toBe("n:join@0");
  const separate = buildRoadGraph({
    ...fixture,
    roads: [upper, { ...lower, tags: { name: "Side street" } }],
  }).data;
  expect(reachable(separate, "n:west@1").has("n:east@0")).toBe(false);
});

describe("bridge graph connectivity", () => {
  const graph = buildRoadGraph(fixture);
  const data = graph.data;
  const ramps = data.edges.filter((edge) => edge.id.startsWith("ramp:"));

  it("connects a shared OSM bridge terminal with a non-zero-length ramp", () => {
    const deckRamps = ramps.filter((edge) => edge.id.includes("bridge-test/deck"));
    expect(deckRamps).toHaveLength(2);
    for (const ramp of deckRamps) {
      expect(ramp.bridge).toBe(false);
      expect(ramp.layer).toBe(1);
      expect(ramp.class).toBe("primary");
      expect(horizontalLength(ramp)).toBeGreaterThan(0);
      expect(ramp.points[0]!.y).not.toBe(ramp.points[1]!.y);
    }

    // No edge anywhere in the graph may collapse to a zero-length drive edge.
    for (const edge of data.edges) {
      for (let index = 1; index < edge.points.length; index += 1) {
        const previous = edge.points[index - 1]!;
        const current = edge.points[index]!;
        expect(
          Math.hypot(current.x - previous.x, current.z - previous.z),
          `${edge.id} point ${index}`,
        ).toBeGreaterThan(1e-6);
      }
    }

    const westGround = "n:bridge-test/west@0";
    const eastGround = "n:bridge-test/east@0";
    expect(westGround).not.toBe(eastGround);
    expect(reachable(data, westGround).has(eastGround)).toBe(true);
    expect(reachable(data, eastGround).has(westGround)).toBe(false);

    const westRamp = deckRamps.find((edge) => edge.from === westGround || edge.to === westGround)!;
    expect(westRamp.from).toBe(westGround);
    expect(westRamp.to).toBe("n:abut:bridge-test/deck:bridge-test/west@1");
    expect(westRamp.oneway).toBe("forward");
    const eastRamp = deckRamps.find((edge) => edge.to === eastGround)!;
    expect(eastRamp.from).toBe("n:abut:bridge-test/deck:bridge-test/east@1");
    expect(eastRamp.oneway).toBe("forward");
  });

  it("preserves reverse one-way travel through both abutment ramps", () => {
    const reverseRamps = ramps.filter((edge) => edge.id.includes("bridge-test/reverse-deck"));
    expect(reverseRamps).toHaveLength(2);
    expect(reachable(data, "n:reverse/east@0").has("n:reverse/west@0")).toBe(true);
    expect(reachable(data, "n:reverse/west@0").has("n:reverse/east@0")).toBe(false);

    // Legal travel is east → west, so the west ramp leaves the deck.
    const westRamp = reverseRamps.find((edge) => edge.to === "n:reverse/west@0")!;
    expect(westRamp.from).toBe("n:abut:bridge-test/reverse-deck:reverse/west@1");
    // The east ramp enters the deck.
    const eastRamp = reverseRamps.find((edge) => edge.from === "n:reverse/east@0")!;
    expect(eastRamp.to).toBe("n:abut:bridge-test/reverse-deck:reverse/east@1");
    for (const ramp of reverseRamps) expect(ramp.oneway).toBe("forward");
  });

  it("does not join a coincident ground way with a different OSM node", () => {
    const coincident = "n:coincident/start@0";
    expect(data.nodes.some((node) => node.id === coincident)).toBe(true);
    expect(reachable(data, "n:bridge-test/west@0").has(coincident)).toBe(false);
    expect(reachable(data, coincident).has("n:bridge-test/west@0")).toBe(false);
    expect(ramps.some((edge) => edge.from === coincident || edge.to === coincident)).toBe(false);
  });

  it("keeps a layered crossing disconnected when the OSM node is not shared", () => {
    const under = "n:under-mid@0";
    const deckInterior = "n:deck-2@1";
    expect(data.nodes.some((node) => node.id === under)).toBe(true);
    expect(data.nodes.some((node) => node.id === deckInterior)).toBe(true);
    expect(reachable(data, under).has(deckInterior)).toBe(false);
    expect(reachable(data, deckInterior).has(under)).toBe(false);
    for (const edge of data.edges) {
      if (edge.from !== under && edge.to !== under) continue;
      expect(edge.layer).toBe(0);
      expect(edge.bridge).toBe(false);
    }
    expect(
      ramps.some(
        (edge) =>
          edge.id.includes("under-mid") ||
          edge.from === "n:under-mid@0" ||
          edge.to === "n:under-mid@0",
      ),
    ).toBe(false);
  });
});

describe("bridge deck elevation", () => {
  it("writes a supplied deck profile into points and nodes across tile seams", () => {
    const build = buildWorld(fixture, { bridgeProfiles: DECK_PROFILES });
    const data = build.result.roadGraph;
    const westChunk = build.result.chunks.find((chunk) => chunk.id === "0,0")!;
    const eastChunk = build.result.chunks.find((chunk) => chunk.id === "1,0")!;
    const westDeck = westChunk.roads.filter((edge) => edge.id.startsWith("bridge-test/deck#"));
    const eastDeck = eastChunk.roads.filter((edge) => edge.id.startsWith("bridge-test/deck#"));
    expect(westDeck.length).toBeGreaterThan(0);
    expect(eastDeck.length).toBeGreaterThan(0);

    const expected = (x: number) => 60 + (4 * (x - 100)) / 300;
    for (const edge of edgesFor(data, "bridge-test/deck")) {
      expect(edge.bridge).toBe(true);
      expect(edge.layer).toBe(1);
      for (const point of edge.points) {
        expect(point.y).toBeCloseTo(expected(point.x), 6);
      }
    }

    const westSeam = westDeck.find((edge) => edge.points.at(-1)?.x === 250);
    const eastSeam = eastDeck.find((edge) => edge.points[0]?.x === 250);
    expect(westSeam).toBeDefined();
    expect(eastSeam).toBeDefined();
    expect(westSeam!.to).toBe(eastSeam!.from);
    const seamNode = build.graph.nodesById.get(westSeam!.to)!;
    expect(seamNode.position.y).toBeCloseTo(62, 6);
    expect(westSeam!.points.at(-1)!.y).toBeCloseTo(62, 6);
    expect(eastSeam!.points[0]!.y).toBeCloseTo(62, 6);
    expect(build.graph.seamNodeIds).toContain(westSeam!.to);

    const summary = build.graph.decks.find((deck) => deck.roadId === "bridge-test/deck")!;
    expect(summary.kind).toBe("surveyed");
    expect(summary.startY).toBe(60);
    expect(summary.endY).toBe(64);
    expect(summary.edgeIds.length).toBe(edgesFor(data, "bridge-test/deck").length);
  });

  it("keeps a level supplied profile flat across both tiles", () => {
    const build = buildWorld(fixture, { bridgeProfiles: DECK_PROFILES });
    for (const edge of edgesFor(build.result.roadGraph, "bridge-test/reverse-deck")) {
      for (const point of edge.points) expect(point.y).toBeCloseTo(40, 6);
    }
    const west = build.result.chunks.find((chunk) => chunk.id === "0,0")!;
    const east = build.result.chunks.find((chunk) => chunk.id === "1,0")!;
    expect(west.roads.some((edge) => edge.id.startsWith("bridge-test/reverse-deck#"))).toBe(true);
    expect(east.roads.some((edge) => edge.id.startsWith("bridge-test/reverse-deck#"))).toBe(true);
  });

  it("labels the abutment-derived deck as an estimate when no profile exists", () => {
    const build = buildWorld(fixture);
    const deckEdges = edgesFor(build.result.roadGraph, "bridge-test/deck");
    // Abutments are at 21.25 m and 27.25 m; the straight line is lifted uniformly
    // by 6 m so it keeps the default clearance over the terrain beneath it.
    const expected = (x: number) => 27.25 + (6 * (x - 100)) / 300;
    for (const edge of deckEdges) {
      for (const point of edge.points) expect(point.y).toBeCloseTo(expected(point.x), 6);
    }
    const summary = build.graph.decks.find((deck) => deck.roadId === "bridge-test/deck")!;
    expect(summary.kind).toBe("estimated");
    expect(summary.startY).toBeCloseTo(27.25, 6);
    expect(summary.endY).toBeCloseTo(33.25, 6);
  });

  it("builds one bridge per tile pair and keeps the fixture small", () => {
    const build = buildWorld(fixture);
    expect(build.result.manifest.chunks).toHaveLength(BRIDGE_FIXTURE_COLUMNS * BRIDGE_FIXTURE_ROWS);
    expect(build.tiles).toHaveLength(BRIDGE_FIXTURE_COLUMNS * BRIDGE_FIXTURE_ROWS * 2);
    expect(build.graph.decks.map((deck) => deck.roadId).sort()).toEqual([
      "bridge-test/deck",
      "bridge-test/reverse-deck",
    ]);
  });
});

describe("bridge profile input", () => {
  it("accepts an array or a profiles object and rejects malformed values", () => {
    const array = parseBridgeDeckProfiles([{ roadId: "a", startY: 10 }]);
    expect(array).toHaveLength(1);
    expect(array[0]!.startY).toBe(10);
    const object = parseBridgeDeckProfiles({ profiles: [{ name: "Ponte", startY: 1, endY: 3 }] });
    expect(object[0]!.name).toBe("Ponte");
    expect(object[0]!.endY).toBe(3);
    expect(() => parseBridgeDeckProfiles([{ roadId: "a" }])).toThrow();
    expect(() => parseBridgeDeckProfiles({ nope: [] })).toThrow();
    expect(() => parseBridgeDeckProfiles([{ roadId: "a", startY: Number.NaN }])).toThrow();
  });

  it("matches a profile by OSM name when no road id matches", () => {
    const build = buildWorld(fixture, {
      bridgeProfiles: [{ name: "Ponte de Teste", startY: 72 }],
    });
    for (const edge of edgesFor(build.result.roadGraph, "bridge-test/deck")) {
      for (const point of edge.points) expect(point.y).toBeCloseTo(72, 6);
    }
    const summary = build.graph.decks.find((deck) => deck.roadId === "bridge-test/deck")!;
    expect(summary.kind).toBe("surveyed");
  });
});
