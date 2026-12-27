import { describe, expect, it } from "vitest";
import { createTileableFbmSampler, hash2, mulberry32, tileableFbm } from "./noise";

describe("procedural material noise", () => {
  it("is deterministic for the same seed", () => {
    expect(tileableFbm(0.23, 0.71, 44)).toBeCloseTo(tileableFbm(0.23, 0.71, 44), 8);
    expect(tileableFbm(0.23, 0.71, 45)).not.toBeCloseTo(tileableFbm(0.23, 0.71, 44), 8);
  });

  it("tiles at integer coordinates", () => {
    expect(tileableFbm(0.23, 0.71, 44)).toBeCloseTo(tileableFbm(1.23, 3.71, 44), 5);
  });

  it("precomputed samplers match the reference function", () => {
    const sample = createTileableFbmSampler(44, { octaves: 4, baseSize: 8 });
    expect(sample(0.23, 0.71)).toBeCloseTo(tileableFbm(0.23, 0.71, 44), 8);
    expect(sample(1.23, 3.71)).toBeCloseTo(sample(0.23, 0.71), 5);
  });

  it("has stable distributed hashes", () => {
    expect(hash2(12, 4, 9)).toBe(hash2(12, 4, 9));
    expect(hash2(12, 4, 9)).not.toBe(hash2(13, 4, 9));
    const first = mulberry32(3);
    const second = mulberry32(3);
    expect(first()).toBe(second());
    expect(first()).toBe(second());
  });
});
