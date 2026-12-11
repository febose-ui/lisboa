import { describe, expect, it } from "vitest";
import { createRenderScale } from "./render-scale";

const target = 1000 / 60;
const samples = (scale: ReturnType<typeof createRenderScale>, count: number, ms: number) =>
  Array.from({ length: count }, () => scale.sample(ms, target)).filter(
    (value) => value !== undefined,
  );

describe("adaptive framebuffer scale", () => {
  it("holds native scale through occasional long frames", () => {
    const scale = createRenderScale();
    for (let run = 0; run < 6; run++) {
      expect(scale.sample(90, target)).toBeUndefined();
      expect(samples(scale, 24, 16.7)).toEqual([]);
    }
  });

  it("lowers in steps under sustained load, then waits for stable frames to restore detail", () => {
    const scale = createRenderScale();
    expect(samples(scale, 240, 32)).toEqual([0.9, 0.8, 0.7]);
    expect(samples(scale, 160, 16.7)).toEqual([]);
    expect(samples(scale, 1100, 16.7)).toEqual([0.8, 0.9, 1]);
  });
});
