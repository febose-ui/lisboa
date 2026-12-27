import type { BufferGeometry } from "three";
import { afterEach, describe, expect, it } from "vitest";
import type { ChunkId, RoadEdge, TerrainSampler, Vec3, WorldChunk } from "../../contracts";
import { markRoadsBeyond, markRoadworksDeck } from "../terrain/roadworks";
import { buildRoadMeshes, type RoadMeshes, type RoadMeshOptions } from "./build";
import { createConstantTerrainSampler, createFixtureTerrainSampler } from "./terrain";

const at = (x: number, z: number, y = 0): Vec3 => ({ x, y, z });
function street(id: string, from: string, to: string, points: Vec3[], extra = {}): RoadEdge {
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
  };
}

let built: RoadMeshes | undefined;
afterEach(() => built?.dispose());
function build(
  roads: RoadEdge[],
  terrain: TerrainSampler = createConstantTerrainSampler(0),
  options: Partial<RoadMeshOptions> = {},
  bounds = { minX: 0, minZ: 0, maxX: 250, maxZ: 250 },
) {
  const chunk = {
    id: "0,0" as ChunkId,
    lod: 0,
    bounds,
    roads,
    buildings: [],
    water: [],
    landuse: [],
  } as unknown as WorldChunk;
  return (built = buildRoadMeshes(chunk, { terrain, junctionMarkings: false, ...options }));
}

/** Heights of every triangle above a point. */
function heightsAt(geometry: BufferGeometry | undefined | null, x: number, z: number): number[] {
  const p = geometry?.getAttribute("position").array ?? [];
  const found: number[] = [];
  for (let i = 0; i < p.length; i += 9) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = Array.from(p.slice(i, i + 9)) as [
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(d) < 1e-9) continue;
    const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d;
    const v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
    if (u >= -1e-6 && v >= -1e-6 && u + v <= 1 + 1e-6)
      found.push(u * ay + v * by + (1 - u - v) * cy);
  }
  return found;
}
/** Kerb tops that stand over a point. */
const kerbsAt = (x: number, z: number) =>
  heightsAt(built?.kerbs?.geometry, x, z).filter((y) => y > 0.1).length;

