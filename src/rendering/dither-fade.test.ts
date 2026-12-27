import { MeshStandardMaterial } from "three";
import { describe, expect, it } from "vitest";
import { applyDitherFade, ignNoise, keepsDitherPixel } from "./dither-fade";

describe("dither fade", () => {
  it("keeps about the requested share of pixels in any 16 × 16 block", () => {
    for (const fade of [0.1, 0.5, 0.9]) {
      let kept = 0;
      for (let y = 0; y < 16; y++)
        for (let x = 0; x < 16; x++) if (keepsDitherPixel(ignNoise(x + 0.5, y + 0.5), fade)) kept++;
      expect(kept / 256).toBeGreaterThan(fade - 0.08);
      expect(kept / 256).toBeLessThan(fade + 0.08);
    }
  });

  it("patches a material once and chains its own shader edits", () => {
    const material = new MeshStandardMaterial();
    let ran = 0;
    material.onBeforeCompile = () => {
      ran++;
    };
    const fade = { value: 0.5 };
    applyDitherFade(material, fade);
    applyDitherFade(material, fade);
    const shader = {
      uniforms: {} as Record<string, unknown>,
      vertexShader: "",
      fragmentShader: "#include <common>\nvoid main() {\n#include <clipping_planes_fragment>\n}",
    };
    material.onBeforeCompile(shader as never, undefined as never);
    expect(ran).toBe(1);
    expect(shader.uniforms.ditherFade).toBe(fade);
    expect(shader.fragmentShader.match(/discard/g)).toHaveLength(1);
    expect(material.customProgramCacheKey()).toContain("dither-fade");
  });

  it("uses the same threshold with complementary masks for a detail handoff", () => {
    const fade = { value: 0.4 };
    const masks = [true, false].map((outgoing) => {
      const material = new MeshStandardMaterial();
      applyDitherFade(material, fade, outgoing);
      const shader = { uniforms: {}, fragmentShader: "#include <clipping_planes_fragment>" };
      material.onBeforeCompile(shader as never, undefined as never);
      expect(shader.uniforms).toEqual({ ditherFade: fade });
      return { key: material.customProgramCacheKey(), code: shader.fragmentShader };
    });
    expect(masks[0]!.key).not.toEqual(masks[1]!.key);
    expect(masks[0]!.code).toContain("< ditherFade");
    expect(masks[1]!.code).toContain(">= ditherFade");
  });
});
