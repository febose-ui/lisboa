import { expect, it } from "vitest";
import type { BoundsXZ, ChunkId, GeoArea, WorldChunk } from "../../../contracts";
import { makeArea, makeChunk, makeGrid } from "../../terrain/test-helpers";
import { raiseDryGround } from "./quays";
import { prepareLandmarkChunk } from "./registry";

const LEFT: BoundsXZ = { minX: -5250, minZ: 0, maxX: -5000, maxZ: 250 };
const RIGHT: BoundsXZ = { minX: -5000, minZ: 0, maxX: -4750, maxZ: 250 };
const river = (minX: number, minZ: number, maxX: number, maxZ: number) =>
  makeArea("river", { natural: "water" }, minX, minZ, maxX, maxZ);

function tile(id: ChunkId, bounds: BoundsXZ, water: readonly GeoArea[], count = 2, height = -3) {
  const grid = makeGrid(bounds, count, count, Array<number>(count * count).fill(height));
  return { ...makeChunk(id, grid), water };
}
const heights = (chunk: ReturnType<typeof raiseDryGround>) => chunk.terrain.heightmap.samples;

it("gives the shared edge samples the same height in both tiles", () => {
  const left = heights(raiseDryGround(tile("-21,0", LEFT, [river(-5010, 0, -5000, 250)])));
  const right = heights(raiseDryGround(tile("-20,0", RIGHT, [river(-5000, 0, -4999.8, 250)])));
  expect(left).toEqual([1, -3, 1, -3]);
  expect(right).toEqual([-3, 1, -3, 1]);
});

it("lifts dry quays and piers and leaves the bed and the outline alone", () => {
  const water = river(-5250, 50, -5000, 250);
  const pier = river(-5210, 90, -5090, 160).footprint.outer;
  const area = { ...water, footprint: { ...water.footprint, holes: [pier] } };
  const samples = heights(raiseDryGround(tile("-21,0", LEFT, [area], 6)));
  const at = (column: number, row: number) => samples[row * 6 + column];
  expect([0, 1, 2, 3, 4, 5].map((column) => at(column, 0))).toEqual([1, 1, 1, 1, 1, 1]);
  expect(at(2, 1)).toBe(-3);
  expect(at(0, 2)).toBe(-3);
  expect(at(2, 2)).toBe(1);
  expect(at(2, 3)).toBe(1);
  expect(at(2, 5)).toBe(-3);
});

it("returns a tile with nothing below the quay untouched", () => {
  const dry = tile("-21,0", LEFT, [], 2, 4);
  expect(raiseDryGround(dry)).toBe(dry);
});

it("leaves the open river beyond the survey at its level", () => {
  const sea = tile("-21,0", LEFT, [], 2, 0);
  expect(raiseDryGround(sea)).toBe(sea);
});

it("brings a riverside street up with its quay and keeps bridges where they are", () => {
  const road = (id: string, y: number, bridge = false) => ({
    id,
    bridge,
    tunnel: false,
    points: [-5200, -5100].map((x) => ({ x, y, z: 20 })),
  });
  const roads = [road("way/1#0", -3), road("way/2#0", -2, true)] as unknown as WorldChunk["roads"];
  const chunk = prepareLandmarkChunk({ ...tile("-21,0", LEFT, []), roads });
  expect(heights(chunk)).toEqual([1, 1, 1, 1]);
  expect(chunk.roads.map(({ points }) => points.map(({ y }) => y))).toEqual([
    [1, 1],
    [-2, -2],
  ]);
});
