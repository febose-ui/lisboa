import { HalfFloatType, ShaderMaterial, Vector2, WebGLRenderTarget } from "three";
import type { Texture, WebGLRenderer } from "three";
import { FullScreenQuad, Pass } from "three/examples/jsm/postprocessing/Pass.js";

const levels = 5;

export function bloomSizes(width: number, height: number) {
  return Array.from({ length: levels }, () => {
    width = Math.max(1, Math.ceil(width / 2));
    height = Math.max(1, Math.ceil(height / 2));
    return [width, height] as const;
  });
}

// Share the extraction function with the final composite. Subtract the
// redistributed light locally so a uniform bright surface keeps its energy.
export const BLOOM_GLSL = /* glsl */ `
vec3 scatterLight(vec3 colour, float exposure) {
  float peak = max(colour.r, max(colour.g, colour.b)) * exposure;
  float knee = clamp(peak - 0.25, 0.0, 0.5);
  float excess = max(peak - 0.5, knee * knee);
  return colour * (excess / max(peak, 0.00001));
}
`;

const vertexShader = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy,0.,1.);
}`;

const fragmentShader = /* glsl */ `
varying vec2 vUv;
uniform sampler2D source;
uniform sampler2D fine;
uniform sampler2D adaptation;
uniform float compensation;
uniform vec2 offset;
${BLOOM_GLSL}
vec4 sampleLight(vec2 uv, float exposure) {
  vec3 colour = texture2D(source,uv).rgb;
  #ifdef EXTRACT
    float weight = 1.0 / (1.0 + dot(colour,vec3(0.2126,0.7152,0.0722)) * exposure);
    return vec4(scatterLight(colour,exposure),1.) * weight;
  #else
    return vec4(colour,1.);
  #endif
}
void main() {
  float exposure = 1.;
  #ifdef EXTRACT
    exposure = texture2D(adaptation,vec2(0.5)).g * compensation;
  #endif
  vec4 light = sampleLight(vUv+offset,exposure) + sampleLight(vUv-offset,exposure)
    + sampleLight(vUv+vec2(offset.x,-offset.y),exposure)
    + sampleLight(vUv+vec2(-offset.x,offset.y),exposure);
  vec3 blurred = light.rgb / max(light.a,0.00001);
  #ifdef RECONSTRUCT
    blurred = mix(texture2D(fine,vUv).rgb,blurred,0.72);
  #endif
  gl_FragColor = vec4(blurred,1.);
}`;

function makeTarget(name: string) {
  const target = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false });
  target.texture.name = name;
  return target;
}

function filter(defines: Record<string, number>) {
  return new ShaderMaterial({
    defines,
    vertexShader,
    fragmentShader,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      source: { value: null },
      fine: { value: null },
      adaptation: { value: null },
      offset: { value: new Vector2() },
      compensation: { value: 1 },
    },
  });
}

/** Normalised HDR pyramid. The grade pass performs the full-size composite. */
export class BloomPyramid extends Pass {
  private readonly down = Array.from({ length: levels }, (_, i) => makeTarget("bloom-down-" + i));
  private readonly up = Array.from({ length: levels - 1 }, (_, i) => makeTarget("bloom-up-" + i));
  private readonly first = filter({ EXTRACT: 1 });
  private readonly reduce = filter({});
  private readonly expand = filter({ RECONSTRUCT: 1 });
  private readonly quad = new FullScreenQuad(this.first);

  constructor(exposure: { value: Texture }) {
    super();
    this.needsSwap = false;
    this.first.uniforms.adaptation = exposure;
  }
  get texture() {
    return this.up[0]!.texture;
  }
  override setSize(width: number, height: number) {
    bloomSizes(width, height).forEach(([w, h], i) => {
      this.down[i]!.setSize(w, h);
      this.up[i]?.setSize(w, h);
    });
  }
  private draw(
    renderer: WebGLRenderer,
    material: ShaderMaterial,
    input: WebGLRenderTarget,
    output: WebGLRenderTarget,
  ) {
    material.uniforms.source!.value = input.texture;
    material.uniforms.offset!.value.set(0.5 / input.width, 0.5 / input.height);
    this.quad.material = material;
    renderer.setRenderTarget(output);
    this.quad.render(renderer);
  }
  override render(renderer: WebGLRenderer, _write: WebGLRenderTarget, read: WebGLRenderTarget) {
    const previous = renderer.getRenderTarget();
    this.first.uniforms.compensation!.value = renderer.toneMappingExposure;
    let input = read;
    for (let i = 0; i < levels; i++) {
      const target = this.down[i]!;
      this.draw(renderer, i === 0 ? this.first : this.reduce, input, target);
      input = target;
    }
    for (let i = levels - 2; i >= 0; i--) {
      this.expand.uniforms.fine!.value = this.down[i]!.texture;
      const target = this.up[i]!;
      this.draw(renderer, this.expand, input, target);
      input = target;
    }
    renderer.setRenderTarget(previous);
  }
  override dispose() {
    for (const target of [...this.down, ...this.up]) target.dispose();
    this.first.dispose();
    this.reduce.dispose();
    this.expand.dispose();
    this.quad.dispose();
  }
}
