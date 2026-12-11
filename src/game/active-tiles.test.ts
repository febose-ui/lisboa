import { describe, expect, it } from "vitest";
import type { ChunkId, WorldChunk } from "../contracts";
import { createTrafficWindow, tileDistanceSquared } from "./active-tiles";

function tile(column: number) {
  return {
    id: `${column},0`,
    bounds: { minX: column * 250, maxX: (column + 1) * 250, minZ: 0, maxZ: 250 },
  } as WorldChunk;
}
describe("active simulation tiles", () => {
  it("uses the nearest edge and is continuous across seams", () => {
    const bounds = tile(-1).bounds;
    expect(tileDistanceSquared({ x: -10, z: 30 }, bounds)).toBe(0);
    expect(tileDistanceSquared({ x: 3, z: -4 }, bounds)).toBe(25);
    expect(tileDistanceSquared({ x: 0, z: 100 }, bounds)).toBe(0);
  });
  it("ignores skyline changes but catches travel, LOD replacements and unloads", () => {
    const select = createTrafficWindow();
    const loaded = new Map<ChunkId, WorldChunk>();
    const put = (column: number) => {
      const t = tile(column);
      loaded.set(t.id, t);
      return t;
    };
    const near = put(0),
      approaching = put(2);
    const origin = { x: 0, z: 0 };
    expect([...select(loaded, origin, true)!]).toEqual([near]);
    put(5);
    expect(select(loaded, origin, true)).toBeUndefined();
    expect(select(loaded, { x: 63, z: 0 }, false)).toBeUndefined();
    expect([...select(loaded, { x: 64, z: 0 }, false)!]).toEqual([near, approaching]);
    const replacement = put(0);
    expect([...select(loaded, { x: 64, z: 0 }, true)!][0]).toBe(replacement);
    loaded.delete(approaching.id);
    expect([...select(loaded, { x: 64, z: 0 }, true)!]).toEqual([replacement]);
    expect([...select(loaded, { x: 1250, z: 0 }, false)!]).toEqual([tile(5)]);
  });
});
