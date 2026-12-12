import { describe, expect, it } from "vitest";
import { applyColourGrade, COLOUR_LOOKS, luminance, vignetteMultiplier } from "./colour-grade";

describe("colour grade", () => {
  it("keeps the natural look nearly neutral", () => {
    const input = [0.25, 0.5, 0.75] as const;
    const graded = applyColourGrade(input, COLOUR_LOOKS.natural);
    for (let channel = 0; channel < 3; channel++)
      expect(graded[channel]).toBeCloseTo(input[channel]!, 4);
  });

  it("warms Lisboa highlights without clipping midtones", () => {
    const graded = applyColourGrade([0.72, 0.64, 0.52], COLOUR_LOOKS.lisboa);
    expect(graded[0]).toBeGreaterThan(0.72);
    expect(graded[2]).toBeLessThan(0.6);
    expect(Math.max(...graded)).toBeLessThanOrEqual(1);
  });

  it("darkens noir edges with a shaped vignette", () => {
    const grade = COLOUR_LOOKS["noir-night"];
    expect(vignetteMultiplier(0.5, 0.5, grade)).toBe(1);
    expect(vignetteMultiplier(0, 0, grade)).toBeLessThan(0.85);
  });

  it("uses Rec709 luma for saturation decisions", () => {
    expect(luminance([1, 0, 0])).toBeCloseTo(0.2126);
    expect(luminance([0, 1, 0])).toBeCloseTo(0.7152);
    expect(luminance([0, 0, 1])).toBeCloseTo(0.0722);
  });
});
