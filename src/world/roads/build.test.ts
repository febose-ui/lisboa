import type { BufferGeometry, Mesh } from "three";
import { describe, expect, it } from "vitest";
import { createRoadGraph } from "./graph";
import { buildRoadMeshes } from "./build";
import { createLayerCrossingFixture, createRoadsFixture, roadsFixtureHeight } from "./fixtures";
import { markRoadworksDeck } from "../terrain/roadworks";
import {
  createConstantTerrainSampler,
  createFixtureTerrainSampler,
  createTerrainHeights,
} from "./terrain";
import { roadProfile } from "./profile";

function positions(mesh: Mesh<BufferGeometry>): number[] {
  const attribute = mesh.geometry.getAttribute("position");
  return Array.from(attribute.array);
}

describe("road meshes", () => {
  it("keeps the mapped lane count and builds a serialized ramp collider only for a checked way", () => {
    const { chunk, terrain } = createLayerCrossingFixture();
    const source = chunk.roads.find(({ bridge }) => bridge)!;
    const ramp = {
      ...source,
      id: "ramp:way/100:0@1",
      lanes: 2,
      class: "motorway" as const,
      bridge: false,
    };
    expect(roadProfile(ramp).laneCount).toBe(2);
    const fixture = { ...chunk, roads: [ramp] };
    const checked = buildRoadMeshes(fixture, {
      terrain,
      gradeCheckedElevatedWays: new Set(["way/100"]),
    });
    const unchecked = buildRoadMeshes(fixture, { terrain });
    try {
      expect(unchecked.elevatedDriveSurface).toBeNull();
      const positions = checked.elevatedDriveSurface?.getAttribute("position");
      expect(positions?.count).toBeGreaterThan(0);
      expect(positions?.getY(0)).toBeCloseTo(source.points[0]!.y + 0.06, 4);
    } finally {
      checked.dispose();
      unchecked.dispose();
    }
  });

  it("builds a drive collider for roadworks decks without requiring gradeCheckedElevatedWays", () => {
    const { chunk, terrain } = createLayerCrossingFixture();
    const source = chunk.roads.find(({ bridge }) => !bridge)!;
    const deck = markRoadworksDeck({
      ...source,
      id: "way/238581556#7.1",
      class: "motorway" as const,
      bridge: false,
      points: [
        { ...source.points[0]!, y: 157.56 },
        { ...source.points[1]!, y: 154.63 },
      ],
    });
    const realBridge = {
      ...source,
      id: "way/999#0.0",
      bridge: true,
      points: [
        { ...source.points[0]!, y: 165 },
        { ...source.points[1]!, y: 165 },
      ],
    };
    const result = buildRoadMeshes({ ...chunk, roads: [deck, realBridge] }, { terrain });
    try {
      const positions = result.elevatedDriveSurface?.getAttribute("position");
      expect(positions).toBeDefined();
      expect(positions!.count).toBeGreaterThan(0);
      for (let i = 0; i < positions!.count; i += 1) {
        expect(positions!.getY(i)).toBeLessThan(160);
        expect(positions!.getY(i)).toBeGreaterThan(154);
      }
    } finally {
      result.dispose();
    }
  });
  it("holds the tile edge height where the neighbouring tile has not loaded", () => {
    const { chunk } = createLayerCrossingFixture();
    const source = chunk.roads.find(({ bridge }) => !bridge)!;
    const { minX, minZ, maxX, maxZ } = chunk.bounds;
    const z = (minZ + maxZ) / 2;
    const road = {
      ...source,
      // Surface-model elevations, 14 m up on a roof.
      points: [
        { x: maxX - 30, y: 34, z },
        { x: maxX + 4, y: 34, z },
      ],
    };
    const ground = createFixtureTerrainSampler(() => 20);
    const terrain = {
      ...ground,
      getHeightAt: (x: number, pz: number) =>
        x >= minX && x < maxX && pz >= minZ && pz < maxZ ? 20 : undefined,
    };
    const result = buildRoadMeshes({ ...chunk, roads: [road] }, { terrain });
    try {
      const heights = positions(result.surface as Mesh<BufferGeometry>).filter(
        (_, index) => index % 3 === 1,
      );
      expect(heights.length).toBeGreaterThan(0);
      expect(Math.max(...heights)).toBeCloseTo(20.06, 4);
    } finally {
      result.dispose();
    }
  });

  it("lays footways below the carriageways they cross", () => {
    const { chunk } = createLayerCrossingFixture();
    const source = chunk.roads.find(({ bridge }) => !bridge)!;
    const terrain = createFixtureTerrainSampler(() => 20);
    const top = (roadClass: "pedestrian" | "service" | "residential") => {
      const roads = [{ ...source, id: "way/7@0", class: roadClass }];
      const result = buildRoadMeshes({ ...chunk, roads }, { terrain });
      const heights = positions(result.surface as Mesh<BufferGeometry>).filter(
        (_, index) => index % 3 === 1,
      );
      result.dispose();
      return Math.max(...heights);
    };
    expect(top("pedestrian")).toBeLessThan(top("service") - 0.01);
    expect(top("service")).toBeLessThan(top("residential") - 0.005);
    expect(top("pedestrian")).toBeGreaterThan(20.03);
  });

  it("tapers the carriageway where two streets of different width meet", () => {
    const base = {
      class: "residential" as const,
      lanes: 2,
      oneway: "both" as const,
      speedKph: 30,
      layer: 0,
      bridge: false,
      tunnel: false,
    };
    const roads = [
      {
        ...base,
        id: "way/1",
        from: "a",
        to: "b",
        points: [
          { x: 50, y: 0, z: 10 },
          { x: 50, y: 0, z: 50 },
        ],
      },
      {
        ...base,
        id: "way/2",
        from: "b",
        to: "c",
        points: [
          { x: 50, y: 0, z: 50 },
          { x: 50, y: 0, z: 90 },
        ],
      },
    ];
    const chunk = {
      id: "0,0",
      lod: 0,
      bounds: { minX: 0, minZ: 0, maxX: 250, maxZ: 250 },
      roads,
      buildings: [],
      water: [],
      landuse: [],
      roadJunctions: [],
    } as unknown as Parameters<typeof buildRoadMeshes>[0];
    const result = buildRoadMeshes(chunk, {
      terrain: createConstantTerrainSampler(0),
      mappedWidths: new Map([
        ["way/1", 3.2],
        ["way/2", 6],
      ]),
    });
    try {
      const data = positions(result.surface);
      const halfs = new Map<number, number>();
      for (let index = 0; index < data.length; index += 3) {
        const x = data[index]!;
        const z = data[index + 2]!;
        if (Math.abs(x - 50) > 6) continue;
        const row = Math.round(z * 100) / 100;
        halfs.set(row, Math.max(halfs.get(row) ?? 0, Math.abs(x - 50)));
      }
      // Narrow street far from the join stays 3.2 m wide; wide street 6 m.
      expect(halfs.get(20)).toBeCloseTo(1.6, 2);
      expect(halfs.get(80)).toBeCloseTo(3, 2);
      // Both sides meet at the mean width at the shared node.
      expect(halfs.get(50)).toBeCloseTo(2.3, 2);
      // Neighbouring rows change smoothly, with no abrupt step.
      const rows = [...halfs.entries()].sort(([a], [b]) => a - b);
      for (let index = 1; index < rows.length; index += 1) {
        const [za, ha] = rows[index - 1]!;
        const [zb, hb] = rows[index]!;
        expect(Math.abs(ha - hb)).toBeLessThanOrEqual(0.05 * (zb - za) + 0.1);
      }
    } finally {
      result.dispose();
    }
  });

  it("blends a width change across a tile seam when the neighbour is passed as beyond", () => {
    const base = {
      class: "tertiary" as const,
      lanes: 2,
      oneway: "forward" as const,
      speedKph: 50,
      layer: 0,
      bridge: false,
      tunnel: false,
    };
    const narrow = {
      ...base,
      id: "way/1#0.0",
      from: "a",
      to: "m",
      points: [
        { x: 50, y: 0, z: 100 },
        { x: 50, y: 0, z: 250 },
      ],
    };
    const wide = {
      ...base,
      id: "way/2#0.0",
      from: "m",
      to: "b",
      points: [
        { x: 50, y: 0, z: 250 },
        { x: 50, y: 0, z: 400 },
      ],
    };
    const tile = (row: number, own: typeof narrow) =>
      ({
        id: `0,${row}`,
        lod: 0,
        bounds: { minX: 0, minZ: row * 250, maxX: 250, maxZ: (row + 1) * 250 },
        roads: [own],
        buildings: [],
        water: [],
        landuse: [],
        roadJunctions: [],
      }) as unknown as Parameters<typeof buildRoadMeshes>[0];
    const options = {
      terrain: createConstantTerrainSampler(0),
      mappedWidths: new Map([
        ["way/1", 3.2],
        ["way/2", 6],
      ]),
    };
    const west = buildRoadMeshes(tile(0, narrow), { ...options, beyond: [wide] });
    const east = buildRoadMeshes(tile(1, wide), { ...options, beyond: [narrow] });
    try {
      const halfAt = (result: typeof west, z: number) => {
        const data = positions(result.surface);
        let half = 0;
        for (let index = 0; index < data.length; index += 3) {
          if (Math.abs(data[index]! - 50) > 6 || Math.abs(data[index + 2]! - z) > 1e-4) continue;
          half = Math.max(half, Math.abs(data[index]! - 50));
        }
        return half;
      };
      expect(halfAt(west, 250)).toBeCloseTo(2.3, 2);
      expect(halfAt(east, 250)).toBeCloseTo(2.3, 2);
      expect(halfAt(west, 150)).toBeCloseTo(1.6, 2);
      expect(halfAt(east, 350)).toBeCloseTo(3, 2);
    } finally {
      west.dispose();
      east.dispose();
    }
  });

  it("builds surface, markings, kerbs and the roundabout island", () => {
    const fixture = createRoadsFixture();
    const graph = createRoadGraph(fixture.graphData);
    const result = buildRoadMeshes(fixture.chunk, { terrain: fixture.terrain, graph });
    try {
      expect(result.metrics.renderedEdges).toBe(fixture.chunk.roads.length - 1);
      expect(result.metrics.skippedTunnels).toBe(1);
      expect(result.metrics.bridgeEdges).toBe(2);
      expect(result.metrics.roundaboutEdges).toBe(8);
      expect(result.metrics.drawCalls).toBe(4);
      expect(result.metrics.surfaceTriangles).toBeGreaterThan(200);
      expect(result.metrics.markingTriangles).toBeGreaterThan(100);
      expect(result.metrics.kerbTriangles).toBeGreaterThan(100);
      expect(result.metrics.islandTriangles).toBeGreaterThanOrEqual(32);
      expect(result.metrics.triangles).toBe(
        result.metrics.surfaceTriangles +
          result.metrics.markingTriangles +
          result.metrics.kerbTriangles +
          result.metrics.islandTriangles,
      );
      expect(result.markings).not.toBeNull();
      expect(result.kerbs).not.toBeNull();
      expect(result.islands).not.toBeNull();
      expect(result.metrics.buildMs).toBeGreaterThanOrEqual(0);
      expect(result.bridgeGaps).toEqual([]);
    } finally {
      result.dispose();
    }
    expect(result.group.children).toHaveLength(0);
  });

  it("keeps a bridge deck flat and above the road it crosses", () => {
    const fixture = createLayerCrossingFixture();
    const graph = createRoadGraph(fixture.graphData);
    const result = buildRoadMeshes(fixture.chunk, { terrain: fixture.terrain, graph });
    try {
      const values = positions(result.surface);
      const deck: number[] = [];
      const lower: number[] = [];
      for (let index = 0; index < values.length; index += 3) {
        const x = values[index] ?? 0;
        const y = values[index + 1] ?? 0;
        const z = values[index + 2] ?? 0;
        if (Math.abs(x - 125) <= 7 && z >= 118 && z <= 132) {
          if (y > 30) deck.push(y);
          else lower.push(y);
        }
      }
      expect(deck.length).toBeGreaterThan(20);
      expect(lower.length).toBeGreaterThan(0);
      const deckMin = Math.min(...deck);
      const deckMax = Math.max(...deck);
      expect(deckMax - deckMin).toBeLessThan(1e-6);
      expect(deckMin).toBeCloseTo(34.06, 4);
      expect(deckMin - Math.max(...lower)).toBeGreaterThan(10);
      expect(result.metrics.minBridgeClearance).toBeGreaterThan(10);
      expect(result.bridgeGaps).toHaveLength(2);
      expect(result.metrics.drawCalls).toBe(3);
    } finally {
      result.dispose();
    }
  });

  it("follows the injected terrain away from bridges", () => {
    const fixture = createRoadsFixture();
    const graph = createRoadGraph(fixture.graphData);
    const result = buildRoadMeshes(fixture.chunk, {
      terrain: fixture.terrain,
      graph,
      bridgeClearance: 0,
    });
    try {
      const values = positions(result.surface);
      let checked = 0;
      for (let index = 0; index < values.length; index += 3) {
        const x = values[index] ?? 0;
        const y = values[index + 1] ?? 0;
        const z = values[index + 2] ?? 0;
        if (Math.abs(z - 120) > 0.8) continue;
        if (x < 10 || x > 480) continue;
        const expected = roadsFixtureHeight(x, z) + 0.06;
        expect(Math.abs(y - expected)).toBeLessThan(0.05);
        checked += 1;
      }
      expect(checked).toBeGreaterThan(50);
    } finally {
      result.dispose();
    }
  });

  it("preserves a sloped deck already clear of the terrain at every point", () => {
    const { chunk } = createLayerCrossingFixture();
    const source = chunk.roads.find((edge) => edge.bridge)!;
    const bridge = {
      ...source,
      points: [
        { x: 20, y: 25, z: 125 },
        { x: 220, y: 225, z: 125 },
      ],
    };
    const result = buildRoadMeshes(
      { ...chunk, roads: [bridge] },
      {
        terrain: createFixtureTerrainSampler((x) => x),
        bridgeClearance: 4,
      },
    );
    try {
      const { min, max } = result.surface.geometry.boundingBox!;
      expect(min.y).toBeCloseTo(25.06, 3);
      expect(max.y).toBeCloseTo(225.06, 3);
      expect(result.metrics.minBridgeClearance).toBeCloseTo(5, 3);
    } finally {
      result.dispose();
    }
  });

  it("keeps fallback heights specific to each caller when no terrain is loaded", () => {
    const { terrain } = createLayerCrossingFixture();
    const heights = createTerrainHeights({ ...terrain, getHeightAt: () => undefined });
    expect(heights.at(125, 125, 34)).toBe(34);
    expect(heights.at(125, 125, 16)).toBe(16);
  });

  it("still infers junctions when only chunk roads are supplied", () => {
    const fixture = createRoadsFixture();
    const result = buildRoadMeshes(fixture.chunk, { terrain: fixture.terrain });
    try {
      expect(result.metrics.markingTriangles).toBeGreaterThan(100);
      expect(result.islands).toBeNull();
      expect(result.metrics.drawCalls).toBe(3);
      expect(result.bridgeGaps).toEqual([]);
    } finally {
      result.dispose();
    }
  });
});

