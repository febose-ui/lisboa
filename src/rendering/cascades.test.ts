import { describe, expect, it } from "vitest";
import {
  cascadeFadeStart,
  cascadeSplits,
  cascadeUpdateDue,
  shadowTexelSize,
  snapToShadowTexel,
} from "./cascades";

describe("sun shadow cascades", () => {
  it("produces monotonic practical splits from near to far", () => {
    const splits = cascadeSplits({ cascades: 4, nearM: 0.3, farM: 900 });
    expect(splits).toHaveLength(5);
    expect(splits[0]).toBeCloseTo(0.3);
    expect(splits[4]).toBeCloseTo(900);
    for (let i = 1; i < splits.length; i++) expect(splits[i]!).toBeGreaterThan(splits[i - 1]!);
    expect(splits[1]!).toBeLessThan(40);
    expect(splits[2]!).toBeLessThan(130);
  });

  it("snaps light-space translation exactly to texels", () => {
    const texel = shadowTexelSize(40, 2048);
    expect(snapToShadowTexel(10 + texel * 0.49, texel)).toBeCloseTo(10);
    expect(snapToShadowTexel(10 + texel * 0.51, texel)).toBeCloseTo(10 + texel);
    expect(snapToShadowTexel(Number.NaN, texel)).toBeNaN();
  });

  it("refreshes each tier at its cadence and overrides on half-texel motion", () => {
    for (const [index, count] of [8, 4, 2, 1].entries()) {
      expect(
        Array.from({ length: 8 }, (_, frame) => cascadeUpdateDue(frame, index, 0)).filter(Boolean),
      ).toHaveLength(count);
      expect(cascadeUpdateDue(3, index, 0.5)).toBe(true);
    }
  });
  it("reserves a proportional tail for cascade blending", () => {
    expect(cascadeFadeStart(20, 80)).toBeCloseTo(74);
    expect(cascadeFadeStart(0, 10)).toBeCloseTo(9);
  });
});
