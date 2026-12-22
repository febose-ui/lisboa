import { afterEach, describe, expect, it, vi } from "vitest";
import type { ChunkId, WorldChunk } from "../contracts";
import { flatGrid, makeArea, makeChunk } from "../world/terrain/test-helpers";
import { buildTileGeometry, packTile, tileBuffers, unpackTile } from "./tile-build";
import { createTileBuilder, tilesAround } from "./tile-builder";

const manifestUrl = new URL("http://localhost/world/manifest.json");

function tile(column: number, row: number): WorldChunk {
  const bounds = {
    minX: column * 250,
    maxX: (column + 1) * 250,
    minZ: row * 250,
    maxZ: (row + 1) * 250,
  };
  const { minX, minZ } = bounds;
  return {
    ...makeChunk(`${column},${row}`, flatGrid(bounds, 6, 6, 4)),
    buildings: [makeArea("way/1", { building: "yes" }, minX + 20, minZ + 20, minX + 40, minZ + 35)],
  };
}

const loaded = (...tiles: WorldChunk[]) =>
  new Map<ChunkId, WorldChunk>(tiles.map((t) => [t.id, t]));

afterEach(() => vi.restoreAllMocks());

describe("tile geometry", () => {
  it("survives the trip between threads", () => {
    const built = buildTileGeometry(tile(0, 0), [], { real: true });
    const packed = packTile(built);
    const sent = structuredClone(packed, { transfer: tileBuffers(packed) });
    // The sender gives its arrays away instead of copying them.
    expect(packed.ground.attributes[0]![1].length).toBe(0);

    const fresh = buildTileGeometry(tile(0, 0), [], { real: true });
    const back = unpackTile(sent);
    for (const [got, want] of [
      [back.ground, fresh.ground],
      [back.buildings!.geometry, fresh.buildings!.geometry],
    ] as const) {
      expect(Object.keys(got.attributes)).toEqual(Object.keys(want.attributes));
      expect(got.getAttribute("position").array).toEqual(want.getAttribute("position").array);
      expect(got.index?.array).toEqual(want.index?.array);
      expect(got.boundingSphere!.radius).toBeCloseTo(want.boundingSphere!.radius);
      expect(got.boundingBox!.max.y).toBeCloseTo(want.boundingBox!.max.y);
    }
    expect(back.fronts).toEqual(fresh.fronts);
    expect(back.items).toEqual(fresh.items);
    expect(back.items?.length).toBeGreaterThan(0);
    expect(back.buildings!.stats.accepted).toBe(1);
  });

  it("finds the eight tiles whose ground touches this one", () => {
    const all = [-1, 0, 1, 2].flatMap((x) => [-1, 0, 1, 2].map((z) => tile(x, z)));
    const around = tilesAround(loaded(...all), tile(0, 0));
    expect(around).toHaveLength(8);
    expect(around.some(({ id }) => id === "0,0" || id.includes("2"))).toBe(false);
  });
});

describe("tile builder", () => {
  it("builds on this thread when workers are unavailable", async () => {
    const builder = createTileBuilder(false, manifestUrl, () => {
      throw new Error("no workers");
    });
    const built = await builder.build(tile(0, 0), loaded());
    expect(built.buildings!.stats.accepted).toBe(1);
  });

  it("finishes the waiting tiles itself when the worker dies", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const target = new EventTarget();
    const terminate = vi.fn();
    const worker = Object.assign(target, { postMessage: vi.fn(), terminate });
    const builder = createTileBuilder(false, manifestUrl, () => worker as unknown as Worker);
    const waiting = builder.build(tile(0, 0), loaded(tile(1, 0)));
    // Settings, then the tile with only its neighbour's ground.
    expect(worker.postMessage).toHaveBeenCalledTimes(2);
    expect(worker.postMessage.mock.calls[1]![0].around[0].buildings).toEqual([]);
    target.dispatchEvent(new Event("error"));
    expect((await waiting).buildings!.stats.accepted).toBe(1);
    expect(terminate).toHaveBeenCalled();
    await builder.build(tile(0, 0), loaded());
    expect(worker.postMessage).toHaveBeenCalledTimes(2);
  });
});
