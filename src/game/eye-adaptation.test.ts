import { describe, expect, it } from "vitest";
import { createSceneMeter, createEyeAdaptation, targetExposure } from "./eye-adaptation";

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

describe("scene meter", () => {
  it("tracks log luminance with asymmetric adaptation and bounded EV", () => {
    const meter = createSceneMeter();
    meter.measure(Math.log(0.001));
    for (let i = 0; i < 90; i++) meter.update(1 / 60, 1, 1);
    const brightEV = Math.log2(meter.update(0, 1, 1));
    expect(brightEV).toBeCloseTo(0.38 * (1 - Math.exp(-1)), 6);
    meter.measure(Math.log(40));
    for (let i = 0; i < 36; i++) meter.update(1 / 60, 1, 1);
    expect(Math.log2(meter.update(0, 1, 1))).toBeCloseTo(
      -0.45 + (brightEV + 0.45) * Math.exp(-1),
      6,
    );
  });
  it("holds the complete output during a locked exposure and ignores invalid readback", () => {
    const meter = createSceneMeter();
    meter.measure(NaN);
    expect(meter.update(0.1, 1.2, 0.75)).toBeCloseTo(0.9);
    meter.lock(true);
    meter.measure(-100);
    expect(meter.update(0.1, 1, 1)).toBeCloseTo(0.9);
    meter.lock(false);
    expect(meter.update(0.1, 1, 1)).toBeCloseTo(1);
  });
});
