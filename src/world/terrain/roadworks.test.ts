import { describe, expect, it } from "vitest";
import type { ChunkId, RoadEdge, WorldChunk } from "../../contracts";
import {
  applyRoadworks,
  encodeRoadworks,
  isRoadworksDeck,
  markRoadsBeyond,
  markRoadworksDeck,
  parseRoadworks,
  roadsBeyond,
  streetsBeside,
} from "./roadworks";

function paeth(values: Int16Array, index: number, size: number): number {
  const column = index % size;
  const west = column ? values[index - 1]! : 0;
  if (index < size) return west;
  const north = values[index - size]!;
  if (!column) return north;
  const northwest = values[index - size - 1]!;
  const estimate = west + north - northwest;
  const westGap = Math.abs(estimate - west);
  const northGap = Math.abs(estimate - north);
  const cornerGap = Math.abs(estimate - northwest);
  return westGap <= northGap && westGap <= cornerGap
    ? west
    : northGap <= cornerGap
      ? north
      : northwest;
}

/** The previous Paeth format, kept here to prove old files still load. */
function legacyPaethFile(
  tiles: readonly {
    id: ChunkId;
    changes: Int16Array;
    decks: readonly { road: number; from: number; to: number }[];
  }[],
): Uint8Array {
  const bytes: number[] = [];
  const signed = (value: number) => {
    let rest = value < 0 ? -value * 2 - 1 : value * 2;
    while (rest > 127) {
      bytes.push((rest % 128) | 128);
      rest = Math.floor(rest / 128);
    }
    bytes.push(rest);
  };
  const bodies = tiles.map(({ changes, decks }) => {
    const start = bytes.length;
    const size = Math.sqrt(changes.length);
    signed(size);
    changes.forEach((change, index) => signed(change - paeth(changes, index, size)));
    signed(decks.length);
    for (const { road, from, to } of decks) {
      signed(road);
      signed(Math.round(from * 100));
      signed(Math.round((to - from) * 100));
    }
    return bytes.slice(start);
  });
  const header = 8 + tiles.length * 8;
  const out = new Uint8Array(header + bodies.reduce((sum, body) => sum + body.length, 0));
  const view = new DataView(out.buffer);
  view.setUint32(0, 0x3257524c, true);
  view.setUint32(4, tiles.length, true);
  let at = header;
  tiles.forEach(({ id }, index) => {
    const [x, z] = id.split(",").map(Number) as [number, number];
    view.setInt16(8 + index * 8, x, true);
    view.setInt16(10 + index * 8, z, true);
    view.setUint32(12 + index * 8, at, true);
    out.set(bodies[index]!, at);
    at += bodies[index]!.length;
  });
  return out;
}

describe("roadworks encoding", () => {
  it("round-trips graded heights and deck profiles", async () => {
    const size = 5;
    const changes = new Int16Array(size * size);
    for (let index = 0; index < changes.length; index += 1) {
      changes[index] = index % 3 === 0 ? (index % 7) * 12 - 30 : 0;
    }
    const encoded = encodeRoadworks([
      {
        id: "0,0" as ChunkId,
        changes,
        decks: [{ road: 2, from: 1.25, to: 2.5 }],
      },
    ]);
    const parsed = await parseRoadworks(encoded);
    const tile = parsed.tile("0,0" as ChunkId);
    expect(tile?.changes).toEqual(changes);
    expect(tile?.decks).toEqual([{ road: 2, from: 1.25, to: 2.5 }]);
    expect(parsed.tile("1,0" as ChunkId)).toBeUndefined();
  });

  it("round-trips several tiles with large and negative changes", async () => {
    const tiles = [
      {
        id: "-3,7" as ChunkId,
        changes: Int16Array.from({ length: 51 * 51 }, (_, index) =>
          index % 5 === 0 ? ((index * 37) % 400) - 200 : 0,
        ),
        decks: [{ road: 0, from: -2.5, to: 3.75 }],
      },
      {
        id: "12,-4" as ChunkId,
        changes: Int16Array.from({ length: 51 * 51 }, (_, index) =>
          index % 11 === 0 ? 1200 : index % 17 === 0 ? -900 : 0,
        ),
        decks: [],
      },
    ];
    const parsed = await parseRoadworks(encodeRoadworks(tiles));
    for (const tile of tiles) {
      const decoded = parsed.tile(tile.id);
      expect(decoded?.changes).toEqual(tile.changes);
      expect(decoded?.decks).toEqual(tile.decks);
    }
  });

  it("reuses decoded lattices when a resident tile changes LOD", async () => {
    const changes = Int16Array.from({ length: 51 * 51 }, (_, index) => (index % 3) * 10);
    const parsed = await parseRoadworks(
      encodeRoadworks([{ id: "2,2" as ChunkId, changes, decks: [{ road: 1, from: 0, to: 1 }] }]),
    );
    const first = parsed.tile("2,2" as ChunkId);
    expect(parsed.tile("2,2" as ChunkId)).toBe(first);
  });

  it("still reads the previous Paeth file format", async () => {
    const changes = Int16Array.from({ length: 25 }, (_, index) => (index % 4) * 15 - 20);
    const bytes = legacyPaethFile([
      { id: "4,-2" as ChunkId, changes, decks: [{ road: 1, from: 0.5, to: 1.75 }] },
    ]);
    const parsed = await parseRoadworks(bytes);
    expect(parsed.tile("4,-2" as ChunkId)?.changes).toEqual(changes);
    expect(parsed.tile("4,-2" as ChunkId)?.decks).toEqual([{ road: 1, from: 0.5, to: 1.75 }]);
  });
});

