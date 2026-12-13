import { describe, expect, it } from "vitest";
import { frameSteps } from "./flicker-math.mjs";

describe("frame luminance steps", () => {
  it("reports the largest relative change between consecutive frames", () => {
    const steps = frameSteps([0.2, 0.21, 0.2, 0.3, 0.3]);
    expect(steps.maxStep).toBeCloseTo(0.5, 5);
    expect(steps.worstFrame).toBe(3);
  });

  it("ignores frames that follow a black frame and handles short series", () => {
    expect(frameSteps([0, 0.2, 0.2]).maxStep).toBe(0);
    expect(frameSteps([0.2]).worstFrame).toBe(-1);
  });
});
