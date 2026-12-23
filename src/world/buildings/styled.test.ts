import { describe, expect, it } from "vitest";
import type { GeoArea, TerrainSampler, Vec2, WorldChunk } from "../../contracts";
import { buildChunkBuildingGeometry, type BuildingPainter } from "./builder";
import type { ShopPlace } from "./places";
import { cellAt, CELLS, FACADE_CELL_GLSL, FLAG_BLIND, FLAG_SHOPS, layoutWall } from "./cells";
import {
  classifyBuilding,
  dressBuilding,
  hashId,
  inferStoreys,
  KINDS,
  mappedStoreys,
  placeBuilding,
} from "./looks";
import type { BuildingDressing } from "./styled";

const box = (x: number, z: number, w: number, d: number): Vec2[] => [
  { x, z },
  { x: x + w, z },
  { x: x + w, z: z + d },
  { x, z: z + d },
];
const area = (id: string, outer: Vec2[], tags: Record<string, string> = {}): GeoArea => ({
  id,
  tags: { building: "yes", ...tags },
  footprint: { outer, holes: [] },
});
const styled: BuildingPainter = Object.assign(() => undefined, { styled: true });

function chunk(buildings: GeoArea[], column = 0, row = -2): WorldChunk {
  const bounds = {
    minX: column * 250,
    maxX: (column + 1) * 250,
    minZ: row * 250,
    maxZ: (row + 1) * 250,
  };
  return { id: `${column},${row}`, lod: 0, bounds, buildings } as unknown as WorldChunk;
}

const build = (tile: WorldChunk, sampler?: TerrainSampler, whole?: GeoArea) => {
  const built = buildChunkBuildingGeometry(tile, {
    paint: styled,
    pitchedRoofs: true,
    skipSeamWalls: false,
    ...(sampler ? { sampler } : {}),
    ...(whole ? { whole: () => ({ footprint: whole.footprint, ground: [0, 0], storeys: 4 }) } : {}),
  });
  return { ...built, dressing: built.geometry.userData.dressing as BuildingDressing };
};

describe("classification", () => {
  const kindOf = (tags: Record<string, string>, x: number, z: number, w = 14, d = 14) =>
    classifyBuilding({ building: "yes", ...tags }, { outer: box(x, z, w, d), holes: [] }).kind;

  it("tells the parts of the city and their uses apart", () => {
    expect(kindOf({}, 40, -400)).toBe("pombaline");
    expect(kindOf({}, 600, -400)).toBe("old");
    expect(kindOf({}, -900, -2500)).toBe("avenue");
    expect(kindOf({ building: "apartments", "building:levels": "9" }, -900, -2500)).toBe("modern");
    expect(kindOf({ shop: "mall" }, -7100, -2200, 150, 150)).toBe("hall");
    // Atrium Saldanha, Armazéns do Chiado and flats over a supermarket have windows.
    const atrium = { building: "commercial", shop: "mall", height: "44.1" };
    expect(kindOf(atrium, -690, -2820, 80, 60)).toBe("office");
    const stores = { building: "retail", shop: "mall", height: "24" };
    expect(kindOf(stores, -330, -480, 40, 38)).toBe("pombaline");
    expect(kindOf({ shop: "supermarket", height: "18" }, -7100, -2200, 35, 25)).toBe("modern");
    expect(kindOf({ building: "apartments" }, -6500, -2200, 30, 14)).toBe("modern");
    expect(kindOf({ building: "church" }, 40, -400)).toBe("monument");
    expect(kindOf({ building: "shed" }, 40, -400)).toBe("annex");
    expect(kindOf({ building: "roof" }, 40, -400)).toBe("canopy");
  });

  it("does not take a palace for a fortress", () => {
    expect(kindOf({ historic: "castle", castle_type: "palace" }, 600, -400)).toBe("avenue");
    expect(kindOf({ historic: "castle" }, 600, -400)).toBe("monument");
  });

  it("paints few Baixa and Alfama houses blue and gives few of the old ones shops", () => {
    for (const x of [40, 600]) {
      const house = classifyBuilding({}, { outer: box(x, -400, 12, 12), holes: [] });
      const looks = Array.from({ length: 2000 }, (_, i) =>
        dressBuilding(house, 4, hashId(`way/${i}`), {}),
      );
      const blue = looks.filter(({ wall: [r, , b] }) => b > r).length / looks.length;
      expect(blue).toBeLessThan(0.04);
      const shops = looks.filter((look) => look.shops).length / looks.length;
      if (x === 600) expect(shops).toBeLessThan(0.2);
      else expect(shops).toBeGreaterThan(0.6);
    }
  });
});

