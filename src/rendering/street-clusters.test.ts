import { it, expect } from "vitest";
import { streetGrid } from "./street-clusters";
const eye = { x: 0, z: 0 };
const ids = new Uint8Array(32 * 32 * 4);
const tile = () => Array.from(ids.slice((16 * 32 + 16) * 4, (16 * 32 + 17) * 4));
it("orders each local light list by distance to tile centre and caps its length", () => {
  const lamps = [0, 1, 2, 3, 4, 5].map((x) => ({ x, y: 0, z: 4 }));
  const grid = streetGrid(lamps, eye, 64, ids);
  expect(tile().map((id) => grid.sources[id - 1]?.x)).toEqual([4, 3, 5, 2]);
  expect(ids[0]).toBe(0);
  streetGrid(lamps, eye, 0, ids);
  expect(ids.some(Boolean)).toBe(false);
});
it("selects the same nearest sources across streaming orders and snaps the grid", () => {
  const lamps = Array.from({ length: 100 }, (_, x) => ({ x, y: 0, z: 4 }));
  const a = streetGrid(lamps, eye, 64, ids);
  expect(a.sources.length).toBe(64);
  const b = streetGrid(lamps.reverse(), { x: 3, z: -2 }, 64, ids);
  expect(b).toEqual(a);
  expect(streetGrid(lamps, { x: 8, z: 0 }, 64, ids).x).toBe(a.x + 8);
});
