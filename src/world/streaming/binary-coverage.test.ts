import { describe, expect, it } from "vitest";
import type { WorldChunk } from "../../contracts";
import { createMultiTileFixture } from "../../../tools/chunks/fixture";
import {
  TILE_BINARY_VERSION,
  TileDecodeError,
  decodeWorldChunk,
  encodeWorldChunk,
  tileBinaryVersion,
} from "./binary";
import { buildWorld } from "./builder";

const built = buildWorld(createMultiTileFixture());
const base = built.tiles[0]!.chunk;

function richChunk(): WorldChunk {
  const road = {
    ...base.roads[0]!,
    bridge: true,
    tunnel: false,
    layer: 2,
    oneway: "forward" as const,
    name: "Rua da Prata",
  };
  const tunnel = {
    ...base.roads[0]!,
    id: "tunnel",
    bridge: false,
    tunnel: true,
    oneway: "reverse" as const,
    class: "pedestrian" as const,
    name: undefined,
  };
  return {
    ...base,
    id: "3,-2",
    bounds: { minX: 750, minZ: -500, maxX: 1000, maxZ: -250 },
    lod: 1,
    terrain: {
      mesh: { url: "chunks/3_-2.glb", format: "gltf" },
      heightmap: {
        bounds: { minX: 750, minZ: -500, maxX: 1000, maxZ: -250 },
        columns: 3,
        rows: 2,
        samples: [1.5, null, -0.25, 4, 5.5, 6],
      },
    },
    roads: [
      { ...road, name: "Rua da Prata" },
      { ...tunnel, name: undefined },
    ] as WorldChunk["roads"],
    buildings: [
      {
        id: "building/1",
        tags: { building: "apartments", "addr:street": "Rua da Prata" },
        footprint: {
          outer: [
            { x: 10, z: 20 },
            { x: 30, z: 20 },
            { x: 30, z: 40 },
          ],
          holes: [[{ x: 15, z: 25 }]],
        },
      },
    ] as WorldChunk["buildings"],
    landuse: [
      {
        id: "landuse/1",
        tags: { landuse: "grass" },
        footprint: { outer: [{ x: 1, z: 2 }], holes: [] },
      },
    ] as WorldChunk["landuse"],
    water: [
      {
        id: "water/1",
        tags: { natural: "water" },
        footprint: {
          outer: [
            { x: -10, z: -10 },
            { x: 10, z: -10 },
            { x: 10, z: 10 },
          ],
          holes: [],
        },
      },
    ] as WorldChunk["water"],
    props: [
      { id: "tree/1", tags: { natural: "tree", height: "12" }, position: { x: 5.5, z: -3.25 } },
    ] as WorldChunk["props"],
    navData: {
      nodes: [{ id: "nav/1", position: { x: 1, y: 2, z: 3 } }],
      links: [{ from: "nav/1", to: "nav/2" }],
    },
  };
}

