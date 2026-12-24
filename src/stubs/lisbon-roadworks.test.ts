import { expect, it } from "vitest";
import { flatGrid, makeChunk, makeRoad } from "../world/terrain/test-helpers";
import { createTerrainSampler, encodeRoadworks, parseRoadworks } from "../world/terrain";
import { buildRoadMeshes } from "../world/roads";
import { gradeChunk } from "./lisbon-roadworks";

const bounds = { minX: 0, minZ: 0, maxX: 40, maxZ: 40 };
const street = makeRoad("way/7#0", [
  { x: 5, z: 20, y: 10 },
  { x: 35, z: 20, y: 10 },
]);

it("grades a tile once, and leaves it alone without the file", async () => {
  const chunk = makeChunk("0,0", flatGrid(bounds, 9, 9, 10), { roads: [street] });
  const works = await parseRoadworks(
    encodeRoadworks([{ id: "0,0", changes: new Int16Array(81).fill(50), decks: [] }]),
  );
  expect(gradeChunk(chunk, undefined)).toBe(chunk);
  const graded = gradeChunk(chunk, works);
  expect(graded.terrain.heightmap.samples[0]).toBeCloseTo(10.5);
  expect(graded.roads[0]!.points[0]!.y).toBeCloseTo(10.5);
  expect(gradeChunk(graded, works)).toBe(graded);
});

it("draws and collides with a street the ground is too coarse to carry", async () => {
  const chunk = makeChunk("0,0", flatGrid(bounds, 9, 9, 10), { roads: [street] });
  const works = await parseRoadworks(
    encodeRoadworks([
      { id: "0,0", changes: new Int16Array(81), decks: [{ road: 0, from: 11, to: 12 }] },
    ]),
  );
  const graded = gradeChunk(chunk, works);
  const terrain = createTerrainSampler(new Map([[graded.id, graded]]));
  const roads = buildRoadMeshes(graded, { terrain } as never);
  roads.elevatedDriveSurface!.computeBoundingBox();
  const { min, max } = roads.elevatedDriveSurface!.boundingBox!;
  expect(min.y).toBeCloseTo(11, 0);
  expect(max.y).toBeCloseTo(12, 0);
});