describe("heights", () => {
  const baixa = classifyBuilding({}, { outer: box(40, -400, 14, 14), holes: [] });

  it("gives an untagged Baixa block the cornice of its neighbours", () => {
    const alone = inferStoreys(baixa, 7, []);
    expect(alone).toBeGreaterThanOrEqual(4);
    expect(alone).toBeLessThanOrEqual(5);
    const row = [1, 2, 3, 4].map((step) => ({
      ...baixa,
      centre: { x: baixa.centre.x + step * 8, z: baixa.centre.z },
      mapped: 6,
    }));
    expect(inferStoreys(baixa, 7, row)).toBe(6);
  });

  it("keeps tagged levels, and a measured height as the ridge", () => {
    expect(mappedStoreys({ "building:levels": "5", height: "15" }, "pombaline")).toBe(5);
    const place = placeBuilding({ height: "21", source: "lidar" }, baixa, 5, [10, 10]);
    const { eaveY, ridgeY } = place.fitRoof!(3);
    expect(ridgeY).toBe(31);
    expect(eaveY).toBe(28);
  });

  it("reads a Baixa height typed at three metres a storey as the cornice", () => {
    const tags = { height: "12" };
    expect(mappedStoreys(tags, "pombaline")).toBe(4);
    expect(placeBuilding(tags, baixa, 4, [0, 0]).fitRoof!(3).eaveY).toBe(12);
  });

  it("uses levels when height and levels were swapped", () => {
    expect(mappedStoreys({ "building:levels": "15", height: "5" }, "pombaline")).toBe(5);
    expect(mappedStoreys({ "building:levels": "12", height: "9" }, "pombaline")).toBe(9);
  });
});

describe("facade cells", () => {
  const { code } = KINDS.old;

  it("never lets the pavement cut through an opening", () => {
    const wall = layoutWall(code, 3, 27, 8.7);
    for (let rise = 0; rise < 6; rise += 0.25)
      for (let storey = 0; storey < 3; storey++) {
        const cell = cellAt(wall, 2, storey, rise, 3, 0);
        // The lowest opening starts on the pavement and the others are above it.
        if (cell) expect(cell.y).toBeGreaterThanOrEqual(rise - 1e-9);
      }
  });

  it("mixes doors with windows and shops only where asked", () => {
    const wall = layoutWall(code, 3, 27, 8.7);
    const names = (flags: number) =>
      Array.from({ length: wall.bays }, (_, bay) => cellAt(wall, bay, 0, 0, 3, flags)?.name);
    expect(names(0)).toContain("old_door");
    expect(names(0)).toContain("old_street");
    expect(names(0)).not.toContain("old_shop");
    expect(names(FLAG_SHOPS)).toContain("old_shop");
    expect(names(FLAG_BLIND).every((name) => name === undefined)).toBe(true);
  });

  it("has no cell above the top storey", () => {
    const wall = layoutWall(code, 3, 27, 8.7);
    expect(cellAt(wall, 0, -1, 0, 3, 0)).toBeUndefined();
    expect(cellAt(wall, 0, wall.storeys, 0, 3, 0)).toBeUndefined();
    expect(cellAt(wall, 0, wall.storeys - 1, 0, 3, 0)).toBeDefined();
  });

  it("writes the same tables into the shader", () => {
    expect(FACADE_CELL_GLSL).toContain(`cellShape[${CELLS.length}]`);
    expect(FACADE_CELL_GLSL).not.toMatch(/undefined|NaN/);
  });
});