describe("junctions on a tile line", () => {
  const { chunk } = createLayerCrossingFixture();
  const source = chunk.roads.find(({ bridge }) => !bridge)!;
  const { minX, minZ, maxZ } = chunk.bounds;
  const middle = (minZ + maxZ) / 2;
  const edge = (id: string, from: string, to: string, ends: readonly [number, number][]) => ({
    ...source,
    id,
    from,
    to,
    class: "secondary" as const,
    lanes: 2,
    oneway: "both" as const,
    points: ends.map(([x, z]) => ({ x, y: 20, z })),
  });
  // The junction sits 1 m inside this tile; its western street is the neighbour's.
  const node = minX + 1;
  const own = [
    edge("way/1#0", "n", "north", [
      [node, middle],
      [node, middle - 80],
    ]),
    edge("way/2#0", "n", "east", [
      [node, middle],
      [node + 80, middle],
    ]),
    edge("way/3#0", "n", "seam", [
      [node, middle],
      [minX, middle],
    ]),
  ];
  const west = edge("way/3#1", "seam", "west", [
    [minX, middle],
    [minX - 80, middle],
  ]);
  const terrain = createFixtureTerrainSampler(() => 20);
  const area = (mesh: Mesh<BufferGeometry>) => {
    const p = positions(mesh);
    let total = 0;
    for (let i = 0; i < p.length; i += 9)
      total +=
        Math.abs(
          (p[i + 3]! - p[i]!) * (p[i + 8]! - p[i + 2]!) -
            (p[i + 5]! - p[i + 2]!) * (p[i + 6]! - p[i]!),
        ) / 2;
    return total;
  };
  const kerbsInRoad = (mesh: Mesh<BufferGeometry> | null) => {
    if (!mesh) return 0;
    const p = positions(mesh);
    let count = 0;
    for (let i = 0; i < p.length; i += 3)
      if (Math.abs(p[i + 2]! - middle) < 2.5 && p[i]! < node + 60) count += 1;
    return count;
  };

  it("draws the junction once, whole, and leaves the neighbour's street to the neighbour", () => {
    const here = buildRoadMeshes({ ...chunk, roads: own }, { terrain, beyond: [west] });
    const neighbour = {
      ...chunk,
      id: "beside" as typeof chunk.id,
      bounds: { ...chunk.bounds, minX: minX - 250, maxX: minX },
      roads: [west],
    };
    const beside = buildRoadMeshes(neighbour, { terrain, beyond: own });
    const together = buildRoadMeshes({ ...chunk, roads: [...own, west] }, { terrain });
    try {
      const sum =
        area(here.surface as Mesh<BufferGeometry>) + area(beside.surface as Mesh<BufferGeometry>);
      expect(sum).toBeCloseTo(area(together.surface as Mesh<BufferGeometry>), 0);
      // The street starts outside the junction, and no kerb runs through it.
      const xs = positions(beside.surface as Mesh<BufferGeometry>).filter((_, i) => i % 3 === 0);
      expect(Math.max(...xs)).toBeLessThan(node - 3);
      expect(kerbsInRoad(here.kerbs as Mesh<BufferGeometry>)).toBe(0);
      expect(kerbsInRoad(beside.kerbs as Mesh<BufferGeometry>)).toBe(0);
    } finally {
      for (const built of [here, beside, together]) built.dispose();
    }
  });

  it("keeps the ground from coming through a wide junction", () => {
    // A 30 cm hump beside the middle of the junction.
    const hump = createFixtureTerrainSampler(
      (x, z) => 20 + 0.3 * Math.max(0, 1 - Math.hypot(x - node - 2.2, z - middle + 1.4) / 2),
    );
    const built = buildRoadMeshes({ ...chunk, roads: own }, { terrain: hump, beyond: [west] });
    try {
      const p = positions(built.surface as Mesh<BufferGeometry>);
      const near = [];
      for (let i = 0; i < p.length; i += 3)
        if (Math.hypot(p[i]! - node, p[i + 2]! - middle) < 0.1) near.push(p[i + 1]!);
      expect(near.length).toBeGreaterThan(0);
      expect(Math.min(...near)).toBeGreaterThan(20.06);
    } finally {
      built.dispose();
    }
  });
});
