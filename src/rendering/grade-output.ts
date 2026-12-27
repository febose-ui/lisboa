import { BLOOM_GLSL } from "./bloom";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { Vector3 } from "three";
import type { Texture } from "three";
import type { ColourGradeSettings } from "../game/colour-grade";
import { COLOUR_LOOKS, type ColourLookName } from "../game/colour-grade";
import { COLOUR_LUT_GLSL, createColourLutTexture } from "./colour-lut";

export interface GradedOutput {
  readonly pass: OutputPass;
  setGrade(settings: ColourGradeSettings): void;
  setLook(name: ColourLookName, grain?: boolean, vignette?: boolean): void;
  /** Extra desaturation/saturation applied after the static LUT. 1 is neutral. */
  setDynamicSaturationScale(scale: number): void;
  setTime(seconds: number): void;
  setBloom(texture: Texture, strength: number): void;
  /** Sample automatic exposure from a GPU texture (g channel, linear) instead of a CPU value. */
  setExposureSource(source: { value: Texture } | null): void;
}

/** Display-referred Lisbon grade as typed uniforms and a procedural 3D LUT. */
export function createGradedOutput(
  initial: ColourGradeSettings = COLOUR_LOOKS.lisboa,
): GradedOutput {
  const pass = new OutputPass();
  let lut = createColourLutTexture(initial);
  let lutSettings = initial;
  const uniforms = {
    gradeBloom: { value: null as Texture | null },
    gradeScatter: { value: 0 },
    gradeSaturation: { value: 1 },
    gradeContrast: { value: 1 },
    gradeWhiteBalance: { value: new Vector3(1, 1, 1) },
    gradeShadows: { value: new Vector3() },
    gradeMidtones: { value: new Vector3(1, 1, 1) },
    gradeHighlights: { value: new Vector3(1, 1, 1) },
    gradeVignetteStrength: { value: 0 },
    gradeVignetteShape: { value: 1.5 },
    gradeGrain: { value: 0 },
    gradeChromatic: { value: 0 },
    gradeTime: { value: 0 },
    gradeLut: { value: lut.texture },
    gradeLutSize: { value: lut.size },
    gradeUseLut: { value: 1 },
    gradeDynamicSaturation: { value: 1 },
    gradeUseAdaptation: { value: 0 },
  };
  const adaptation: { gradeAdaptation: { value: Texture | null } } = {
    gradeAdaptation: { value: null },
  };
  Object.assign(pass.uniforms, uniforms, adaptation);
  pass.material.fragmentShader = pass.material.fragmentShader
    .replace(
      "varying vec2 vUv;",
      `varying vec2 vUv;
uniform sampler2D gradeBloom;
uniform float gradeScatter;
${BLOOM_GLSL}
uniform float gradeSaturation;
uniform float gradeContrast;
uniform vec3 gradeWhiteBalance;
uniform vec3 gradeShadows;
uniform vec3 gradeMidtones;
uniform vec3 gradeHighlights;
uniform float gradeVignetteStrength;
uniform float gradeVignetteShape;
uniform float gradeGrain;
uniform float gradeChromatic;
uniform float gradeTime;
uniform sampler2D gradeLut;
uniform float gradeLutSize;
uniform float gradeUseLut;
uniform float gradeDynamicSaturation;
uniform float gradeUseAdaptation;
uniform sampler2D gradeAdaptation;
float lisboaGrainHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}
float lisboaSmooth(float a, float b, float x) {
  float t = clamp((x - a) / (b - a), 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}
${COLOUR_LUT_GLSL}`,
    )
    .replace(
      "gl_FragColor = texture2D( tDiffuse, vUv );",
      `gl_FragColor = texture2D( tDiffuse, vUv );
if (gradeChromatic > 0.0) {
  vec2 chromaShift = (vUv - 0.5) * gradeChromatic * 0.006;
  gl_FragColor.r = texture2D(tDiffuse, vUv + chromaShift).r;
  gl_FragColor.b = texture2D(tDiffuse, vUv - chromaShift).b;
}
#if defined( LINEAR_TONE_MAPPING ) || defined( REINHARD_TONE_MAPPING ) || defined( CINEON_TONE_MAPPING ) || defined( ACES_FILMIC_TONE_MAPPING ) || defined( AGX_TONE_MAPPING ) || defined( NEUTRAL_TONE_MAPPING ) || defined( CUSTOM_TONE_MAPPING )
if (gradeUseAdaptation > 0.5) {
  float gain = texture2D(gradeAdaptation, vec2(0.5)).g;
  if (gradeScatter > 0.0) {
    vec3 local = scatterLight(gl_FragColor.rgb,gain * toneMappingExposure);
    gl_FragColor.rgb += gradeScatter * (texture2D(gradeBloom,vUv).rgb - local);
  }
  gl_FragColor.rgb *= gain;
}
#endif`,
    )
    .replace(
      /}\s*$/,
      `
{
  vec3 colour;
  float luma;
  if (gradeUseLut > 0.5) {
    colour = lisboaSampleColourLut(gradeLut, gl_FragColor.rgb, gradeLutSize);
    luma = dot(colour, vec3(0.2126, 0.7152, 0.0722));
    colour = mix(vec3(luma), colour, gradeDynamicSaturation);
  } else {
    colour = gl_FragColor.rgb * gradeWhiteBalance;
    luma = dot(colour, vec3(0.2126, 0.7152, 0.0722));
    float shadowWeight = 1.0 - lisboaSmooth(0.08, 0.42, luma);
    float highlightWeight = lisboaSmooth(0.38, 0.82, luma);
    float midWeight = max(0.0, 1.0 - shadowWeight - highlightWeight);
    colour += gradeShadows * shadowWeight;
    colour *= mix(vec3(1.0), gradeMidtones, midWeight);
    colour *= mix(vec3(1.0), gradeHighlights, highlightWeight);
    colour = mix(vec3(luma), colour, gradeSaturation * gradeDynamicSaturation);
    colour = (colour - 0.5) * gradeContrast + 0.5;
  }
  vec2 centred = vUv - 0.5;
  float vignetteRadius = pow(length(centred) * 1.41421356237, gradeVignetteShape);
  colour *= max(0.0, 1.0 - gradeVignetteStrength * vignetteRadius);
  if (gradeGrain > 0.0) {
    float grain = lisboaGrainHash(gl_FragCoord.xy + fract(gradeTime) * 173.0) - 0.5;
    colour += grain * gradeGrain * (0.35 + 0.65 * (1.0 - luma));
  }
  gl_FragColor = vec4(clamp(colour, 0.0, 1.0), 1.0);
}
}`,
    );
  pass.material.needsUpdate = true;

  function replaceLut(settings: ColourGradeSettings) {
    if (lutSettings === settings) return;
    const next = createColourLutTexture(settings);
    uniforms.gradeLut.value = next.texture;
    uniforms.gradeLutSize.value = next.size;
    lut.texture.dispose();
    lut = next;
    lutSettings = settings;
  }

  function setGrade(settings: ColourGradeSettings, grain = false, vignette = true) {
    uniforms.gradeSaturation.value = settings.saturation;
    uniforms.gradeContrast.value = settings.contrast;
    uniforms.gradeWhiteBalance.value.fromArray(settings.whiteBalance);
    uniforms.gradeShadows.value.fromArray(settings.liftGammaGain.shadows);
    uniforms.gradeMidtones.value.fromArray(settings.liftGammaGain.midtones);
    uniforms.gradeHighlights.value.fromArray(settings.liftGammaGain.highlights);
    uniforms.gradeVignetteStrength.value = vignette ? settings.vignette.strength : 0;
    uniforms.gradeVignetteShape.value = settings.vignette.shape;
    uniforms.gradeGrain.value = grain ? settings.grain : 0;
    uniforms.gradeChromatic.value = settings.chromaticAberration;
    replaceLut(settings);
  }
  setGrade(initial);
  return {
    pass,
    setGrade,
    setLook(name, grain, vignette) {
      setGrade(COLOUR_LOOKS[name], grain, vignette);
    },
    setDynamicSaturationScale(scale) {
      uniforms.gradeDynamicSaturation.value = Number.isFinite(scale)
        ? Math.max(0, Math.min(1.4, scale))
        : 1;
    },
    setBloom(texture, strength) {
      uniforms.gradeBloom.value = strength > 0 ? texture : null;
      uniforms.gradeScatter.value = Math.max(0, Math.min(1, strength));
    },
    setTime(seconds) {
      uniforms.gradeTime.value = seconds;
    },
    setExposureSource(source) {
      // Share the uniform object so a ping-pong swap is seen without a copy.
      (pass.uniforms as Record<string, unknown>).gradeAdaptation =
        source ?? adaptation.gradeAdaptation;
      uniforms.gradeUseAdaptation.value = source ? 1 : 0;
    },
  };
}
