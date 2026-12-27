import { it, expect } from "vitest";
import { railStrip } from "./bica-rails";
const path = [
  { x: 0, z: 0 },
  { x: 0, z: 3 },
  { x: -1, z: 5 },
];
it("follows the grade and keeps the two running surfaces 900 mm apart", () => {
  const strip = railStrip(path, (_, z) => 5 - 0.16 * z)!;
  const p = strip.positions;
  expect((p[24]! + p[27]! - (p[6]! + p[9]!)) / 2).toBeCloseTo(0.9);
  expect(p[1]! - p[37]!).toBeCloseTo(0.16);
  expect(Math.max(...strip.indices)).toBe(p.length / 3 - 1);
  expect(strip.indices.length).toBe(6 * 6 * 6);
});
it("defers construction until the terrain is loaded", () => {
  expect(railStrip(path, (_, z) => (z > 2 ? undefined : 0))).toBeUndefined();
  expect(railStrip([], () => 0)).toBeUndefined();
});
