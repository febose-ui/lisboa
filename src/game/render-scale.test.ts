import { describe, expect, it } from "vitest";
import { automaticQuality, createQualityPicker, createRenderScale } from "./render-scale";

const target = 1000 / 60;
const samples = (scale: ReturnType<typeof createRenderScale>, count: number, ms: number) =>
  Array.from({ length: count }, () => scale.sample(ms, target)).filter(
    (value) => value !== undefined,
  );

describe("adaptive framebuffer scale", () => {
  it("holds native scale through occasional long frames", () => {
    const scale = createRenderScale();
    for (let run = 0; run < 6; run++) {
      expect(scale.sample(90, target)).toBeUndefined();
      expect(samples(scale, 24, 16.7)).toEqual([]);
    }
  });

  it("lowers in steps under sustained load, then waits for stable frames to restore detail", () => {
    const scale = createRenderScale();
    expect(samples(scale, 240, 32)).toEqual([0.9, 0.8, 0.7]);
    expect(samples(scale, 160, 16.7)).toEqual([]);
    expect(samples(scale, 1100, 16.7)).toEqual([0.8, 0.9, 1]);
  });
});

describe("automatic graphics recommendation", () => {
  it("uses Cinematic on hardware, honours a Balanced recommendation and uses Fast on software", () => {
    expect(automaticQuality(false, null)).toBe("high");
    expect(automaticQuality(false, "unknown")).toBe("high");
    expect(automaticQuality(false, "balanced")).toBe("medium");
    expect(automaticQuality(false, "medium")).toBe("medium");
    expect(automaticQuality(true, null)).toBe("low");
    expect(automaticQuality(false, "low")).toBe("low");
  });

  it("waits for the scale controller and distinguishes persistent misses from tile uploads", () => {
    const sample = createQualityPicker();
    for (let i = 0; i < 200; i++) expect(sample(35, 0.9)).toBe(false);
    for (let i = 0; i < 50; i++) {
      expect(sample(50, 0.8)).toBe(false);
      expect(sample(16.7, 0.8)).toBe(false);
      expect(sample(16.7, 0.8)).toBe(false);
    }
    for (let i = 0; i < 59; i++) expect(sample(40, 0.7)).toBe(false);
    expect(sample(40, 0.7)).toBe(true);
    expect(sample(6000, 0.7)).toBe(false);
  });
});
