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

  it("updates near cascades every second frame and distant cascades less often", () => {
    expect(cascadeUpdateDue(13, 0, 0)).toBe(false);
    expect(cascadeUpdateDue(14, 0, 0)).toBe(true);
    expect(cascadeUpdateDue(13, 1, 0)).toBe(true);
    expect(cascadeUpdateDue(15, 1, 0)).toBe(false);
    expect(cascadeUpdateDue(11, 2, 0)).toBe(true);
    expect(cascadeUpdateDue(13, 3, 0)).toBe(false);
    expect(cascadeUpdateDue(15, 3, 0)).toBe(true);
    expect(cascadeUpdateDue(13, 3, 0.5)).toBe(true);
  });

  it("reserves a proportional tail for cascade blending", () => {
    expect(cascadeFadeStart(20, 80)).toBeCloseTo(72.8);
    expect(cascadeFadeStart(0, 10)).toBeCloseTo(8.5);
  });
});
