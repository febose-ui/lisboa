import { describe, expect, it } from "vitest";
import { automaticQuality, createQualityPicker } from "./render-scale";

import { createGpuScaleController } from "./render-scale-smooth";

describe("adaptive framebuffer scale", () => {
  it("holds native scale through occasional long frames", () => {
    const scale = createGpuScaleController();
    for (let i = 0; i < 6; i++) {
      expect(scale.sample(90, null, 12.5)).toBe(1);
      for (let j = 0; j < 24; j++) expect(scale.sample(16.7, null, 12.5)).toBe(1);
    }
  });
  it("lowers in steps under sustained load, then waits for stable frames to restore detail", () => {
    const scale = createGpuScaleController();
    const changes = (count: number, ms: number) => {
      const result = [];
      for (let i = 0; i < count; i++) {
        const previous = scale.current;
        const next = scale.sample(ms, null, 12.5);
        if (next !== previous) result.push(next);
      }
      return result;
    };
    expect(changes(240, 32)).toEqual([0.95, 0.9, 0.85]);
    expect(changes(160, 16.7)).toEqual([]);
    expect(changes(1100, 16.7)).toEqual([0.9, 0.95, 1]);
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