describe("joined streets", () => {
  // The extract cuts every street into two-point pieces, so each bend joins two of them.
  const bend = [
    street("way/1#0", "a", "b", [at(100, 60), at(100, 100)]),
    street("way/1#1", "b", "c", [at(100, 100), at(124, 132)]),
    street("way/1#2", "c", "d", [at(124, 132), at(164, 132)]),
  ];

  it("closes the asphalt and the kerb round the outside of a bend", () => {
    const { surface, kerbs } = build(bend);
    for (let step = 0; step <= 20; step += 1) {
      // Bisector of the first bend, and points either side of it along the outer edge.
      const along = (step - 10) * 0.1;
      const x = 100 - 0.949 * 2.2 + 0.316 * along;
      const z = 100 + 0.316 * 2.2 + 0.949 * along;
      expect(heightsAt(surface.geometry, x, z).length).toBeGreaterThan(0);
    }
    const p = kerbs!.geometry.getAttribute("position");
    const ends = new Map<string, number>();
    for (let i = 0; i < p.count; i += 1) {
      if (p.getY(i) < 0.15) continue;
      const key = [p.getX(i), p.getY(i), p.getZ(i)].map((value) => value.toFixed(3)).join();
      ends.set(key, (ends.get(key) ?? 0) + 1);
    }
    // Every point along the top of the kerb is shared, except at the two ends of the street.
    const loose = [...ends].filter(([, count]) => count < 6).map(([key]) => key);
    for (const key of loose) {
      const [x = 0, , z = 0] = key.split(",").map(Number);
      expect(Math.min(Math.hypot(x - 100, z - 60), Math.hypot(x - 164, z - 132))).toBeLessThan(4);
    }
  });

  it("keeps one surface on the inside of a bend instead of two that flicker", () => {
    const { surface } = build(bend);
    for (const out of [0.7, 1.3, 1.9])
      expect(
        heightsAt(surface.geometry, 100 + 0.949 * out + 0.01, 100 - 0.316 * out + 0.013).length,
      ).toBe(1);
  });

  it("opens the kerbs of the main street where a side street joins", () => {
    build([
      street("way/1#0", "a", "x", [at(40, 100), at(100, 100)]),
      street("way/1#1", "x", "b", [at(100, 100), at(160, 100)]),
      street("way/2#0", "x", "c", [at(100, 100), at(100, 160)]),
    ]);
    for (let z = 98; z < 112; z += 0.25) expect(kerbsAt(100.3, z)).toBe(0);
    expect(kerbsAt(60, 103)).toBeGreaterThan(0);
    for (const [x, z] of [
      [100.37, 100.21],
      [101.51, 103.43],
      [98.53, 103.57],
      [100.23, 97.61],
    ] as const)
      expect(heightsAt(built!.surface.geometry, x, z)).toHaveLength(1);
  });

  it("lays footways below the carriageways they cross", () => {
    const top = (kind: RoadEdge["class"]) => {
      const { surface } = build([
        street("way/7", "a", "b", bend[0]!.points.slice(), { class: kind }),
      ]);
      const height = heightsAt(surface.geometry, 100.2, 80)[0]!;
      built!.dispose();
      return height;
    };
    expect(top("pedestrian")).toBeLessThan(top("service") - 0.01);
    expect(top("service")).toBeLessThan(top("residential") - 0.005);
  });

  it("keeps a crest of the ground under the road between two rows of vertices", () => {
    // Rows fall every 6 m; this ridge peaks between two of them.
    const crest = (x: number) => 0.4 * Math.max(0, 1 - Math.abs(x - 63) / 3);
    const { surface } = build(
      [street("way/1", "a", "b", [at(30, 100), at(120, 100)])],
      createFixtureTerrainSampler(crest),
    );
    for (let x = 58; x <= 68; x += 0.5)
      expect(Math.max(...heightsAt(surface.geometry, x, 100.7))).toBeGreaterThan(crest(x));
  });

  it("does not turn clearance over a crest into a vertical lip at the next short piece", () => {
    const { surface } = build(
      [street("way/1", "a", "b", [at(0, 100), at(5, 100), at(5.05, 100), at(10, 100)])],
      createFixtureTerrainSampler((x) => 0.12 * Math.max(0, 1 - Math.abs(x - 2.5) / 2.5)),
    );
    const height = (x: number) => Math.max(...heightsAt(surface.geometry, x, 100.25));
    expect(Math.abs(height(5) - height(5.05))).toBeLessThan(0.03);
    expect(height(0)).toBeCloseTo(0.06);
    expect(height(10)).toBeCloseTo(0.06);
  });
});

