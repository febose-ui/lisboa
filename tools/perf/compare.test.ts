import { describe, expect, it } from "vitest";
import {
  compare,
  diffImage,
  maskCoverage,
  maskIou,
  meanAbsoluteDifference,
  pearson,
  sobelEdges,
} from "./compare.mjs";
import type { RgbaImage } from "./compare.mjs";

function image(
  width: number,
  height: number,
  pixel: (x: number, y: number) => readonly [number, number, number],
): RgbaImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const offset = (y * width + x) * 4;
      const [r, g, b] = pixel(x, y);
      data[offset] = r;
      data[offset + 1] = g;
      data[offset + 2] = b;
      data[offset + 3] = 255;
    }
  }
  return { width, height, data };
}

const step =
  (edge: number) =>
  (x: number): readonly [number, number, number] =>
    x < edge ? [255, 255, 255] : [0, 0, 0];
const white = () => [255, 255, 255] as const;
const black = () => [0, 0, 0] as const;

describe("image comparison", () => {
  it("returns perfect agreement for identical images", () => {
    const first = image(8, 8, step(4));
    const second = image(8, 8, step(4));
    const result = compare(first, second);
    expect(result.edgeIou).toBe(1);
    expect(result.lumaCorrelation).toBeCloseTo(1);
    expect(result.lumaMeanAbsDifference).toBe(0);
  });

  it("detects a shifted edge", () => {
    const result = compare(image(8, 8, step(4)), image(8, 8, step(5)));
    expect(result.edgeIou).toBeLessThan(0.4);
    expect(result.lumaCorrelation).toBeLessThan(1);
    expect(result.lumaMeanAbsDifference).toBeGreaterThan(0);
  });

  it("treats empty edge masks as identical and reports coverage", () => {
    expect(maskIou(new Uint8Array(4), new Uint8Array(4))).toBe(1);
    expect(maskCoverage(new Uint8Array([0, 255, 0, 255]))).toBe(0.5);
    expect(sobelEdges(image(4, 4, white)).some((value) => value > 0)).toBe(false);
  });

  it("computes correlation and mean absolute difference directly", () => {
    expect(pearson([1, 2, 3], [1, 2, 3])).toBeCloseTo(1);
    expect(pearson([1, 1, 1], [1, 2, 3])).toBe(0);
    expect(meanAbsoluteDifference([0, 10], [10, 0])).toBe(10);
  });

  it("produces a grayscale difference image", () => {
    const diff = diffImage(image(4, 4, black), image(4, 4, white));
    expect(diff.data[0]).toBe(255);
    expect(diff.data[3]).toBe(255);
    expect(diff.width).toBe(4);
  });

  it("rejects mismatched image sizes", () => {
    expect(() => compare(image(4, 4, white), image(4, 5, white))).toThrow(/match in size/);
  });
});
