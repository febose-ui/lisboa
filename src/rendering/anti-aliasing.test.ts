import { describe, expect, it } from "vitest";
import { antiAliasingSpec, defaultAntiAliasingMode } from "./anti-aliasing";

describe("anti-aliasing quality mapping", () => {
  it("gives every runtime preset an edge filter", () => {
    for (const quality of ["fast", "balanced", "cinematic", "ultra"] as const) {
      const spec = antiAliasingSpec(defaultAntiAliasingMode(quality));
      expect(spec.fxaa || spec.smaa).toBe(true);
    }
  });

  it("uses multisample plus morphological filtering on cinematic-class presets", () => {
    expect(defaultAntiAliasingMode("cinematic")).toBe("msaa-smaa");
    expect(defaultAntiAliasingMode("ultra")).toBe("msaa-smaa");
  });

  it("uses multisampling only for the high-quality combined modes", () => {
    expect(antiAliasingSpec("fxaa").samples).toBe(0);
    expect(antiAliasingSpec("smaa").samples).toBe(0);
    expect(antiAliasingSpec("msaa-smaa").samples).toBe(4);
    expect(antiAliasingSpec("taa").samples).toBe(4);
  });
});
