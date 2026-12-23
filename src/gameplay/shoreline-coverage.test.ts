import { describe, expect, it, vi } from "vitest";
import type { ChunkId, WorldChunk } from "../contracts";
import { createRiverRescue, createShoreline } from "./shoreline";
import type { CharacterPhysics } from "../player";

function chunkWithWater(): WorldChunk {
  return {
    id: "0,0" as ChunkId,
    bounds: { minX: 0, minZ: 0, maxX: 100, maxZ: 100 },
    lod: 0,
    terrain: {
      mesh: null,
      heightmap: {
        bounds: { minX: 0, minZ: 0, maxX: 100, maxZ: 100 },
        columns: 2,
        rows: 2,
        samples: [0, 0, 0, 0],
      },
    },
    roads: [],
    buildings: [],
    landuse: [],
    water: [
      {
        id: "water",
        tags: { natural: "water" },
        footprint: {
          outer: [
            { x: 10, z: 10 },
            { x: 90, z: 10 },
            { x: 90, z: 90 },
            { x: 10, z: 90 },
          ],
          holes: [
            [
              { x: 40, z: 40 },
              { x: 60, z: 40 },
              { x: 60, z: 60 },
              { x: 40, z: 60 },
            ],
          ],
        },
      },
    ],
    props: [],
    navData: { nodes: [], links: [] },
  };
}

const loaded = new Map<ChunkId, WorldChunk>([["0,0" as ChunkId, chunkWithWater()]]);
const seaLevel = { getHeightAt: (x: number) => (x > 95 ? 2 : 0) };

describe("shoreline coverage", () => {
  it("treats a water polygon as water only below the dry height", () => {
    const shore = createShoreline(loaded, seaLevel);
    expect(shore.isWater({ x: 20, z: 20 })).toBe(true);
    expect(shore.isWater({ x: 50, z: 50 })).toBe(false);
    expect(shore.isWater({ x: 5, z: 5 })).toBe(false);
    expect(shore.isWater({ x: 97, z: 50 })).toBe(false);
  });

  it("treats land as dry when the terrain has no height sample", () => {
    const shore = createShoreline(loaded, { getHeightAt: () => undefined });
    expect(shore.isWater({ x: 20, z: 20 })).toBe(false);
  });

  it("treats points in unloaded tiles as dry", () => {
    const shore = createShoreline(loaded, seaLevel);
    expect(shore.isWater({ x: 120, z: 20 })).toBe(false);
  });

  it("blocks walking into the river but allows walking out and on bridges", () => {
    const shore = createShoreline(loaded, seaLevel);
    const move = vi.fn<CharacterPhysics["move"]>();
    const physics: CharacterPhysics = {
      sampleGround: () => undefined,
      move,
    };
    const guarded = shore.guard(physics);

    move.mockReturnValue({ position: { x: 30, y: 0, z: 20 }, blocked: false, block: null });
    const wet = guarded.move(
      { x: 5, y: 0, z: 20 },
      { x: 25, y: 0, z: 0 },
      { height: 1.8, radius: 0.35, stepHeight: 0.35, grounded: true },
    );
    expect(wet.position).toEqual({ x: 5, y: 0, z: 20 });
    expect(wet.blocked).toBe(true);
    expect(wet.block).toEqual({ kind: "obstacle", height: 2 });

    move.mockClear();
    move.mockReturnValueOnce({ position: { x: 25, y: 0, z: 20 }, blocked: false, block: null });
    move.mockReturnValueOnce({ position: { x: 25, y: 0, z: 20 }, blocked: false, block: null });
    move.mockReturnValueOnce({ position: { x: 5, y: 0, z: 25 }, blocked: false, block: null });
    const slid = guarded.move(
      { x: 5, y: 0, z: 20 },
      { x: 20, y: 0, z: 5 },
      { height: 1.8, radius: 0.35, stepHeight: 0.35, grounded: true },
    );
    expect(slid.position).toEqual({ x: 5, y: 0, z: 25 });
    expect(slid.blocked).toBe(true);

    move.mockClear();
    move.mockReturnValueOnce({ position: { x: 20, y: 0, z: 20 }, blocked: false, block: null });
    const fromWater = guarded.move(
      { x: 20, y: 0, z: 20 },
      { x: 0, y: 0, z: 0 },
      { height: 1.8, radius: 0.35, stepHeight: 0.35, grounded: true },
    );
    expect(fromWater.position).toEqual({ x: 20, y: 0, z: 20 });

    move.mockClear();
    move.mockReturnValueOnce({ position: { x: 20, y: 5, z: 20 }, blocked: false, block: null });
    const bridge = guarded.move(
      { x: 5, y: 5, z: 20 },
      { x: 15, y: 0, z: 0 },
      { height: 1.8, radius: 0.35, stepHeight: 0.35, grounded: true },
    );
    expect(bridge.position).toEqual({ x: 20, y: 5, z: 20 });
    expect(bridge.blocked).toBe(false);
    expect(move).toHaveBeenCalledTimes(1);
  });
});

describe("river rescue coverage", () => {
  it("returns the player to the oldest dry mark after wading long enough", () => {
    const rescue = createRiverRescue((point) => point.x > 10);
    expect(rescue.wading).toBe(false);
    expect(rescue.update(0.5, { x: 0, y: 0, z: 0 }, 0)).toBeUndefined();
    expect(rescue.update(1, { x: 20, y: 0, z: 0 }, 0)).toBeUndefined();
    expect(rescue.wading).toBe(true);
    expect(rescue.wading).toBe(true);
    expect(rescue.update(1, { x: 20, y: 0, z: 0 }, 0)).toEqual({
      position: { x: 0, y: 0, z: 0 },
      heading: 0,
    });
    expect(rescue.wading).toBe(false);
  });

  it("never rescues a player who is already wet before marking dry land", () => {
    const rescue = createRiverRescue(() => true);
    expect(rescue.update(2, { x: 1, y: 0, z: 1 }, 0)).toBeUndefined();
  });

  it("treats walking on a bridge deck as dry and rescues back onto it", () => {
    const rescue = createRiverRescue(() => true);
    expect(rescue.update(2, { x: 1, y: 3, z: 1 }, 0)).toBeUndefined();
    expect(rescue.update(2, { x: 1, y: 0, z: 1 }, 0)).toEqual({
      position: { x: 1, y: 3, z: 1 },
      heading: 0,
    });
  });

  it("keeps the last few dry marks so a rescue lands off the water's edge", () => {
    const rescue = createRiverRescue((point) => point.x > 10);
    rescue.update(1, { x: 0, y: 0, z: 0 }, 0);
    rescue.update(1, { x: 5, y: 0, z: 0 }, 0);
    rescue.update(2, { x: 20, y: 0, z: 0 }, 0);
    expect(rescue.update(2, { x: 20, y: 0, z: 0 }, 0)).toEqual({
      position: { x: 0, y: 0, z: 0 },
      heading: 0,
    });
  });
});
