import { expect, it } from "vitest";
import { driveDirection, meterPercent } from "./instruments";

it("shows the actual travel direction and stays neutral during drift at rest", () => {
  expect([-2, -0.12, 0, 0.14, 10].map(driveDirection)).toEqual(["R", "N", "N", "N", "D"]);
});
it("clamps damage and health arcs to a finite percentage", () => {
  expect([NaN, -0.1, 0.534, 1, 1.3].map(meterPercent)).toEqual([0, 0, 53, 100, 100]);
});
