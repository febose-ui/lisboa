import { describe, expect, it } from "vitest";
import type { BoundsXZ, ChunkId, GeoArea } from "../contracts";
import { makeArea, makeChunk, makeGrid } from "../world/terrain/test-helpers";
import { raiseDryGround } from "./lisbon-landmarks";

function tile(id: string, bounds: BoundsXZ, water: readonly GeoArea[] = []) {
  const grid = makeGrid(bounds, 2, 2, [-3, -3, -3, -3]);
  return { ...makeChunk(id as ChunkId, grid), water };
}

describe("raiseDryGround across a shared tile edge", () => {
  const leftBounds: BoundsXZ = { minX: -250, minZ: 0, maxX: 0, maxZ: 250 };
  const rightBounds: BoundsXZ = { minX: 0, minZ: 0, maxX: 250, maxZ: 250 };

  it("gives the shared edge samples the same height in both tiles", () => {
    const left = raiseDryGround(
      tile("left", leftBounds, [makeArea("water", { natural: "water" }, -10, 0, 0, 250)]),
    );
    const right = raiseDryGround(
      tile("right", rightBounds, [makeArea("water", { natural: "water" }, 0, 0, 0.2, 250)]),
    );
    const leftSamples = left.terrain.heightmap.samples;
    const rightSamples = right.terrain.heightmap.samples;
    // Shared edge columns: left (x = maxX) is index 1/3, right (x = minX) is index 0/2.
    expect(leftSamples[1]).toBe(-3);
    expect(leftSamples[3]).toBe(-3);
    expect(rightSamples[0]).toBe(leftSamples[1]);
    expect(rightSamples[2]).toBe(leftSamples[3]);
    // Away from the water, dry quays are lifted to the quay height.
    expect(leftSamples[0]).toBe(1);
    expect(rightSamples[1]).toBe(1);
  });

  it("leaves dry tiles untouched when no sample dips below the quay", () => {
    const dry = tile("dry", leftBounds);
    const flat = {
      ...dry,
      terrain: {
        ...dry.terrain,
        heightmap: { ...dry.terrain.heightmap, samples: [4, 4, 4, 4] },
      },
    };
    expect(raiseDryGround(flat)).toBe(flat);
  });
});
