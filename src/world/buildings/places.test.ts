import { describe, expect, it } from "vitest";
import type { GeoArea, GeoPoint, Vec2, WorldChunk } from "../../contracts";
import { buildChunkBuildingGeometry, type BuildingPainter } from "./builder";
import { classifyBuilding, standsAboveGround } from "./looks";
import { shareBays, shopPlaces, signName, TRADES, type ShopPlace } from "./places";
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
const point = (id: string, x: number, z: number, tags: Record<string, string>): GeoPoint => ({
  id,
  tags,
  position: { x, z },
});
const styled: BuildingPainter = Object.assign(() => undefined, { styled: true });

function build(buildings: GeoArea[], props: GeoPoint[] = []) {
  const tile = {
    id: "0,-2",
    lod: 0,
    bounds: { minX: 0, maxX: 250, minZ: -500, maxZ: -250 },
    buildings,
    // A street along the north side, at z = -406.
    roads: [
      {
        id: "way/1",
        class: "residential",
        points: [
          { x: 0, y: 0, z: -406 },
          { x: 250, y: 0, z: -406 },
        ],
      },
    ],
  } as unknown as WorldChunk;
  const built = buildChunkBuildingGeometry(tile, {
    paint: styled,
    pitchedRoofs: true,
    skipSeamWalls: false,
    places: shopPlaces(props),
  });
  return { ...built, dressing: built.geometry.userData.dressing as BuildingDressing };
}

describe("names from the map", () => {
  it("prefers the chain, and drops branches and slogans", () => {
    expect(signName({ name: "Pingo Doce - Rossio", brand: "Pingo Doce" })).toBe("Pingo Doce");
    expect(signName({ name: "Café Nicola (Rossio)" })).toBe("Café Nicola");
    expect(signName({ name: "Ale-Hop" })).toBe("Ale-Hop");
    expect(signName({})).toBeUndefined();
    const long = signName({ name: "Associação Recreativa e Cultural de Alfama" })!;
    expect(long.length).toBeLessThanOrEqual(26);
    expect(long.endsWith(" ")).toBe(false);
  });

  it("keeps street-level businesses that have a name", () => {
    const places = shopPlaces([
      point("node/1", 0, 0, { amenity: "bank", brand: "Millennium bcp" }),
      point("node/2", 0, 0, { shop: "clothes", name: "Upstairs", level: "2" }),
      point("node/3", 0, 0, { shop: "vacant", name: "Gone" }),
      point("node/4", 0, 0, { amenity: "bench", name: "Seat" }),
      point("node/5", 0, 0, { shop: "clothes" }),
      point("node/6", 0, 0, { shop: "clothes", name: "Both", level: "0;1" }),
    ]);
    expect(places.map(({ name }) => name)).toEqual(["Millennium bcp", "Both"]);
    expect(TRADES[places[0]!.trade]).toBe("BANCO");
  });
});

describe("sharing a wall", () => {
  const place = (name: string, front = 5.6) => ({ name, front }) as ShopPlace;

  it("never gives one bay to two shops or covers a door", () => {
    const free = [true, true, false, true, true, true];
    const runs = shareBays(
      [
        { place: place("a"), u: 1 },
        { place: place("b"), u: 2 },
        { place: place("c", 14), u: 13 },
      ],
      3,
      free,
    );
    const taken = runs.flatMap(({ from, to }) =>
      Array.from({ length: to - from }, (_, step) => from + step),
    );
    expect(new Set(taken).size).toBe(taken.length);
    expect(taken).not.toContain(2);
    expect(runs.map((run) => run.place.name)).toEqual(["a", "b", "c"]);
    expect(runs[2]).toMatchObject({ from: 3, to: 6 });
  });

  it("drops shops when the wall is full", () => {
    const wanted = ["a", "b", "c"].map((name) => ({ place: place(name), u: 1 }));
    expect(shareBays(wanted, 3, [true, false])).toHaveLength(1);
  });
});