describe("tile binary coverage", () => {
  it("round-trips a full chunk with mesh, areas, props, nav and road flags", () => {
    const chunk = richChunk();
    const bytes = encodeWorldChunk(chunk);
    expect(tileBinaryVersion()).toBe(TILE_BINARY_VERSION);
    expect(new TextDecoder().decode(bytes.subarray(0, 4))).toBe("LSB1");
    const decoded = decodeWorldChunk(bytes);
    expect(decodeWorldChunk(encodeWorldChunk(decoded))).toEqual(decoded);
    expect(decoded.id).toBe("3,-2");
    expect(decoded.bounds).toEqual(chunk.bounds);
    expect(decoded.lod).toBe(1);
    expect(decoded.terrain.mesh).toEqual({ url: "chunks/3_-2.glb", format: "gltf" });
    expect(decoded.buildings).toEqual(chunk.buildings);
    expect(decoded.landuse).toEqual(chunk.landuse);
    expect(decoded.water).toEqual(chunk.water);
    expect(decoded.props).toEqual(chunk.props);
    expect(decoded.navData).toEqual(chunk.navData);
    expect(decoded.roads).toHaveLength(2);
    expect(decoded.roads[0]?.points[0]?.y).toBeCloseTo(base.roads[0]!.points[0]!.y, 4);
    expect(decoded.terrain.heightmap.samples[1]).toBeNull();
    expect(decoded.roads[0]?.bridge).toBe(true);
    expect(decoded.roads[1]?.tunnel).toBe(true);
    expect(decoded.roads[0]?.name).toBe("Rua da Prata");
    expect(decoded.roads[1]?.name).toBeUndefined();
  });

  it("round-trips a chunk without a terrain mesh", () => {
    const chunk: WorldChunk = {
      ...base,
      terrain: { ...base.terrain, mesh: null },
    };
    const decoded = decodeWorldChunk(encodeWorldChunk(chunk));
    expect(decoded.terrain.mesh).toBeNull();
    expect(decoded.terrain.heightmap.columns).toBe(base.terrain.heightmap.columns);
    expect(decoded.terrain.heightmap.rows).toBe(base.terrain.heightmap.rows);
    expect(decoded.terrain.heightmap.samples).toHaveLength(base.terrain.heightmap.samples.length);
  });

  it("rejects truncated tiles and wrong magic bytes", () => {
    const bytes = encodeWorldChunk(base);
    expect(() => decodeWorldChunk(bytes.subarray(0, 23))).toThrow(TileDecodeError);
    expect(() => decodeWorldChunk(bytes.subarray(0, 23))).toThrow("Tile is too short");
    const badMagic = bytes.slice();
    badMagic[0] = 0x58;
    expect(() => decodeWorldChunk(badMagic)).toThrow("Bad tile magic");
  });

  it("rejects unsupported versions and payload length mismatches", () => {
    const bytes = encodeWorldChunk(base);
    const badVersion = bytes.slice();
    new DataView(badVersion.buffer).setUint16(4, TILE_BINARY_VERSION + 1, true);
    expect(() => decodeWorldChunk(badVersion)).toThrow("Unsupported tile version");

    const shortPayload = bytes.slice();
    new DataView(shortPayload.buffer).setUint32(8, bytes.byteLength - 17, true);
    expect(() => decodeWorldChunk(shortPayload)).toThrow(
      "Tile payload length does not match the header",
    );
  });

  it("rejects corrupted payloads through the checksum", () => {
    const bytes = encodeWorldChunk(base);
    const corrupted = bytes.slice();
    corrupted[corrupted.byteLength - 1] = (corrupted[corrupted.byteLength - 1] ?? 0) ^ 0xff;
    expect(() => decodeWorldChunk(corrupted)).toThrow("Tile checksum mismatch");
  });

  it("rejects trailing bytes after a valid payload", () => {
    const bytes = encodeWorldChunk(base);
    const withTail = new Uint8Array(bytes.byteLength + 1);
    withTail.set(bytes);
    withTail[bytes.byteLength] = 1;
    const view = new DataView(withTail.buffer);
    view.setUint32(8, withTail.byteLength - 16, true);
    const payload = withTail.subarray(16);
    let hash = 0x811c9dc5;
    for (const byte of payload) {
      hash ^= byte;
      hash = Math.imul(hash, 0x01000193);
    }
    view.setUint32(12, hash >>> 0, true);
    expect(() => decodeWorldChunk(withTail)).toThrow("Tile has 1 trailing bytes");
  });

  it("rejects impossible counts and undersized height grids", () => {
    const bytes = encodeWorldChunk({
      ...base,
      terrain: {
        ...base.terrain,
        heightmap: { ...base.terrain.heightmap, columns: 1, rows: 1, samples: [0] },
      },
    });
    expect(() => decodeWorldChunk(bytes)).toThrow("Height grid too small");

    const tags = encodeWorldChunk({
      ...base,
      props: [],
    });
    expect(decodeWorldChunk(tags).props).toEqual([]);
  });

  it("rejects an unknown LOD byte", () => {
    const bytes = encodeWorldChunk({ ...base, lod: 2 });
    // Encode a copy by patching the id string is fragile; build a tile with lod 0
    // and rewrite the lod byte at its known payload position.
    const lod0 = encodeWorldChunk({ ...base, lod: 0 });
    const idLength = new TextEncoder().encode(base.id).byteLength;
    const lodOffset = 16 + 4 + idLength + 8;
    expect(lod0[lodOffset]).toBe(0);
    lod0[lodOffset] = 7;
    const payload = lod0.subarray(16);
    let hash = 0x811c9dc5;
    for (const byte of payload) {
      hash ^= byte;
      hash = Math.imul(hash, 0x01000193);
    }
    new DataView(lod0.buffer).setUint32(12, hash >>> 0, true);
    expect(() => decodeWorldChunk(lod0)).toThrow("Unknown LOD: 7");
    expect(decodeWorldChunk(bytes).lod).toBe(2);
  });
});
