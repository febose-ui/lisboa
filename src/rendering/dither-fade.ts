import type { Material } from "three";

/**
 * Screen-door fade for any built-in material (R13.2). `value` is the fraction
 * of pixels kept: 1 draws the mesh normally, 0 discards it. Interleaved
 * gradient noise keeps the pattern even, and TAA resolves it into a smooth
 * translucency without sorting or blending. Depth and shadow passes use their
 * own materials, so a faded player still casts a shadow.
 */
export interface DitherFade {
  readonly value: number;
}

export const IGN = "fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))";

/** CPU mirror of the shader's keep test. */
export function keepsDitherPixel(noise: number, fade: number) {
  return noise < fade;
}

/** Interleaved gradient noise at a pixel, as the shader computes it. */
export function ignNoise(x: number, y: number) {
  const inner = x * 0.06711056 + y * 0.00583715;
  const f = inner - Math.floor(inner);
  const outer = 52.9829189 * f;
  return outer - Math.floor(outer);
}

const PATCHED = Symbol("ditherFade");

/**
 * Adds the fade to `material`, chaining any existing `onBeforeCompile`. The
 * uniform object is shared, so one write fades every patched material.
 */
export function applyDitherFade(material: Material, fade: DitherFade, outgoing = false) {
  const tagged = material as Material & { [PATCHED]?: boolean };
  if (tagged[PATCHED]) return;
  tagged[PATCHED] = true;
  const previous = material.onBeforeCompile.bind(material);
  const previousKey = material.customProgramCacheKey.bind(material);
  const discard = outgoing ? `${IGN} < ditherFade` : `ditherFade < 0.999 && ${IGN} >= ditherFade`;
  material.onBeforeCompile = (shader, renderer) => {
    previous(shader, renderer);
    shader.uniforms.ditherFade = fade;
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float ditherFade;")
      .replace(
        "#include <clipping_planes_fragment>",
        `#include <clipping_planes_fragment>\n  if (${discard}) discard;`,
      );
  };
  material.customProgramCacheKey = () => `${previousKey()}|dither-fade-${outgoing ? "out" : "in"}`;
  material.needsUpdate = true;
}
