import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { chunkBounds, type GeoArea } from "../../contracts";
import { chunkFacadeWalls } from "./builder";
import {
  BAY_STOPS,
  PLASTER_STOPS,
  distinguishNeighbours,
  facadeIdentity,
  facadeKey,
  touchesChunkEdge,
  touchingNeighbours,
} from "./facade-identity";
import { classifyDistrict, tintForBuilding } from "./height";
import { footprintCentroid } from "./footprint";

const shader = readFileSync(new URL("../../stubs/lisbon-style.ts", import.meta.url), "utf8");

function lot(id: string, minX: number, minZ: number, maxX: number, maxZ: number): GeoArea {
  return {
    id,
    tags: { building: "yes" },
    footprint: {
      outer: [
        { x: minX, z: minZ },
        { x: maxX, z: minZ },
        { x: maxX, z: maxZ },
        { x: minX, z: maxZ },
      ],
      holes: [],
    },
  };
}

/**
 * A generated Baixa-style chunk: twelve blocks of terraced lots that share
 * party walls along the street and back to back, with 7–11 m frontages.
 */
function terracedChunk(): { areas: GeoArea[]; bounds: ReturnType<typeof chunkBounds> } {
  const bounds = chunkBounds(0, 0);
  const areas: GeoArea[] = [];
  let id = 1000;
  for (let blockRow = 0; blockRow < 4; blockRow++) {
    for (let blockColumn = 0; blockColumn < 3; blockColumn++) {
      const x0 = bounds.minX + 12 + blockColumn * 78;
      const z0 = bounds.minZ + 14 + blockRow * 56;
      for (const [z, depth] of [
        [z0, 18],
        [z0 + 18, 18],
      ] as const) {
        let x = x0;
        while (x < x0 + 62) {
          const frontage = 7 + ((id * 7919) % 5);
          areas.push(lot(`way/${id++}`, x, z, Math.min(x + frontage, x0 + 66), z + depth));
          x += frontage;
        }
      }
    }
  }
  return { areas, bounds };
}

function clashes(areas: readonly GeoArea[], walls: readonly (readonly number[])[]) {
  const neighbours = touchingNeighbours(areas);
  const found: [string, string][] = [];
  neighbours.forEach((list, a) => {
    for (const b of list) {
      if (b < a) continue;
      const key = (i: number) => facadeKey(walls[i] as [number, number, number], false);
      if (key(a) === key(b)) found.push([areas[a]!.id, areas[b]!.id]);
    }
  });
  return { found, pairs: neighbours.reduce((sum, list) => sum + list.length, 0) / 2 };
}

describe("facade identity", () => {
  it("mirrors the plaster palette thresholds in the facade shader", () => {
    const body = shader.slice(shader.indexOf("vec3 lisbonPlaster(float t)"));
    const stops = [...body.slice(0, body.indexOf("}")).matchAll(/t < ([0-9.]+)/g)].map((m) =>
      Number(m[1]),
    );
    expect(stops).toEqual([...PLASTER_STOPS]);
  });

  it("mirrors every bay-pattern threshold the facade shader branches on", () => {
    const found = new Set<number>();
    for (const m of shader.matchAll(/architecture ?[<>]=? ?([0-9.]+)/g)) found.add(Number(m[1]));
    for (const m of shader.matchAll(/step\(([0-9.]+), architecture\)/g)) found.add(Number(m[1]));
    expect([...found].sort((a, b) => a - b)).toEqual([...BAY_STOPS]);
  });

  it("finds party-wall neighbours and ignores pieces of the same building", () => {
    const areas = [lot("a", 0, 0, 8, 10), lot("b", 8, 0, 16, 10), lot("c", 30, 0, 40, 10)];
    expect(touchingNeighbours(areas)).toEqual([[1], [0], []]);
    expect(touchingNeighbours([lot("a", 0, 0, 8, 10), lot("a", 8, 0, 16, 10)])).toEqual([[], []]);
  });

  it("moves a clashing tint and keeps fixed ones", () => {
    const wall = [0.5, 0.5, 0.5] as const;
    const walls = distinguishNeighbours(
      [
        { wall, fixed: true, painted: false },
        { wall, fixed: false, painted: false },
      ],
      [[1], [0]],
    );
    expect(walls[0]).toEqual(wall);
    expect(facadeKey(walls[1]!, false)).not.toBe(facadeKey(wall, false));
    // Only the hash input moves; green and blue stay as surveyed.
    expect(walls[1]!.slice(1)).toEqual([0.5, 0.5]);
  });

  it("gives no two adjacent buildings the same palette + bay pattern in a generated chunk", () => {
    const { areas, bounds } = terracedChunk();
    const raw = areas.map((area) =>
      tintForBuilding(area.id, classifyDistrict(footprintCentroid(area.footprint)), "wall"),
    );
    const before = clashes(areas, raw);
    // The hash alone does produce look-alike neighbours here, so the test is live.
    expect(before.pairs).toBeGreaterThan(150);
    expect(before.found.length).toBeGreaterThan(0);

    const walls = chunkFacadeWalls(
      areas,
      areas.map(() => undefined),
      bounds,
    );
    const after = clashes(areas, walls);
    expect(after.found).toEqual([]);
    // Several palettes and bay patterns remain in use across the chunk.
    const palettes = new Set(walls.map((wall) => facadeIdentity(wall).palette));
    const bays = new Set(walls.map((wall) => facadeIdentity(wall).bays));
    expect(palettes.size).toBeGreaterThanOrEqual(6);
    expect(bays.size).toBeGreaterThanOrEqual(6);
  });

  it("leaves buildings on the chunk edge untouched so split buildings keep one colour", () => {
    const bounds = chunkBounds(0, 0);
    const edge = lot("way/1", bounds.minX, bounds.minZ + 10, bounds.minX + 8, bounds.minZ + 20);
    const inner = lot(
      "way/2",
      bounds.minX + 8,
      bounds.minZ + 10,
      bounds.minX + 16,
      bounds.minZ + 20,
    );
    expect(touchesChunkEdge(edge.footprint.outer, bounds, 1e-4)).toBe(true);
    const district = classifyDistrict(footprintCentroid(edge.footprint));
    const walls = chunkFacadeWalls([edge, inner], [undefined, undefined], bounds, district);
    expect(walls[0]).toEqual(tintForBuilding("way/1", district, "wall"));
    expect(facadeKey(walls[0]!, false)).not.toBe(facadeKey(walls[1]!, false));
  });
});
