import { describe, expect, it } from "vitest";
import { antiAliasingSpec, defaultAntiAliasingMode } from "./anti-aliasing";

describe("anti-aliasing quality mapping", () => {
  it("gives every runtime preset an edge filter", () => {
    for (const quality of ["low", "medium", "high", "ultra"] as const) {
      const spec = antiAliasingSpec(defaultAntiAliasingMode(quality));
      expect(spec.fxaa || spec.smaa || spec.temporal).toBe(true);
    }
  });

  it("resolves High and Ultra temporally without a redundant multisample buffer", () => {
    // docs/perf/r12-shimmer.json: TAA cuts slow-pan shimmer on
    // tram-wires-chiado by about two thirds against SMAA (DECISIONS.md, R12.1).
    expect(defaultAntiAliasingMode("high")).toBe("taa");
    expect(defaultAntiAliasingMode("ultra")).toBe("taa");
    expect(antiAliasingSpec("taa").samples).toBe(0);
  });

  it("keeps the cheaper spatial filters on Low and Medium", () => {
    expect(defaultAntiAliasingMode("low")).toBe("fxaa");
    expect(defaultAntiAliasingMode("medium")).toBe("smaa");
  });

  it("uses multisampling only for the high-quality combined modes", () => {
    expect(antiAliasingSpec("fxaa").samples).toBe(0);
    expect(antiAliasingSpec("smaa").samples).toBe(0);
    expect(antiAliasingSpec("msaa-smaa").samples).toBe(4);
    expect(antiAliasingSpec("taa").samples).toBe(0);
  });

  it("runs TAA alone, without a multisample buffer or an edge filter", () => {
    expect(antiAliasingSpec("taa")).toEqual({
      mode: "taa",
      samples: 0,
      fxaa: false,
      smaa: false,
      temporal: true,
    });
  });
});