it("draws a raised street through its curved profile, not straight between its ends", async () => {
  const road: RoadEdge = {
    ...{ id: "way/5#0", from: "a", to: "b", class: "residential", lanes: 2, oneway: "both" },
    points: [
      { x: 10, y: 30, z: 40 },
      { x: 70, y: 30, z: 120 },
    ],
    speedKph: 30,
    layer: 0,
    bridge: false,
    tunnel: false,
  };
  const bounds = { minX: 0, minZ: 0, maxX: 250, maxZ: 250 };
  const samples = Array.from({ length: 9 }, () => 10);
  const chunk = {
    ...{ id: "0,0", lod: 0, bounds, roads: [road] },
    terrain: { heightmap: { bounds, columns: 3, rows: 3, samples } },
  } as unknown as WorldChunk;
  const via = [
    { t: 0.25, y: 11.5 },
    { t: 0.75, y: 13.2 },
  ];
  const works = await parseRoadworks(
    encodeRoadworks([
      { id: "0,0", changes: new Int16Array(9), decks: [{ road: 0, from: 12, to: 14, via }] },
    ]),
  );
  const [raised] = applyRoadworks(chunk, works).roads;
  expect(isRoadworksDeck(raised!)).toBe(true);
  expect(raised!.points.map(({ x, z }) => [x, z])).toEqual([
    [10, 40],
    [25, 60],
    [55, 100],
    [70, 120],
  ]);
  [12, 11.5, 13.2, 14].forEach((y, i) => expect(raised!.points[i]!.y).toBeCloseTo(y));
});

describe("streets cut by a tile line", () => {
  const piece = (id: string, x: number, bridge = false): RoadEdge => ({
    ...{ id, from: `${id}a`, to: `${id}b`, class: "residential", lanes: 2, oneway: "both" },
    points: [
      { x, y: 4.25, z: -12.5 },
      { x: x + 30, y: 5, z: -12.5 },
    ],
    speedKph: 30,
    layer: 0,
    bridge,
    tunnel: false,
  });

  it("preserves the direction of a two-centimetre cut in the neighbouring tile", async () => {
    const points = [
      { x: -7750, y: 165.27, z: Math.fround(-8104.677) },
      { x: Math.fround(-7749.986), y: 165.27, z: Math.fround(-8104.661) },
    ];
    const beyond = [{ ...piece("way/1#0", -7750), points }];
    const works = await parseRoadworks(
      encodeRoadworks([{ id: "-32,-33", changes: new Int16Array(4), decks: [], beyond }]),
    );
    expect(works.tile("-32,-33")?.beyond?.[0]?.points).toEqual(points);
  });

  it("hands each tile its neighbour's pieces, decks included, and keeps old files readable", async () => {
    const [ground, deck, bridge] = [
      piece("way/1#0", 250),
      markRoadworksDeck(piece("way/2#0", 250)),
      piece("way/3#0", 250, true),
    ];
    const changes = new Int16Array(4);
    const parsed = await parseRoadworks(
      encodeRoadworks([
        { id: "0,0", changes, decks: [], beyond: [ground, deck, bridge] },
        { id: "1,0", changes: Int16Array.from([1, 2, 3, 4]), decks: [], beyond: [ground] },
        { id: "2,0", changes: Int16Array.from([1, 2, 3, 4]), decks: [] },
      ]),
    );
    const found = parsed.tile("0,0")!.beyond!;
    expect(found).toEqual([ground, deck, bridge]);
    expect(found.map(isRoadworksDeck)).toEqual([false, true, false]);
    expect(parsed.tile("1,0")!.beyond![0]).toBe(found[0]);
    expect(parsed.tile("1,0")!.changes).toEqual(Int16Array.from([1, 2, 3, 4]));
    expect(parsed.tile("2,0")!.beyond).toBeUndefined();
  });

  it("keeps the plan of streets past the tile line with the tile and its copies", async () => {
    const bounds = { minX: -250, minZ: 0, maxX: 0, maxZ: 250 };
    const samples = [10, 10, 10, 10];
    const chunk = {
      ...{ id: "-1,0", lod: 0, bounds, roads: [], landuse: [] },
      terrain: { heightmap: { bounds, columns: 2, rows: 2, samples } },
    } as unknown as WorldChunk;
    const street = { ...piece("way/4", 3.2), lanes: 3, class: "tertiary" as const };
    const changes = new Int16Array(4);
    const works = await parseRoadworks(
      encodeRoadworks([{ id: "-1,0", changes, decks: [], beside: [street] }]),
    );
    const next = applyRoadworks(chunk, works);
    const [kept] = streetsBeside({ ...next });
    expect(kept).toMatchObject({ id: "way/4", class: "tertiary", lanes: 3, bridge: false });
    expect(kept!.points.map(({ x, z }) => [x, z])).toEqual([
      [3.2, -12.5],
      [33.2, -12.5],
    ]);
    expect(streetsBeside(chunk)).toEqual([]);
  });

  it("follows the roads of a tile through later copies", () => {
    const own = [piece("way/8#0", 200), piece("way/9#0", 210)];
    const beside = [piece("way/1#0", 250)];
    markRoadsBeyond(own, beside);
    expect(roadsBeyond(own.slice(1))).toBe(beside);
    expect(roadsBeyond([piece("way/8#0", 200)])).toEqual([]);
  });
});
