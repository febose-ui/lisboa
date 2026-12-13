import { describe, expect, it } from "vitest";
import { luminanceMipSizes } from "./luminance-probe";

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
