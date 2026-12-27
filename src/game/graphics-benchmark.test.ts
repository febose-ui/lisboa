import { it, expect } from "vitest";
import { chooseMeasuredPreset, percentile95, type GraphicsSample } from "./graphics-benchmark";
function sample(id: GraphicsSample["id"], gpuMs: number | null, frameMs = 16.7): GraphicsSample {
  return { id, gpuMs, frameMs: Array(40).fill(frameMs), submitMs: Array(40).fill(3) };
}
it("picks the highest measured tier with headroom, regardless of order", () => {
  expect(chooseMeasuredPreset([sample("high", 11), sample("ultra", 13.5)])).toBe("high");
  expect(chooseMeasuredPreset([sample("ultra", 12), sample("high", 10)])).toBe("ultra");
  expect(chooseMeasuredPreset([sample("high", null), sample("ultra", null, 33)])).toBe("high");
});
it("fails down on slow hardware, invalid samples and undersampled tiers", () => {
  expect(
    chooseMeasuredPreset([sample("medium", 28), sample("high", 32), sample("ultra", 50)]),
  ).toBe("low");
  expect(chooseMeasuredPreset([{ ...sample("ultra", 4), frameMs: [1] }])).toBe("low");
  expect(percentile95([1, NaN])).toBe(Infinity);
  expect(percentile95([...Array(19).fill(16), 33])).toBe(16);
});