describe("styled tile", () => {
  it("leaves party walls blind and dresses the street walls", () => {
    const { dressing } = build(
      chunk([area("way/1", box(40, -400, 12, 14)), area("way/2", box(52, -400, 12, 14))]),
    );
    expect(dressing.fronts).toHaveLength(6);
    expect(dressing.fronts.some(({ x }) => x === 52)).toBe(false);
  });

  it("follows the pavement along a steep street", () => {
    const slope: TerrainSampler = {
      getHeightAt: (x: number) => x * 0.1,
    } as unknown as TerrainSampler;
    const { dressing } = build(chunk([area("way/1", box(40, -400, 24, 14))]), slope);
    const north = dressing.fronts.find(({ nz }) => nz === -1)!;
    // Its left end, seen from outside, is the high eastern corner.
    expect(north.pavement).toBeCloseTo(2.4);
    expect(north.slope).toBeCloseTo(-0.1);
  });

  it("covers a building cut by the tile line once", () => {
    const whole = area("way/1", box(240, -400, 20, 12));
    const west = build(chunk([area("way/1", box(240, -400, 10, 12))], 0), undefined, whole);
    const east = build(chunk([area("way/1", box(250, -400, 10, 12))], 1), undefined, whole);
    const lengths = [...west.dressing.fronts, ...east.dressing.fronts].map((f) => f.to - f.from);
    expect(lengths.reduce((sum, length) => sum + length)).toBeCloseTo(64);
    expect(west.stats.maxY).toBeCloseTo(east.stats.maxY);
  });

  it("hips a tile-cut courtyard block with one roof across the seam", () => {
    const courtyard = box(230, 110, 15, 20);
    const outer = box(220, 80, 80, 80);
    const whole = {
      id: "way/5",
      tags: { building: "yes", height: "17" },
      footprint: { outer, holes: [courtyard] },
    };
    const make = (column: number, footprint: { outer: Vec2[]; holes: Vec2[][] }) => {
      const bounds = {
        minX: column * 250,
        maxX: (column + 1) * 250,
        minZ: 0,
        maxZ: 250,
      };
      const tile = {
        id: `${column},0`,
        lod: 0,
        bounds,
        buildings: [{ id: "way/5", tags: whole.tags, footprint }],
      } as unknown as WorldChunk;
      return buildChunkBuildingGeometry(tile, {
        paint: styled,
        pitchedRoofs: true,
        skipSeamWalls: false,
        whole: () => ({ footprint: whole.footprint, ground: [0, 0], storeys: 4 }),
      });
    };
    const west = make(0, {
      outer: box(220, 80, 30, 80),
      holes: [courtyard],
    });
    const east = make(1, {
      outer: box(250, 80, 50, 80),
      holes: [],
    });
    const seam = (geometry: typeof west.geometry) => {
      const position = geometry.getAttribute("position");
      const normal = geometry.getAttribute("normal");
      const heights = new Map<string, number>();
      for (let index = 0; index < position.count; index += 1)
        if (Math.abs(position.getX(index) - 250) < 1e-4 && normal.getY(index) > 0.1)
          heights.set(position.getZ(index).toFixed(2), +position.getY(index).toFixed(3));
      return [...heights].sort(([a], [b]) => +a - +b);
    };
    const parts = [seam(west.geometry), seam(east.geometry)];
    expect(west.stats.pitchedRoofs).toBe(1);
    expect(east.stats.pitchedRoofs).toBe(1);
    expect(parts[0]!.length).toBeGreaterThan(2);
    expect(new Set(parts[0]!.map(([, height]) => height)).size).toBeGreaterThan(1);
    expect(parts[0]).toEqual(parts[1]);
    west.geometry.dispose();
    east.geometry.dispose();
  });

  it("places every roof part inside its building and above the eaves", () => {
    const { dressing } = build(
      chunk([area("way/9", box(40, -400, 60, 40), { building: "retail", shop: "mall" })]),
    );
    expect(dressing.items.length).toBeGreaterThan(2);
    for (const { x, y, z } of dressing.items) {
      expect(x).toBeGreaterThan(40);
      expect(x).toBeLessThan(100);
      expect(z).toBeGreaterThan(-400);
      expect(z).toBeLessThan(-360);
      expect(y).toBeGreaterThan(5);
    }
  });

  it("drops parapet inner faces, courtyard roof holes and dressing at LOD 1", () => {
    const courtyard: GeoArea = {
      id: "way/7",
      tags: { building: "yes", "building:levels": "4" },
      footprint: { outer: box(40, -400, 20, 20), holes: [box(46, -394, 8, 8)] },
    };
    const flat: BuildingPainter = Object.assign(() => ({ flatRoof: true }), { styled: true });
    const buildAt = (lod: 0 | 1, software = false) =>
      buildChunkBuildingGeometry(
        { ...chunk([courtyard]), lod, software } as unknown as WorldChunk,
        { paint: flat, pitchedRoofs: true, skipSeamWalls: false },
      );
    const near = buildAt(0);
    const far = buildAt(1);
    expect(far.stats.triangles).toBeLessThan(near.stats.triangles);
    expect(far.stats.roofTriangles).toBeLessThan(near.stats.roofTriangles);
    expect((far.geometry.userData.dressing as BuildingDressing).fronts).toHaveLength(0);
    expect((far.geometry.userData.dressing as BuildingDressing).items).toHaveLength(0);
  });

  it("applies the same reductions to software tiles at LOD 0", () => {
    const courtyard: GeoArea = {
      id: "way/8",
      tags: { building: "yes", "building:levels": "4" },
      footprint: { outer: box(40, -400, 20, 20), holes: [box(46, -394, 8, 8)] },
    };
    const flat: BuildingPainter = Object.assign(() => ({ flatRoof: true }), { styled: true });
    const buildAt = (software: boolean) =>
      buildChunkBuildingGeometry(
        { ...chunk([courtyard]), lod: 0, software } as unknown as WorldChunk,
        { paint: flat, pitchedRoofs: true, skipSeamWalls: false },
      );
    const full = buildAt(false);
    const soft = buildAt(true);
    expect(soft.stats.triangles).toBeLessThan(full.stats.triangles);
    expect((soft.geometry.userData.dressing as BuildingDressing).fronts).toHaveLength(0);
    expect((soft.geometry.userData.dressing as BuildingDressing).items).toHaveLength(0);
  });
});

