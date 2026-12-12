import { describe, expect, it } from "vitest";
import { createEyeAdaptation, targetExposure } from "./eye-adaptation";

describe("eye adaptation", () => {
  it("raises exposure in darkness faster than it lowers exposure in brightness", () => {
    const adaptation = createEyeAdaptation({
      initialExposure: 1,
      darkeningSeconds: 0.5,
      brighteningSeconds: 2,
    });
    const dark = adaptation.sample(Math.log(0.02), 0.5);
    expect(dark.exposure).toBeGreaterThan(1.3);
    adaptation.reset(2);
    const bright = adaptation.sample(Math.log(2), 0.5);
    expect(bright.exposure).toBeGreaterThan(1.5);
  });

  it("clamps exposure to the configured range", () => {
    expect(targetExposure(Math.log(0.0001))).toBeLessThanOrEqual(2.6);
    expect(targetExposure(Math.log(1000))).toBeGreaterThanOrEqual(0.35);
  });

  it("ignores invalid luminance without producing NaN exposure", () => {
    const adaptation = createEyeAdaptation();
    const sample = adaptation.sample(Number.NaN, 0.016);
    expect(Number.isFinite(sample.exposure)).toBe(true);
  });
});
