import { expect, it } from "vitest";
import type { BoundsXZ, ChunkId } from "../contracts";
import { createSplatContext, splatWeightsAt } from "../world/terrain/splat";
import { makeChunk, makeGrid } from "../world/terrain/test-helpers";
import { prepareLisbonLandmarkChunk } from "./lisbon-landmarks";

const tile = (id: ChunkId, bounds: BoundsXZ) =>
  prepareLisbonLandmarkChunk(makeChunk(id, makeGrid(bounds, 2, 2, [15, 15, 15, 15])));

it("paves Restauradores with limestone and leaves other tiles alone", () => {
  const square = tile("-2,-4", { minX: -500, minZ: -1000, maxX: -250, maxZ: -750 });
  expect(splatWeightsAt(createSplatContext(square), -455, -905).calcada).toBeGreaterThan(0.9);
  const park = tile("-4,-8", { minX: -1000, minZ: -2000, maxX: -750, maxZ: -1750 });
  expect(park.landuse).toEqual([]);
});
