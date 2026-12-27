import { describe, expect, it } from "vitest";
import { sharpeningForRenderScale } from "./sharpen";

describe("sharpeningForRenderScale", () => {
  it("uses a light cleanup sharpen at native resolution", () => {
    expect(sharpeningForRenderScale(1)).toBeCloseTo(0.06);
  });

  it("increases sharpening as dynamic resolution lowers", () => {
    const native = sharpeningForRenderScale(1);
    const ninety = sharpeningForRenderScale(0.9);
    const sixty = sharpeningForRenderScale(0.6);
    expect(ninety).toBeGreaterThan(native);
    expect(sixty).toBeGreaterThan(ninety);
    expect(sixty).toBeLessThanOrEqual(0.42);
  });

  it("can be disabled and rejects invalid input", () => {
    expect(sharpeningForRenderScale(0.7, false)).toBe(0);
    expect(sharpeningForRenderScale(Number.NaN)).toBe(0);
  });
});