describe("a junction beside a tile line", () => {
  // The junction sits 1 m inside this tile. Most of its western street is the neighbour's.
  const own = () => [
    street("way/1#0", "n", "north", [at(1, 100), at(1, 20)]),
    street("way/2#0", "n", "east", [at(1, 100), at(81, 100)]),
    street("way/3#0", "n", "seam", [at(1, 100), at(0, 100)]),
  ];
  const west = () => [street("way/3#1", "seam", "west", [at(0, 100), at(-80, 100)])];
  const beside = { minX: -250, minZ: 0, maxX: 0, maxZ: 250 };
  const covered = (x: number, z: number) => heightsAt(built!.surface.geometry, x, z).length;

  it("keeps the end of a street even when a tile cuts off only three centimetres", () => {
    build([street("way/1#0.1", "seam", "n", [at(0, 100), at(0.03, 100)])]);
    for (const z of [97.4, 100, 102.6]) expect(covered(0.02, z)).toBeGreaterThan(0);
  });

  it("preserves the shared cross-section before a change of lane count", () => {
    const wide = { class: "trunk", lanes: 4 };
    const seam = "seam:way/3:0.000:100.000@0";
    const east = [
      street("way/3#0.1", seam, "n", [at(0, 100), at(2.5, 100)], wide),
      street("way/4#0", "n", "b", [at(2.5, 100), at(80, 100)], { ...wide, lanes: 2 }),
    ];
    const west = [street("way/3#0.0", "a", seam, [at(-60, 100), at(0, 100)], wide)];
    build(markRoadsBeyond(east, west) as RoadEdge[]);
    expect(covered(0.1, 106.2)).toBe(1);
    expect(covered(40, 106.2)).toBe(0);
    built!.dispose();
    build(markRoadsBeyond(west, east) as RoadEdge[], undefined, {}, beside);
    expect(covered(-0.1, 106.2)).toBe(1);
  });

  it("keeps the full carriageway through a broad junction with narrow side streets", () => {
    build([
      street("way/1", "n", "a", [at(10, 100), at(80, 100)], { class: "trunk", lanes: 4 }),
      street("way/2", "n", "b", [at(10, 100), at(10, 170)]),
      street("way/3", "n", "c", [at(10, 100), at(10, 30)]),
    ]);
    for (const z of [94, 106]) expect(covered(13.5, z)).toBeGreaterThan(0);
  });

  it("paves the outside of a fork when all three arms leave on one side", () => {
    build([
      street("way/1", "n", "a", [at(10, 100), at(80, 100)]),
      street("way/2", "n", "b", [at(10, 100), at(50, 140)]),
      street("way/3", "n", "c", [at(10, 100), at(50, 60)]),
    ]);
    expect(covered(8, 100)).toBeGreaterThan(0);
  });

  it("leaves the whole junction to one tile and starts the neighbour's street outside it", () => {
    build(markRoadsBeyond(own(), west()) as RoadEdge[]);
    for (const [x, z] of [
      [0.63, 99.71],
      [-2.03, 100.41],
      [3.51, 98.63],
      [-2.13, 97.77],
    ] as const)
      expect(covered(x, z)).toBe(1);
    expect(kerbsAt(-2, 97)).toBe(0);
    expect(covered(-20, 100.3)).toBe(0);
    built!.dispose();
    build(markRoadsBeyond(west(), own()) as RoadEdge[], undefined, {}, beside);
    expect(covered(-20, 100.3)).toBe(1);
    expect(covered(-2.03, 100.41)).toBe(0);
    expect(covered(40, 100.3)).toBe(0);
    for (let z = 98; z < 102; z += 0.25) expect(kerbsAt(-2, z)).toBe(0);
  });

  it("follows the finished street heights where the neighbour has not loaded", () => {
    // 10% down towards the west; only this tile's ground is known.
    const slope = (x: number) => 20 + x * 0.1;
    const lift = (roads: RoadEdge[]) =>
      roads.map((road) => ({ ...road, points: road.points.map((p) => at(p.x, p.z, slope(p.x))) }));
    const terrain = createFixtureTerrainSampler(slope);
    build(markRoadsBeyond(lift(own()), lift(west())) as RoadEdge[], {
      ...terrain,
      getHeightAt: (x, z) => (x >= 0 ? terrain.getHeightAt(x, z) : undefined),
    });
    const p = built!.surface.geometry.getAttribute("position");
    let furthest = 0;
    for (let i = 0; i < p.count; i += 1) {
      furthest = Math.min(furthest, p.getX(i));
      if (p.getX(i) < -3) expect(Math.abs(p.getY(i) - slope(p.getX(i)) - 0.06)).toBeLessThan(0.13);
    }
    expect(furthest).toBeLessThan(-4);
  });
});

describe("where a street leaves the ground", () => {
  const deck = markRoadworksDeck(
    street("way/1#1", "b", "c", [at(100, 100, 0.4), at(140, 100, 1.4)]),
  );
  const roads = [street("way/1#0", "a", "b", [at(20, 100, 0), at(100, 100, 0.4)]), deck];

  it("draws and carries the approach up to the deck without a step", () => {
    const { surface, elevatedDriveSurface } = build(roads);
    let before: number | undefined;
    for (let x = 70; x <= 130; x += 0.25) {
      const drawn = Math.max(...heightsAt(surface.geometry, x, 100.4));
      const wheels = Math.max(0, ...heightsAt(elevatedDriveSurface, x, 100.4));
      expect(drawn - wheels).toBeLessThan(0.1);
      if (before !== undefined) expect(Math.abs(wheels - before)).toBeLessThan(0.1);
      before = wheels;
    }
  });

  it("walls in the sides of a raised street down to the ground", () => {
    const { kerbs } = build(roads);
    const p = kerbs!.geometry.getAttribute("position");
    let lowest = Infinity;
    for (let i = 0; i < p.count; i += 1) if (p.getX(i) > 130) lowest = Math.min(lowest, p.getY(i));
    expect(lowest).toBeLessThan(0);
  });

  it("closes a bridge deck from below", () => {
    const { kerbs } = build(
      [street("way/9", "a", "b", [at(40, 60, 8), at(90, 60, 8)], { bridge: true, layer: 1 })],
      undefined,
      { useSerializedBridgeProfile: true },
    );
    const under = heightsAt(kerbs!.geometry, 60, 60);
    expect(under).toHaveLength(1);
    expect(under[0]).toBeCloseTo(8.06 - 0.9, 2);
  });
});
