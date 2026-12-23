import { describe, expect, it } from "vitest";
import {
  type ChunkId,
  type RoadEdge,
  type TerrainSampler,
  type Vec3,
  type WorldChunk,
} from "../../contracts";
import { buildRoadMeshes } from "./build";
import { buildStreetNetwork } from "./network";
import { roadProfile } from "./profile";
import { inferRoundaboutRings } from "./roundabouts";
import { createConstantTerrainSampler } from "./terrain";

function edge(id: string, from: string, to: string, points: Vec3[], extra: Partial<RoadEdge> = {}) {
  return {
    id,
    from,
    to,
    points,
    class: "residential",
    lanes: 2,
    oneway: "both",
    speedKph: 30,
    layer: 0,
    bridge: false,
    tunnel: false,
    ...extra,
  } satisfies RoadEdge;
}
const at = (x: number, z: number, y = 0): Vec3 => ({ x, y, z });
const network = (edges: RoadEdge[]) =>
  buildStreetNetwork(
    edges,
    (road) => roadProfile(road),
    () => "",
  );

function chunkOf(roads: RoadEdge[]): WorldChunk {
  return {
    id: "0,0" as ChunkId,
    lod: 0,
    bounds: { minX: 0, minZ: 0, maxX: 250, maxZ: 250 },
    roads,
    buildings: [],
    water: [],
    landuse: [],
    roadJunctions: [],
  } as unknown as WorldChunk;
}

describe("street network", () => {
  it("joins the extract's two-point segments into one street", () => {
    const { streets, junctions } = network([
      edge("w#0", "a", "b", [at(10, 50), at(20, 50)]),
      edge("w#1", "b", "c", [at(20, 50), at(30, 52)]),
      edge("w#2", "c", "d", [at(30, 52), at(40, 56)]),
    ]);
    expect(streets).toHaveLength(1);
    expect(streets[0]!.points).toHaveLength(4);
    expect(junctions).toHaveLength(0);
  });

  it("stops every arm of a crossing short of the middle", () => {
    const { streets, junctions } = network([
      edge("a", "w", "x", [at(20, 50), at(50, 50)]),
      edge("b", "x", "e", [at(50, 50), at(80, 50)]),
      edge("c", "n", "x", [at(50, 20), at(50, 50)]),
      edge("d", "x", "s", [at(50, 50), at(50, 80)]),
    ]);
    expect(streets).toHaveLength(4);
    expect(junctions).toHaveLength(1);
    expect(junctions[0]!.arms).toHaveLength(4);
    for (const arm of junctions[0]!.arms) expect(arm.trim).toBeGreaterThan(arm.half * 0.9);
  });

  it("recognises a roundabout from its one-way ring", () => {
    const count = 12;
    const point = (i: number) => {
      const a = (-i / count) * Math.PI * 2;
      return at(100 + Math.cos(a) * 14, 100 + Math.sin(a) * 14);
    };
    const ring = Array.from({ length: count }, (_, i) =>
      edge(`way/7#${i}`, `n${i}`, `n${(i + 1) % count}`, [point(i), point(i + 1)], {
        oneway: "forward",
      }),
    );
    expect(inferRoundaboutRings(ring)).toHaveLength(1);
    expect(inferRoundaboutRings(ring.slice(1))).toHaveLength(0);
  });

  it("recognises a reverse one-way ring and keeps its travel order", () => {
    const count = 12;
    const point = (i: number) => {
      const a = (-i / count) * Math.PI * 2;
      return at(100 + Math.cos(a) * 14, 100 + Math.sin(a) * 14);
    };
    const ring = Array.from({ length: count }, (_, i) =>
      edge(`way/7#${i}`, `n${i}`, `n${(i + 1) % count}`, [point(i), point(i + 1)], {
        oneway: "reverse",
      }),
    );
    const rings = inferRoundaboutRings(ring);
    expect(rings).toHaveLength(1);
    const inferred = rings[0]!;
    expect(inferred.edgeIds).toHaveLength(count);
    expect(inferred.nodeIds[0]).toBe("n1");
    expect(inferred.nodeIds[1]).toBe("n0");
    expect(inferred.edgeIds[0]).toBe("way/7#0");
    expect(inferred.edgeIds[1]).toBe("way/7#11");
  });
});

describe("a street that changes width", () => {
  it("marks a continuing width change as a tapered seam, not a junction", () => {
    const { streets, junctions, seams } = buildStreetNetwork(
      [
        edge("way/1", "a", "b", [at(50, 10), at(50, 50)]),
        edge("way/2", "b", "c", [at(50, 50), at(50, 90)]),
      ],
      (road) => roadProfile(road, road.id === "way/1" ? 3.2 : 6),
    );
    expect(streets).toHaveLength(2);
    expect(junctions).toHaveLength(0);
    expect(seams).toHaveLength(2);
    for (const seam of seams) {
      expect(seam.width).toBeCloseTo(4.6, 6);
      expect(seam.taper).toBeGreaterThan(10);
      expect(seam.taper).toBeLessThanOrEqual(seam.street.length * 0.45);
    }
  });
});

describe("a street that meets a ramp", () => {
  it("arrives at the ramp's height instead of leaving a step", () => {
    const ramp = { layer: 1 };
    const roads = [
      edge("ground", "a", "b", [at(20, 100, 0.4), at(100, 100, 0.4)]),
      edge("ramp:up", "b", "c", [at(100, 100, 0.4), at(140, 100, 3)], ramp),
    ];
    const terrain: TerrainSampler = createConstantTerrainSampler(0);
    const { surface, dispose } = buildRoadMeshes(chunkOf(roads), { terrain });
    const position = surface.geometry.getAttribute("position");
    const seam = new Set<number>();
    let far = Infinity;
    for (let i = 0; i < position.count; i++) {
      if (Math.abs(position.getX(i) - 100) < 0.01) seam.add(+position.getY(i).toFixed(3));
      if (position.getX(i) < 40) far = Math.min(far, position.getY(i));
    }
    expect([...seam]).toEqual([0.46]);
    expect(far).toBeCloseTo(0.06);
    dispose();
  });
});