describe("Praça do Comércio corner towers", () => {
  it("closes a software tower core with a hipped roof", () => {
    const tower = area("way/96313047", box(40, -400, 14, 14), { building: "yes" });
    const built = build({ ...chunk([tower]), software: true } as WorldChunk);
    expect(built.stats.roofTriangles).toBeGreaterThanOrEqual(4);
    const normal = built.geometry.getAttribute("normal");
    let upward = 0;
    for (let i = 0; i < normal.count; i++) if (normal.getY(i) > 0.6) upward++;
    expect(upward).toBeGreaterThanOrEqual(2);
  });
});

describe("lightweight canopy roofs", () => {
  it("keeps a downward underside and supports in software mode", () => {
    const canopy = area("way/574247346", box(40, -400, 12, 8), { building: "roof" });
    const built = build({ ...chunk([canopy]), software: true } as WorldChunk);
    const normal = built.geometry.getAttribute("normal");
    let downward = 0;
    for (let i = 0; i < normal.count; i++) if (normal.getY(i) < -0.9) downward++;
    expect(downward).toBeGreaterThanOrEqual(3);
    expect(built.stats.wallQuads).toBeGreaterThanOrEqual(12);
  });
});

describe("fuel brand totems", () => {
  it("seats the sign board above the top of its post", () => {
    const place: ShopPlace = {
      id: "node/1",
      name: "Posto",
      at: { x: 100, z: -400 },
      trade: 0,
      paint: 0x204640,
      ink: 0xf3e3ba,
      front: 6,
      anchor: false,
      fuel: true,
    };
    const built = buildChunkBuildingGeometry(chunk([]), {
      paint: styled,
      pitchedRoofs: true,
      skipSeamWalls: false,
      places: [place],
    });
    const dressing = built.geometry.userData.dressing as BuildingDressing;
    expect(dressing.boards).toHaveLength(2);
    expect(dressing.items.some(({ part }) => part === "post")).toBe(true);
    expect(dressing.boards[0]!.y - dressing.boards[0]!.height / 2).toBeGreaterThanOrEqual(3.1);
  });
});
