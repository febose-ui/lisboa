import { describe, expect, it } from "vitest";
import type { TerrainSampler, WorldChunk } from "../contracts";
import type { Wall } from "../game/wall-visibility";
import { wallLanterns } from "./lisbon-street-inventory";
import { nearDoor, planStreetWall, type StreetPiece } from "./lisbon-street-plan";
import { streetModel } from "./lisbon-street-models";
import { storefronts } from "./lisbon-shopfronts";
const ground: TerrainSampler = { getHeightAt: () => 14, raycastGround: () => undefined };
const wall: Wall = { x: -159, z: -340, y: 14, nx: 0, nz: -1, width: 128, height: 14 };
function street(facade: Wall, gap = 8) {
  const { x, z, width } = facade;
  return {
    bounds: { minX: x - 10, minZ: z - 50, maxX: x + width + 10, maxZ: z + 50 },
    lod: 0,
    buildings: [
      {
        tags: { building: "yes" },
        footprint: {
          outer: [
            { x, z },
            { x: x + width, z },
            { x: x + width, z: z + 12 },
            { x, z: z + 12 },
          ],
          holes: [],
        },
      },
    ],
    roads: [
      {
        id: "way/1",
        class: "pedestrian",
        name: "Rua Augusta",
        layer: 0,
        points: [
          { x, y: 14, z: z - gap },
          { x: x + width, y: 14, z: z - gap },
        ],
      },
    ],
  } as unknown as WorldChunk;
}
describe("street fronts", () => {
  it("uses the mapped road, fixes storefronts to the wall and keeps the central walkway clear", () => {
    const chunk = street(wall);
    const plan = planStreetWall(wall, chunk, ground, new Map());
    expect(plan).toEqual(planStreetWall(wall, chunk, ground, new Map()));
    expect(plan.some((p) => p.piece === "shop")).toBe(true);
    expect(plan.some((p) => p.piece === "canopy")).toBe(true);
    expect(plan.some((p) => p.z < wall.z)).toBe(true);
    for (const p of plan) {
      expect(p.y).toBe(14);
      expect(Math.cos(p.yaw)).toBeCloseTo(-1);
      expect(p.z).toBeGreaterThan(wall.z - 8 + 2.45);
      expect(p.z).toBeLessThanOrEqual(wall.z);
      if (p.piece === "shop") expect(p.z).toBe(wall.z);
    }
    expect(planStreetWall(wall, { ...chunk, roads: [] }, ground, new Map())).toEqual([]);
  });
  it("denies narrow verges, unknown ground, roads behind buildings and upper-storey shops", () => {
    const chunk = street(wall);
    expect(
      planStreetWall(wall, street(wall, 2.4), ground, new Map()).every((p) => p.z === wall.z),
    ).toBe(true);
    expect(
      planStreetWall(wall, chunk, { ...ground, getHeightAt: () => undefined }, new Map()),
    ).toEqual([]);
    expect(planStreetWall(wall, street(wall, -3), ground, new Map())).toEqual([]);
    expect(
      planStreetWall({ ...wall, y: 9 }, chunk, ground, new Map()).some((p) => p.piece === "shop"),
    ).toBe(false);
    expect(nearDoor(wall, [{ x: wall.x + 1, z: wall.z }])).toBe(true);
    expect(nearDoor(wall, [{ x: wall.x + 10, z: wall.z }])).toBe(false);
  });
  it("hangs laundry only high on walls in Alfama and Mouraria", () => {
    for (const xz of [
      { x: 478, z: -454 },
      { x: 30, z: -876 },
    ]) {
      const f = { ...wall, ...xz };
      const plan = planStreetWall(f, street(f), ground, new Map());
      const lines = plan.filter((p) => p.piece === "line");
      expect(lines.length).toBeGreaterThan(0);
      expect(lines.every((p) => p.y >= 18)).toBe(true);
    }
  });
  it("rejects lamps where a low roof leaves the bracket in mid-air", () => {
    const chunk = street(wall, 5);
    expect(wallLanterns(chunk, [], ground, [wall]).length).toBeGreaterThan(0);
    expect(wallLanterns(chunk, [], ground, [{ ...wall, height: 3 }])).toEqual([]);
  });
  it("keeps every model bounded and preserves atlas coordinates on the painted panels", () => {
    const pieces: StreetPiece[] = [
      "shop",
      "tiles",
      "mural",
      "bin",
      "bike",
      "canopy",
      "crate",
      "flowers",
      "kiosk",
      "terrace",
      "line",
    ];
    expect(new Set(storefronts.map(([name]) => name)).size).toBe(12);
    for (const kind of pieces) {
      const g = streetModel(kind);
      expect(g.boundingSphere?.radius).toBeGreaterThan(0);
      const n = g.getAttribute("position").count;
      expect(n / 3).toBeLessThan(400);
      expect(g.getAttribute("normal").count).toBe(n);
      if (["shop", "tiles", "mural"].includes(kind)) {
        const uv = g.getAttribute("uv");
        expect(uv.count).toBe(n);
        expect(Array.from(uv.array).filter((v) => v >= 0)).toHaveLength(12);
      }
      g.dispose();
    }
  });
});
