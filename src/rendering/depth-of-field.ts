import { ShaderMaterial, Vector2 } from "three";
import type { Texture, WebGLRenderer, WebGLRenderTarget } from "three";
import { FullScreenQuad, Pass } from "three/examples/jsm/postprocessing/Pass.js";

/**
 * Circle-of-confusion gather depth of field (R12.4), after Gustafsson's
 * single-pass spiral: every tap spreads its own blur disc over the centre, so
 * the near field bleeds over sharp subjects and a sharp foreground is not
 * smeared by the background behind it. Round aperture.
 */
export const DEPTH_OF_FIELD = {
  /**
   * Converts the photo aperture value to a thin-lens circle-of-confusion
   * scale: CoC (in screen widths) = aperture × scale × (z − focus) / z. With
   * the photo maximum 0.00018 that gives a far-field disc of about 1 % of the
   * width, the same reach the earlier BokehShader setting had.
   */
  apertureScale: 60,
  /** Taps per pixel at the full blur radius. */
  taps: 64,
  /** Gameplay "distant blur": far field only, focused well past the street. */
  gameplay: { focus: 140, aperture: 0.00004, maxblur: 0.0022 },
} as const;

export interface DepthOfFieldSettings {
  readonly focus: number;
  readonly aperture: number;
  /** Largest blur radius as a fraction of the buffer width. */
  readonly maxblur: number;
  /** Blur only beyond the focus distance. */
  readonly farOnly?: boolean;
}

/** Signed circle-of-confusion radius in screen widths; negative is near field. */
export function circleOfConfusion(depth: number, settings: DepthOfFieldSettings) {
  if (!(depth > 0) || !(settings.aperture > 0)) return 0;
  let coc = (settings.aperture * DEPTH_OF_FIELD.apertureScale * (depth - settings.focus)) / depth;
  if (settings.farOnly) coc = Math.max(0, coc);
  return Math.max(-settings.maxblur, Math.min(settings.maxblur, coc));
}

/** Spiral step constant so a full-radius gather takes about `taps` samples. */
export function spiralStep(maxRadiusPixels: number, taps: number = DEPTH_OF_FIELD.taps) {
  return Math.max(0.5, (maxRadiusPixels * maxRadiusPixels) / (2 * Math.max(1, taps)));
}

const fragmentShader = /* glsl */ `
#define GOLDEN_ANGLE 2.39996323
uniform sampler2D tColor;
uniform sampler2D tDepth;
uniform vec2 uResolution;
uniform float uFocus;
uniform float uAperture;
uniform float uMaxBlur;
uniform float uFarOnly;
uniform float uStep;
uniform float uNear;
uniform float uFar;
varying vec2 vUv;
float linearDepth(vec2 uv) {
  float depth = texture2D(tDepth, uv).x;
  return uNear * uFar / (uFar - depth * (uFar - uNear));
}
float cocPixels(float z) {
  float coc = uAperture * ${DEPTH_OF_FIELD.apertureScale.toFixed(1)} * (z - uFocus) / max(z, 1e-3);
  if (uFarOnly > 0.5) coc = max(coc, 0.0);
  return abs(clamp(coc, -uMaxBlur, uMaxBlur)) * uResolution.x;
}
void main() {
  vec4 centre = texture2D(tColor, vUv);
  float centreDepth = linearDepth(vUv);
  float centreSize = cocPixels(centreDepth);
  float maxRadius = uMaxBlur * uResolution.x;
  vec3 colour = centre.rgb;
  float total = 1.0;
  float radius = sqrt(uStep);
  float angle = 0.0;
  for (int i = 0; i < ${DEPTH_OF_FIELD.taps * 2}; i++) {
    if (radius >= maxRadius) break;
    angle += GOLDEN_ANGLE;
    vec2 uv = vUv + vec2(cos(angle), sin(angle)) * radius / uResolution;
    vec3 sampleColour = texture2D(tColor, uv).rgb;
    float sampleDepth = linearDepth(uv);
    float sampleSize = cocPixels(sampleDepth);
    // A background tap may not spread over a sharper subject in front of it.
    if (sampleDepth > centreDepth) sampleSize = clamp(sampleSize, 0.0, centreSize * 2.0);
    float reach = smoothstep(radius - 0.5, radius + 0.5, sampleSize);
    colour += mix(colour / total, sampleColour, reach);
    total += 1.0;
    radius += uStep / radius;
  }
  gl_FragColor = vec4(colour / total, centre.a);
}`;

export class DepthOfFieldPass extends Pass {
  private readonly material: ShaderMaterial;
  private readonly quad: FullScreenQuad;
  private width = 1;
  private settings: DepthOfFieldSettings = { focus: 18, aperture: 0, maxblur: 0.012 };

  constructor(
    depth: Texture,
    private readonly camera: { near: number; far: number },
  ) {
    super();
    this.enabled = false;
    this.material = new ShaderMaterial({
      name: "LisboaDepthOfField",
      uniforms: {
        tColor: { value: null },
        tDepth: { value: depth },
        uResolution: { value: new Vector2(1, 1) },
        uFocus: { value: 18 },
        uAperture: { value: 0 },
        uMaxBlur: { value: 0.012 },
        uFarOnly: { value: 0 },
        uStep: { value: 1 },
        uNear: { value: camera.near },
        uFar: { value: camera.far },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }`,
      fragmentShader,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.material);
  }

  configure(settings: DepthOfFieldSettings) {
    this.settings = settings;
    const uniforms = this.material.uniforms;
    uniforms.uFocus!.value = settings.focus;
    uniforms.uAperture!.value = settings.aperture;
    uniforms.uMaxBlur!.value = settings.maxblur;
    uniforms.uFarOnly!.value = settings.farOnly ? 1 : 0;
    this.updateStep();
  }

  override setSize(width: number, height: number) {
    this.width = Math.max(1, width);
    this.material.uniforms.uResolution!.value.set(this.width, Math.max(1, height));
    this.updateStep();
  }

  private updateStep() {
    this.material.uniforms.uStep!.value = spiralStep(this.settings.maxblur * this.width);
  }

  override render(
    renderer: WebGLRenderer,
    writeBuffer: WebGLRenderTarget,
    readBuffer: WebGLRenderTarget,
  ) {
    const uniforms = this.material.uniforms;
    uniforms.tColor!.value = readBuffer.texture;
    uniforms.uNear!.value = this.camera.near;
    uniforms.uFar!.value = this.camera.far;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }

  override dispose() {
    this.material.dispose();
    this.quad.dispose();
  }
}
