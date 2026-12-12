import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { Vector3 } from "three";
import type { ColourGradeSettings } from "../game/colour-grade";
import { COLOUR_LOOKS, type ColourLookName } from "../game/colour-grade";

export interface GradedOutput {
  readonly pass: OutputPass;
  setGrade(settings: ColourGradeSettings): void;
  setLook(name: ColourLookName): void;
  setTime(seconds: number): void;
}

/** Display-referred Lisbon grade as typed uniforms rather than baked constants. */
export function createGradedOutput(
  initial: ColourGradeSettings = COLOUR_LOOKS.lisboa,
): GradedOutput {
  const pass = new OutputPass();
  const uniforms = {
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
  };
  Object.assign(pass.uniforms, uniforms);
  pass.material.fragmentShader = pass.material.fragmentShader
    .replace(
      "varying vec2 vUv;",
      `varying vec2 vUv;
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
float lisboaGrainHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}
float lisboaSmooth(float a, float b, float x) {
  float t = clamp((x - a) / (b - a), 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}`,
    )
    .replace(
      "gl_FragColor = texture2D( tDiffuse, vUv );",
      `gl_FragColor = texture2D( tDiffuse, vUv );
if (gradeChromatic > 0.0) {
  vec2 chromaShift = (vUv - 0.5) * gradeChromatic * 0.006;
  gl_FragColor.r = texture2D(tDiffuse, vUv + chromaShift).r;
  gl_FragColor.b = texture2D(tDiffuse, vUv - chromaShift).b;
}`,
    )
    .replace(
      /}\s*$/,
      `
{
  vec3 colour = gl_FragColor.rgb * gradeWhiteBalance;
  float luma = dot(colour, vec3(0.2126, 0.7152, 0.0722));
  float shadowWeight = 1.0 - lisboaSmooth(0.08, 0.42, luma);
  float highlightWeight = lisboaSmooth(0.38, 0.82, luma);
  float midWeight = max(0.0, 1.0 - shadowWeight - highlightWeight);
  colour += gradeShadows * shadowWeight;
  colour *= mix(vec3(1.0), gradeMidtones, midWeight);
  colour *= mix(vec3(1.0), gradeHighlights, highlightWeight);
  colour = mix(vec3(luma), colour, gradeSaturation);
  colour = (colour - 0.5) * gradeContrast + 0.5;
  vec2 centred = vUv - 0.5;
  float vignetteRadius = pow(length(centred) * 1.41421356237, gradeVignetteShape);
  colour *= max(0.0, 1.0 - gradeVignetteStrength * vignetteRadius);
  if (gradeGrain > 0.0) {
    float grain = lisboaGrainHash(gl_FragCoord.xy + fract(gradeTime) * 173.0) - 0.5;
    colour += grain * gradeGrain * (0.35 + 0.65 * (1.0 - luma));
  }
  gl_FragColor.rgb = clamp(colour, 0.0, 1.0);
}
}`,
    );
  pass.material.needsUpdate = true;

  function setGrade(settings: ColourGradeSettings) {
    uniforms.gradeSaturation.value = settings.saturation;
    uniforms.gradeContrast.value = settings.contrast;
    uniforms.gradeWhiteBalance.value.fromArray(settings.whiteBalance);
    uniforms.gradeShadows.value.fromArray(settings.liftGammaGain.shadows);
    uniforms.gradeMidtones.value.fromArray(settings.liftGammaGain.midtones);
    uniforms.gradeHighlights.value.fromArray(settings.liftGammaGain.highlights);
    uniforms.gradeVignetteStrength.value = settings.vignette.strength;
    uniforms.gradeVignetteShape.value = settings.vignette.shape;
    uniforms.gradeGrain.value = settings.grain;
    uniforms.gradeChromatic.value = settings.chromaticAberration;
  }
  setGrade(initial);
  return {
    pass,
    setGrade,
    setLook(name) {
      setGrade(COLOUR_LOOKS[name]);
    },
    setTime(seconds) {
      uniforms.gradeTime.value = seconds;
    },
  };
}
