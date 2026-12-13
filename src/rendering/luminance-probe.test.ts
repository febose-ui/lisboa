import { describe, expect, it } from "vitest";
import { SCENE_METER, adaptSceneEv } from "../game/eye-adaptation";
import { ADAPT_FRAGMENT, LuminanceProbePass, luminanceMipSizes } from "./luminance-probe";

describe("luminance mip reduction", () => {
  it("halves both dimensions down to one pixel", () => {
    expect(luminanceMipSizes(1920, 1080).at(-1)).toEqual([1, 1]);
    expect(luminanceMipSizes(1920, 1080)[0]).toEqual([960, 540]);
  });

  it("handles small and non-power-of-two inputs without an infinite chain", () => {
    expect(luminanceMipSizes(1, 1)).toEqual([[1, 1]]);
    const chain = luminanceMipSizes(1379, 921);
    expect(chain.length).toBeLessThanOrEqual(15);
    expect(chain.at(-1)).toEqual([1, 1]);
  });
});

describe("GPU eye adaptation", () => {
  it("generates the adaptation step from the scene meter constants", () => {
    for (const value of [
      SCENE_METER.keyLog,
      SCENE_METER.minEv,
      SCENE_METER.maxEv,
      SCENE_METER.openingSeconds,
      SCENE_METER.closingSeconds,
      SCENE_METER.maxStepSeconds,
      Math.LN2,
    ])
      expect(ADAPT_FRAGMENT).toContain(Number.isInteger(value) ? value.toFixed(1) : String(value));
    // Writes EV and the linear exposure the grade multiplies by.
    expect(ADAPT_FRAGMENT).toContain("gl_FragColor = vec4(ev, exp2(ev), 0.0, 1.0);");
    expect(ADAPT_FRAGMENT).toContain("(1.0 - exp(-clamp(seconds, 0.0,");
  });

  it("keeps the CPU reference step asymmetric and bounded", () => {
    const dark = Math.log(0.001);
    expect(adaptSceneEv(0, dark, 1.5)).toBeCloseTo(
      SCENE_METER.maxEv * -Math.expm1(-SCENE_METER.maxStepSeconds / SCENE_METER.openingSeconds),
      9,
    );
    let ev = 0;
    for (let i = 0; i < 600; i++) ev = adaptSceneEv(ev, Math.log(40), 1 / 60);
    expect(ev).toBeCloseTo(SCENE_METER.minEv, 4);
  });

  it("exposes a texture uniform and reads nothing back to the CPU", () => {
    const probe = new LuminanceProbePass();
    expect(probe.exposure.value).toBeDefined();
    expect("readLogAverage" in probe).toBe(false);
    expect(probe.needsSwap).toBe(false);
    probe.dispose();
  });
});
