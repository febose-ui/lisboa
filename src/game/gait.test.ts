import { describe, expect, it } from "vitest";
import { sampleGait } from "./gait";

describe("two-link walking and running cycles", () => {
  for (const [stride, run] of [
    [1.38, 0],
    [1.45, 0],
    [1.7, 0.5],
    [1.96, 1],
    [2.35, 1],
  ] as const) {
    it(`plants each foot through stance and clears the ground on recovery at ${stride} m`, () => {
      for (const side of ["left", "right"] as const) {
        let peak = 0;
        for (let i = 0; i < 200; i++) {
          const t = i / 200;
          const gait = sampleGait((t + (side === "right" ? 0.5 : 0)) % 1, stride, run);
          const { hip, knee } = gait[side];
          const forward = 0.42 * Math.sin(hip) + 0.41 * Math.sin(hip + knee);
          const lift = 0.83 + gait.bob - 0.42 * Math.cos(hip) - 0.41 * Math.cos(hip + knee);
          const stance = 0.54 - 0.22 * run;
          expect(lift).toBeGreaterThan(-1e-6);
          if (t < stance) {
            expect(lift).toBeCloseTo(0, 6);
            expect(forward + t * stride).toBeCloseTo((stride * stance) / 2, 6);
          }
          peak = Math.max(peak, lift);
        }
        expect(peak).toBeGreaterThan(0.09 + 0.22 * run);
      }
    });
  }
});
