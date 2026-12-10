import { describe, expect, it } from "vitest";
import { chunkBounds } from "../../contracts";
import type { ChunkId, WorldChunk } from "../../contracts";
import {
  createMutableTerrainSampler,
  createStaticTerrainSampler,
  createTerrainSampler,
} from "./terrain-sampler";
import { flatGrid, makeChunk, makeGrid, rampGrid } from "./test-helpers";

function seamPair(): { west: WorldChunk; east: WorldChunk } {
  const westBounds = chunkBounds(0, 0);
  const eastBounds = chunkBounds(1, 0);
  const west = makeChunk("0,0", makeGrid(westBounds, 3, 3, [5, 6, 7, 5, 6, 7, 5, 6, 7]));
  const east = makeChunk("1,0", makeGrid(eastBounds, 3, 3, [7, 30, 30, 7, 30, 30, 7, 30, 30]));
  return { west, east };
}

describe("TerrainSampler over loaded tiles", () => {
  it("samples seams identically from either tile and prefers the half-open owner", () => {
    const { west, east } = seamPair();
    const sampler = createStaticTerrainSampler([west, east]);
    expect(sampler.getHeightAt(249.999, 100)).toBeCloseTo(7, 3);
    expect(sampler.getHeightAt(250, 100)).toBe(7);
    expect(sampler.getChunkAt(250, 100)?.id).toBe("1,0");
    // If the eastern tile is not loaded, the western tile's closed edge answers.
    const fallback = createStaticTerrainSampler([west]);
    expect(fallback.getHeightAt(250, 100)).toBe(7);
  });

  it("returns undefined outside loaded terrain and accepts a live tile map", () => {
    const { west, east } = seamPair();
    const live = new Map<ChunkId, WorldChunk>([["0,0", west]]);
    const sampler = createTerrainSampler(live);
    expect(sampler.getHeightAt(100, 100)).toBeCloseTo(5.8, 6);
    expect(sampler.getHeightAt(300, 100)).toBeUndefined();
    live.set("1,0", east);
    expect(sampler.getHeightAt(300, 100)).toBeCloseTo(16.2, 9);
    live.delete("1,0");
    expect(sampler.getHeightAt(300, 100)).toBeUndefined();
  });

  it("adds and removes tiles on a mutable sampler", () => {
    const { west, east } = seamPair();
    const sampler = createMutableTerrainSampler([west]);
    expect(sampler.getHeightAt(300, 100)).toBeUndefined();
    sampler.addChunk(east);
    expect(sampler.getHeightAt(300, 100)).toBeCloseTo(16.2, 9);
    expect(sampler.removeChunk("1,0")).toBe(true);
    expect(sampler.getHeightAt(300, 100)).toBeUndefined();
    sampler.addChunk(east);
    sampler.dispose();
    expect(sampler.chunks.size).toBe(0);
  });

  it("raycasts straight down and reports a surface hit", () => {
    const { west } = seamPair();
    const sampler = createStaticTerrainSampler([west]);
    const hit = sampler.raycastGround({ x: 50, y: 100, z: 100 }, { x: 0, y: -2, z: 0 }, 200);
    expect(hit).toBeDefined();
    expect(hit?.position.x).toBeCloseTo(50, 6);
    expect(hit?.position.z).toBeCloseTo(100, 6);
    expect(hit?.position.y).toBeCloseTo(5.4, 6);
    expect(hit?.distance).toBeCloseTo(100 - 5.4, 6);
    expect(hit?.chunkId).toBe("0,0");
    expect(hit?.normal.y).toBeGreaterThan(0.99);
  });

  it("respects maxDistance and returns undefined when the ray misses", () => {
    const { west } = seamPair();
    const sampler = createStaticTerrainSampler([west]);
    expect(
      sampler.raycastGround({ x: 50, y: 100, z: 100 }, { x: 0, y: -1, z: 0 }, 50),
    ).toBeUndefined();
    expect(
      sampler.raycastGround({ x: 50, y: 100, z: 100 }, { x: 0, y: 1, z: 0 }, 500),
    ).toBeUndefined();
    expect(
      sampler.raycastGround({ x: 50, y: 100, z: 100 }, { x: 0, y: 0, z: 0 }, 500),
    ).toBeUndefined();
  });

  it("snaps a ray that starts on or below the surface", () => {
    const { west } = seamPair();
    const sampler = createStaticTerrainSampler([west]);
    const hit = sampler.raycastGround({ x: 50, y: 2, z: 100 }, { x: 0, y: 1, z: 0 }, 20);
    expect(hit?.distance).toBe(0);
    expect(hit?.position.y).toBeCloseTo(5.4, 6);
  });

  it("intersects an angled ray and crosses a tile seam", () => {
    const { west, east } = seamPair();
    const sampler = createStaticTerrainSampler([west, east]);
    const flatWest = makeChunk("0,0", flatGrid(chunkBounds(0, 0), 3, 3, 10));
    const flatEast = makeChunk("1,0", flatGrid(chunkBounds(1, 0), 3, 3, 10));
    const flat = createStaticTerrainSampler([flatWest, flatEast]);
    const hit = flat.raycastGround({ x: 200, y: 30, z: 100 }, { x: 1, y: -0.2, z: 0 }, 400);
    expect(hit).toBeDefined();
    expect(hit?.position.x).toBeGreaterThan(250);
    expect(hit?.chunkId).toBe("1,0");
    expect(hit?.position.y).toBeCloseTo(10, 3);
    expect(hit?.distance).toBeCloseTo(101.98, 1);

    // Sloped tile produces a non-vertical normal.
    const sloped = makeChunk(
      "0,0",
      rampGrid(chunkBounds(0, 0), 5, 5, (x) => x * 0.2),
    );
    const slopeSampler = createStaticTerrainSampler([sloped]);
    const slopeHit = slopeSampler.raycastGround(
      { x: 100, y: 100, z: 100 },
      { x: 0, y: -1, z: 0 },
      200,
    );
    expect(slopeHit?.normal.x).toBeLessThan(-0.1);
    expect(sampler.getHeightAt(300, 100)).toBeCloseTo(16.2, 9);
  });

  it("handles long rays over a gap without inventing a hit", () => {
    const { west } = seamPair();
    const sampler = createStaticTerrainSampler([west]);
    const hit = sampler.raycastGround({ x: 100, y: 50, z: 100 }, { x: 1, y: -0.1, z: 0 }, 400);
    // The ray leaves the loaded tile, so there is no crossing to report.
    expect(hit).toBeUndefined();
  });

  it("finds rising rays that enter a tile below ground and cross its surface", () => {
    const east = makeChunk("1,0", flatGrid(chunkBounds(1, 0), 3, 3, 0));
    const sampler = createStaticTerrainSampler([east]);
    const hit = sampler.raycastGround({ x: 240, y: -11.53, z: 100 }, { x: 1, y: 1, z: 0 }, 30);
    expect(hit?.position.x).toBeCloseTo(251.53, 5);
    expect(hit?.distance).toBeCloseTo(11.53 * Math.SQRT2, 5);
  });

  it("reports a ray landing exactly on the surface at its range limit", () => {
    const tile = makeChunk("0,0", flatGrid(chunkBounds(0, 0), 3, 3, 0));
    const sampler = createStaticTerrainSampler([tile]);
    const hit = sampler.raycastGround({ x: 50, y: 4, z: 100 }, { x: 3, y: -4, z: 0 }, 5);
    expect(hit).toMatchObject({ distance: 5, position: { x: 53, y: 0, z: 100 } });
  });
});