describe("shops on buildings", () => {
  it("puts a shop on the wall that faces the street", () => {
    const { dressing } = build(
      [area("way/1", box(40, -400, 24, 14))],
      [point("node/1", 52, -392, { shop: "bakery", name: "Padaria do Bairro" })],
    );
    const trading = dressing.fronts.filter(({ shops }) => shops?.length);
    expect(trading.length).toBeGreaterThan(0);
    expect(trading.every(({ nz }) => nz === -1)).toBe(true);
    expect(trading[0]!.shops![0]!.place.name).toBe("Padaria do Bairro");
  });

  it("names a mall on every side, but not the shops inside it", () => {
    const { dressing } = build(
      [area("way/9", box(20, -400, 100, 80), { shop: "mall", name: "Centro Comercial" })],
      [
        point("way/9", 70, -360, { shop: "mall", name: "Centro Comercial" }),
        point("node/2", 60, -350, { shop: "clothes", name: "Loja Interior" }),
      ],
    );
    expect(dressing.boards.map(({ name }) => name)).toEqual(new Array(4).fill("Centro Comercial"));
    const facing = dressing.boards.map(({ nx, nz }) => `${Math.round(nx)},${Math.round(nz)}`);
    expect(new Set(facing).size).toBe(4);
  });

  it("names a mall in a tile that holds none of its shops", () => {
    const mall = { shop: "mall", name: "Centro Comercial" };
    const { dressing } = build([area("way/9", box(20, -400, 100, 80), mall)]);
    expect(dressing.boards).toHaveLength(4);
  });

  it("puts a fuel brand on its canopy", () => {
    const { dressing } = build(
      [area("way/3", box(40, -400, 20, 10), { building: "roof" })],
      [point("node/3", 50, -385, { amenity: "fuel", brand: "Galp" })],
    );
    expect(dressing.boards.map(({ name }) => name)).toEqual(["Galp"]);
  });

  it("puts a fuel brand on a station building that is not mapped as a canopy", () => {
    const { dressing } = build(
      [area("way/3", box(40, -400, 20, 10), { building: "yes", amenity: "fuel" })],
      [point("way/3", 50, -385, { amenity: "fuel", brand: "Repsol" })],
    );
    expect(dressing.boards.map(({ name }) => name)).toEqual(["Repsol"]);
    expect(dressing.fronts.some(({ shops }) => shops?.length)).toBe(false);
  });

  it("signs a fuel station whose building is mapped as a plain building", () => {
    const { dressing } = build(
      [area("way/4", box(40, -400, 20, 10), { building: "yes" })],
      [point("node/4", 50, -385, { amenity: "fuel", brand: "BP" })],
    );
    expect(dressing.boards.map(({ name }) => name)).toEqual(["BP"]);
  });

  it("moves a totem out of a building footprint onto the pavement", () => {
    const { dressing } = build(
      [area("way/5", box(40, -400, 20, 10), { building: "apartments" })],
      [point("node/6", 50, -395, { amenity: "fuel", brand: "Galp" })],
    );
    expect(dressing.boards.map(({ name }) => name)).toEqual(["Galp", "Galp"]);
    expect(dressing.boards.every(({ x, z }) => x === 50 && z < -400 && z > -406)).toBe(true);
    expect(dressing.items.some(({ part }) => part === "post")).toBe(true);
  });

  it("stands a brand totem at a fuel POI with only apartments mapped nearby", () => {
    const { dressing } = build(
      [area("way/5", box(40, -400, 20, 10), { building: "apartments" })],
      [point("node/5", 50, -385, { amenity: "fuel", brand: "Cepsa" })],
    );
    expect(dressing.boards.map(({ name }) => name)).toEqual(["Cepsa", "Cepsa"]);
    expect(dressing.boards.every(({ x, z }) => Math.hypot(x - 50, z + 385) < 0.1)).toBe(true);
    expect(dressing.boards.some(({ nx, nz }) => nx === 0 && nz === -1)).toBe(true);
    expect(dressing.items.some(({ part }) => part === "post")).toBe(true);
    expect(dressing.fronts.some(({ shops }) => shops?.length)).toBe(false);
  });
});

describe("what is not a house", () => {
  const kindOf = (tags: Record<string, string>, outer: Vec2[]) =>
    classifyBuilding({ building: "yes", ...tags }, { outer, holes: [] }).kind;

  it("reads boundary walls, fountains and aqueducts as masonry", () => {
    const strip = box(300, -60, 120, 1.2);
    expect(kindOf({ barrier: "wall", layer: "1" }, strip)).toBe("wall");
    expect(kindOf({}, strip)).toBe("wall");
    expect(kindOf({ historic: "aqueduct" }, strip)).toBe("wall");
    expect(kindOf({ amenity: "fountain" }, box(300, -60, 9, 5))).toBe("wall");
    // Real buildings that happen to be thin or fenced.
    expect(kindOf({ "addr:housenumber": "4" }, strip)).not.toBe("wall");
    expect(kindOf({ barrier: "fence" }, box(300, -60, 15, 14))).not.toBe("wall");
  });

  it("leaves kerbs and buried tanks out", () => {
    expect(standsAboveGround({ building: "yes", barrier: "kerb" })).toBe(false);
    expect(standsAboveGround({ building: "service", location: "underground" })).toBe(false);
    // Lisbon's hillside basements carry a negative layer and still show.
    expect(standsAboveGround({ building: "yes", layer: "-1" })).toBe(true);
  });

  it("builds a wall at wall height without windows", () => {
    const { stats, dressing } = build([area("way/7", box(20, -300, 100, 1), { barrier: "wall" })]);
    expect(stats.maxY).toBeCloseTo(2.6);
    expect(dressing.fronts).toHaveLength(0);
  });
});

describe("buildings mapped twice", () => {
  it("draws one of them, with its windows", () => {
    const outline = box(40, -400, 24, 14);
    const { dressing, stats } = build([
      area("way/1", outline),
      area("relation/1", [...outline].reverse(), { name: "Museu", "building:levels": "3" }),
    ]);
    const alone = build([area("relation/1", outline, { name: "Museu", "building:levels": "3" })]);
    expect(dressing.fronts).toHaveLength(alone.dressing.fronts.length);
    expect(dressing.fronts).toHaveLength(4);
    expect(stats.wallQuads).toBe(alone.stats.wallQuads);
  });

  it("keeps windows on a tower that rises from a podium", () => {
    const { dressing } = build([
      area("way/1", box(40, -400, 40, 30), { "building:levels": "2" }),
      area("way/2", box(40, -400, 14, 14), { "building:levels": "9" }),
    ]);
    // Two of its four walls stand on the podium's own outline.
    expect(dressing.fronts.filter(({ storeys }) => storeys === 9)).toHaveLength(4);
  });
});
