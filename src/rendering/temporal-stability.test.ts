import { describe, expect, it } from "vitest";
import { rgbaToLuma, TemporalStability } from "./temporal-stability";

const W = 32,
  H = 16;

/** A vertical edge at `edge` (fractional, box-filtered like an antialiased line). */
function edgeImage(edge: number) {
  const image = new Float32Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const coverage = Math.max(0, Math.min(1, x + 1 - edge));
      image[y * W + x] = 30 + 200 * coverage;
    }
  return image;
}

describe("temporal shimmer metric", () => {
  it("reads a still image as perfectly stable", () => {
    const metric = new TemporalStability(W, H);
    for (let i = 0; i < 10; i++) metric.push(edgeImage(15.5));
    const result = metric.result();
    expect(result.edgePixels).toBeGreaterThan(0);
    expect(result.edgeShimmer).toBe(0);
  });

  it("keeps a smoothly panning antialiased edge low", () => {
    const metric = new TemporalStability(W, H);
    for (let i = 0; i < 30; i++) metric.push(edgeImage(10 + i * 0.2));
    expect(metric.result().edgeShimmer).toBeLessThan(25);
  });

  it("scores an aliased, popping edge far higher than the antialiased pan", () => {
    const smooth = new TemporalStability(W, H);
    const aliased = new TemporalStability(W, H);
    for (let i = 0; i < 30; i++) {
      smooth.push(edgeImage(10 + i * 0.2));
      // Point sampling: the edge snaps a whole pixel at a time.
      aliased.push(edgeImage(Math.round(10 + i * 0.2)));
    }
    expect(aliased.result().edgeShimmer).toBeGreaterThan(smooth.result().edgeShimmer * 2);
  });

  it("detects flicker that alternates frame to frame", () => {
    const metric = new TemporalStability(W, H);
    for (let i = 0; i < 12; i++) metric.push(edgeImage(i % 2 ? 15 : 16));
    expect(metric.result().edgeShimmer).toBeGreaterThan(50);
  });

  it("refuses mismatched or too-short input", () => {
    const metric = new TemporalStability(W, H);
    expect(() => metric.push(new Float32Array(3))).toThrow();
    metric.push(edgeImage(4));
    expect(() => metric.result()).toThrow();
  });
});

describe("luma conversion", () => {
  it("uses Rec. 709 weights and box downsampling", () => {
    const rgba = new Uint8Array([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 0, 0, 0, 255]);
    const full = rgbaToLuma(rgba, 2, 2);
    expect(full.luma[0]).toBeCloseTo(0.2126 * 255);
    expect(full.luma[1]).toBeCloseTo(0.7152 * 255);
    const half = rgbaToLuma(rgba, 2, 2, 2);
    expect(half.width).toBe(1);
    expect(half.luma[0]).toBeCloseTo(255 / 4);
  });
});
