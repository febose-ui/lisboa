import { describe, expect, it } from "vitest";
import {
  changedPixelRatio,
  compareVisual,
  edgeChangedPixelRatio,
  meanAbsoluteDifference,
  pearsonCorrelation,
  regionLight,
  rgbMeanAbsoluteDifference,
  writeDiffImage,
} from "./diff-math.mjs";

function image(
  width: number,
  height: number,
  rgb: (x: number, y: number) => readonly [number, number, number],
) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const offset = (y * width + x) * 4;
      const [r, g, b] = rgb(x, y);
      data[offset] = r;
      data[offset + 1] = g;
      data[offset + 2] = b;
      data[offset + 3] = 255;
    }
  return { width, height, data };
}

describe("visual diff maths", () => {
  const black = image(4, 4, () => [0, 0, 0] as const);
  const white = image(4, 4, () => [255, 255, 255] as const);

  it("scores identical pixels as unchanged", () => {
    const result = compareVisual(black, black);
    expect(result.lumaCorrelation).toBe(1);
    expect(result.lumaMeanAbsDifference).toBe(0);
    expect(result.rgbMeanAbsDifference).toBe(0);
    expect(result.changedPixelRatio).toBe(0);
  });

  it("measures channel and pixel change ratios", () => {
    expect(rgbMeanAbsoluteDifference(black, white)).toBe(255);
    expect(changedPixelRatio(black, white, 8)).toBe(1);
    expect(changedPixelRatio(black, white, 255)).toBe(0);
  });

  it("detects a local change without counting unchanged pixels", () => {
    const almost = image(4, 4, (x, y) => (x === 3 && y === 3 ? [24, 24, 24] : [0, 0, 0]));
    const result = compareVisual(black, almost);
    expect(result.changedPixelRatio).toBeCloseTo(1 / 16);
    expect(result.rgbMeanAbsDifference).toBeCloseTo(24 / 16);
  });

  it("computes correlations and mean absolute differences", () => {
    expect(pearsonCorrelation([1, 2, 3], [1, 2, 3])).toBeCloseTo(1);
    expect(meanAbsoluteDifference([0, 20], [10, 0])).toBe(15);
  });

  it("writes amplified diff pixels", () => {
    const target = image(4, 4, () => [0, 0, 0] as const);
    writeDiffImage(black, white, target, 0.5);
    expect(target.data[0]).toBe(128);
    expect(target.data[3]).toBe(255);
  });

  it("concentrates one-pixel crawl measurements on edge pixels", () => {
    const edge = image(8, 8, (x) => (x < 4 ? [0, 0, 0] : [255, 255, 255]));
    const shifted = image(8, 8, (x) => (x < 5 ? [0, 0, 0] : [255, 255, 255]));
    const metric = edgeChangedPixelRatio(edge, shifted, 8);
    expect(metric.edgePixels).toBeGreaterThan(0);
    expect(metric.ratio).toBeGreaterThan(0);
    expect(compareVisual(edge, shifted).edgeChangedPixelRatio).toBeCloseTo(metric.ratio);
  });
});

it("measures linear light separately from code-value clipping", () => {
  const frame = image(2, 1, (x) => (x ? [255, 255, 255] : [128, 128, 128]));
  expect(regionLight(frame, [0, 0, 1, 1]).mean).toBeCloseTo(0.21586, 5);
  expect(regionLight(frame, [0, 0, 2, 1]).clipped).toBe(0.5);
  expect(() => regionLight(frame, [1, 0, 2, 1])).toThrow(RangeError);
});
