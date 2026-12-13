import { it, expect } from "vitest";
import { waterFresnel, estuarySlope } from "./estuary";
it("reflects grazing rays and transmits nearly all normal incidence", () => {
  expect(waterFresnel(-1)).toBe(1);
  expect(waterFresnel(1)).toBeCloseTo(0.02037, 5);
  expect(waterFresnel(0.1)).toBeGreaterThan(waterFresnel(0.9));
});
it("keeps world-space slopes continuous across tile boundaries", () => {
  const a = estuarySlope(250 - 1e-6, 500, 24),
    b = estuarySlope(250 + 1e-6, 500, 24);
  expect(a[0]).toBeCloseTo(b[0]!, 5);
  expect(a[1]).toBeCloseTo(b[1]!, 5);
  expect(Math.hypot(...a)).toBeLessThan(0.15);
  expect(estuarySlope(250, 500, 24.5)).not.toEqual(a);
});
