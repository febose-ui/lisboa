import { Scene } from "three";
import { describe, expect, it } from "vitest";
import type { GeoArea, RoadEdge, Vec2, WorldChunk } from "../contracts";
import { insideBuilding } from "../game/placement";
import { roadProfile } from "../world/roads/profile";
import { pointInFootprint } from "../world/terrain/splat";
import { createPracaHost, PRACA_TILES, pracaFurnitureProps, pracaWalkable } from "./lisbon-praca";
import { planGravelStrips, planParking, planStalls, planTerraces } from "./lisbon-praca-props";

// A simplified Praça: arcaded wing to the north, a street in front of it, the
// open square south of the street and a second street down the east side.
const rect = (minX: number, minZ: number, maxX: number, maxZ: number): Vec2[] => [
  { x: minX, z: minZ },
  { x: maxX, z: minZ },
  { x: maxX, z: maxZ },
  { x: minX, z: maxZ },
];
const area = (id: string, outer: Vec2[], tags: Record<string, string> = {}): GeoArea => ({
  id,
  tags: { building: "yes", ...tags },
  footprint: { outer, holes: [] },
});
const road = (id: string, points: [number, number][]): RoadEdge => ({
  id,
  from: `${id}:a`,
  to: `${id}:b`,
  points: points.map(([x, z]) => ({ x, y: 4, z })),
  class: "residential",
  lanes: 2,
  oneway: "both",
  speedKph: 30,
  layer: 0,
  bridge: false,
  tunnel: false,
});

const arcade = area("arcade", rect(-90, -140, 40, -75), { "building:colour": "#dbbe39" });
const eastBlock = area("east", rect(100, -60, 160, 60));
const roads = [
  road("front", [
    [-150, -60],
    [150, -60],
  ]),
  road("east", [
    [88, -120],
    [88, 120],
  ]),
];
const chunks = [
  {
    bounds: { minX: -250, maxX: 250, minZ: -250, maxZ: 250 },
    buildings: [arcade, eastBlock],
  } as unknown as WorldChunk,
];
const plaza: GeoArea = {
  id: "plaza",
  tags: {},
  footprint: { outer: rect(-100, -52, 78, 80), holes: [] },
};

function distanceToRoad(point: Vec2, edge: RoadEdge) {
  let best = Infinity;
  for (let i = 1; i < edge.points.length; i++) {
    const a = edge.points[i - 1]!;
    const b = edge.points[i]!;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const t = Math.max(
      0,
      Math.min(1, ((point.x - a.x) * dx + (point.z - a.z) * dz) / (dx * dx + dz * dz)),
    );
    best = Math.min(best, Math.hypot(point.x - a.x - dx * t, point.z - a.z - dz * t));
  }
  return best;
}

describe("Praça props placement", () => {
  it("parks cars along the kerb: never in a lane, a building or the square", () => {
    const cars = planParking(roads, chunks, plaza, { x: -10, z: 0 });
    expect(cars.length).toBeGreaterThanOrEqual(6);
    for (const car of cars) {
      for (const edge of roads) {
        // Car half width is under 1 m; its centre sits past the carriageway edge.
        expect(distanceToRoad(car, edge)).toBeGreaterThan(roadProfile(edge).width / 2 + 0.6);
      }
      expect(insideBuilding(chunks, car, 1)).toBe(false);
      expect(pointInFootprint(plaza.footprint.outer, [], car.x, car.z)).toBe(false);
      for (const other of cars)
        if (other !== car)
          expect(Math.hypot(other.x - car.x, other.z - car.z)).toBeGreaterThan(4.5);
    }
    expect(new Set(cars.map((car) => car.type)).has("taxi")).toBe(true);
  });

  it("sets café tables in front of the arcade, off the street and out of the building", () => {
    const { tables, seats } = planTerraces([arcade, eastBlock], roads, chunks);
    expect(tables.length).toBeGreaterThanOrEqual(6);
    expect(seats.length).toBe(tables.length * 2);
    for (const table of tables) {
      expect(insideBuilding(chunks, table, 1)).toBe(false);
      for (const edge of roads)
        expect(distanceToRoad(table, edge)).toBeGreaterThan(roadProfile(edge).width / 2 + 1);
      // In front of the arcade face, under the colonnade's shade.
      expect(table.z).toBeGreaterThan(-75);
      expect(table.z).toBeLessThan(-68);
    }
    expect(tables.some((table) => table.parasol)).toBe(true);
  });

  it("keeps café tables and chairs clear of benches and bins (R7 C6)", () => {
    const free = planTerraces([arcade, eastBlock], roads, chunks);
    const bench = { x: free.tables[2]!.x + 0.8, z: free.tables[2]!.z, radius: 1.3 };
    const bin = { x: free.tables[4]!.x, z: free.tables[4]!.z - 0.5, radius: 0.6 };
    const { tables } = planTerraces([arcade, eastBlock], roads, chunks, [bench, bin]);
    expect(tables.length).toBeLessThan(free.tables.length);
    for (const table of tables)
      for (const f of [bench, bin])
        expect(Math.hypot(table.x - f.x, table.z - f.z)).toBeGreaterThan(f.radius + 1.1);
  });

  it("puts market stalls on open paving only", () => {
    const walkable = pracaWalkable(plaza, roads, chunks, pracaFurnitureProps());
    const stalls = planStalls(walkable);
    expect(stalls.length).toBeGreaterThanOrEqual(4);
    for (const stall of stalls) {
      expect(walkable(stall)).toBe(true);
      for (const edge of roads)
        expect(distanceToRoad(stall, edge)).toBeGreaterThan(roadProfile(edge).width / 2 + 2);
      for (const other of stalls)
        if (other !== stall)
          expect(Math.hypot(other.x - stall.x, other.z - stall.z)).toBeGreaterThan(3.5);
    }
  });

  it("draws one stone strip per gravel-section edge, skipping tile seams", () => {
    const gravel = (id: string, outer: Vec2[]): GeoArea => ({
      id,
      tags: { highway: "pedestrian", area: "yes", surface: "fine_gravel" },
      footprint: { outer, holes: [] },
    });
    // Two sections sharing the edge x = 10; the right one is clipped by the seam x = 20.
    const tile = {
      bounds: { minX: 0, maxX: 20, minZ: 0, maxZ: 20 },
      landuse: [gravel("a", rect(0.5, 0.5, 10, 10)), gravel("b", rect(10, 0.5, 20, 10))],
    } as unknown as WorldChunk;
    const strips = planGravelStrips([tile]);
    // a: 4 edges; b: 4 edges minus the shared one minus the seam edge.
    expect(strips).toHaveLength(6);
    expect(strips.some(([a, b]) => a.x === 20 && b.x === 20)).toBe(false);
  });
});

it("keeps the same crowd when the drive to Belém downgrades the Praça tiles", () => {
  const loaded = new Map(
    PRACA_TILES.map((id) => [id, { ...chunks[0]!, id, lod: 0 as const, roads } as WorldChunk]),
  );
  const host = createPracaHost(new Scene(), { loaded }, { getHeightAt: () => 4 }, plaza);
  const step = (x: number, z: number) => host.update(1 / 60, 15, { x, y: 4, z }, [], []);
  step(-44, 103);
  const original = host.life;
  expect(original).toBeDefined();
  const changes = [
    ["0,-1", -142, 133],
    ["0,0", -246, 165],
    ["-1,-1", -325, 189],
  ] as const;
  for (const [id, x, z] of changes) {
    loaded.set(id, { ...loaded.get(id)!, lod: 1 });
    step(x, z);
    expect(host.life).toBe(original);
  }
});
