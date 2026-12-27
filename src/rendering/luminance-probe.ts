import {
  HalfFloatType,
  LinearFilter,
  NearestFilter,
  RedFormat,
  RGBAFormat,
  ShaderMaterial,
  WebGLRenderTarget,
} from "three";
import type { WebGLRenderer, Texture } from "three";
import { FullScreenQuad, Pass } from "three/examples/jsm/postprocessing/Pass.js";
import { SCENE_METER } from "../game/eye-adaptation";

export const MIN_LOG_LUMINANCE = -8;
export const MAX_LOG_LUMINANCE = 4;

/** Halving chain dimensions down to one pixel for GPU average-luminance reduction. */
export function luminanceMipSizes(width: number, height: number) {
  let w = Math.max(1, Math.floor(width));
  let h = Math.max(1, Math.floor(height));
  const chain: [number, number][] = [];
  while ((w > 1 || h > 1) && chain.length < 15) {
    w = Math.max(1, Math.floor(w / 2));
    h = Math.max(1, Math.floor(h / 2));
    chain.push([w, h]);
  }
  if (!chain.length || chain[chain.length - 1]![0] !== 1 || chain[chain.length - 1]![1] !== 1)
    chain.push([1, 1]);
  return chain;
}

/** Fuse pairs of exact halvings after logarithmic conversion. Each of four
 * bilinear taps covers a disjoint 2x2 block. Retain the original nearest
 * kernel at odd dimensions, where those blocks would no longer line up. */
export function reductionTargets(width: number, height: number) {
  const levels = luminanceMipSizes(width, height);
  const targets = [];
  for (let i = 0; i < levels.length; i++) {
    const [w, h] = levels[i]!;
    const paired = w % 4 === 0 && h % 4 === 0 && i + 2 < levels.length;
    targets.push({ width: w, height: h, paired });
    if (paired) i++;
  }
  return targets;
}

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const glslFloat = (value: number) => (Number.isInteger(value) ? value.toFixed(1) : String(value));

/** Adaptation step in GLSL, generated from the same constants as
 * `adaptSceneEv` so the CPU model stays the reference for the shader. */
export const ADAPT_FRAGMENT = /* glsl */ `
uniform sampler2D tLog;
uniform sampler2D tPrevious;
uniform float seconds;
uniform float hasPrevious;
uniform float hasLog;
varying vec2 vUv;
void main() {
  float keyLog = ${glslFloat(SCENE_METER.keyLog)};
  float ev = hasPrevious > 0.5 ? texture2D(tPrevious, vec2(0.5)).r : 0.0;
  float logLuminance = hasLog > 0.5 ? texture2D(tLog, vec2(0.5)).r : keyLog;
  // NaN or overflow from a lost context or a degenerate frame keeps the key.
  if (!(logLuminance == logLuminance) || abs(logLuminance) > 60.0) logLuminance = keyLog;
  if (!(ev == ev) || abs(ev) > 8.0) ev = 0.0;
  float target = clamp((keyLog - logLuminance) / ${glslFloat(Math.LN2)}, ${glslFloat(SCENE_METER.minEv)}, ${glslFloat(SCENE_METER.maxEv)});
  float tau = target > ev ? ${glslFloat(SCENE_METER.openingSeconds)} : ${glslFloat(SCENE_METER.closingSeconds)};
  ev += (target - ev) * (1.0 - exp(-clamp(seconds, 0.0, ${glslFloat(SCENE_METER.maxStepSeconds)}) / tau));
  gl_FragColor = vec4(ev, exp2(ev), 0.0, 1.0);
}`;

const onePixel = () =>
  new WebGLRenderTarget(1, 1, {
    format: RGBAFormat,
    type: HalfFloatType,
    depthBuffer: false,
    stencilBuffer: false,
    minFilter: NearestFilter,
    magFilter: NearestFilter,
  });

/**
 * GPU-resident eye adaptation. The HDR scene is reduced through a real
 * halving mip chain to its log-average luminance every `measureEvery`
 * frames, and a one-pixel ping-pong target integrates exposure every frame.
 * The graded output samples `exposure` directly, so nothing is read back to
 * the CPU: the former asynchronous readback stalled the main thread for
 * 37-44 ms several times a second on ANGLE Metal.
 */
export class LuminanceProbePass extends Pass {
  /** Texture uniform for the output pass: r is EV, g is the linear exposure. */
  readonly exposure: { value: Texture };
  /** Reduce the scene every n frames; adaptation still steps every frame. */
  measureEvery = 4;
  /** Seconds the next render integrates. Set by the owner before each frame. */
  step = 0;
  /** Photo mode: hold the current exposure. */
  locked = false;
  private readonly adaptation = [onePixel(), onePixel()] as const;
  private current = 0;
  private initialised = false;
  private measured = false;
  private frame = 0;
  private pendingSeconds = 0;
  private readonly reduceLogMaterial: ShaderMaterial;
  private readonly reduceAverageMaterial: ShaderMaterial;
  private readonly adaptMaterial: ShaderMaterial;
  private readonly quad: FullScreenQuad;
  private chain: WebGLRenderTarget[] = [];
  private chainWidth = 0;
  private chainHeight = 0;

  constructor() {
    super();
    this.needsSwap = false;
    this.exposure = { value: this.adaptation[0].texture };
    const reduceFragment = (firstLevel: boolean) => /* glsl */ `
      uniform sampler2D tInput;
      uniform vec2 inputTexel;
      varying vec2 vUv;
      void main() {
        vec2 base = vUv - inputTexel * 0.5;
        vec4 total = vec4(0.0);
        for (int y = 0; y < 2; y++) {
          for (int x = 0; x < 2; x++) {
            vec2 uv = base + vec2(float(x), float(y)) * inputTexel;
            ${
              firstLevel
                ? "float value = log(max(dot(texture2D(tInput, uv).rgb, vec3(0.2126, 0.7152, 0.0722)), 0.00001));"
                : "float value = texture2D(tInput, uv).r;"
            }
            total.r += value;
          }
        }
        gl_FragColor = vec4(total.r * 0.25, 0.0, 0.0, 1.0);
      }`;
    this.reduceLogMaterial = new ShaderMaterial({
      uniforms: { tInput: { value: null }, inputTexel: { value: { x: 1, y: 1 } } },
      vertexShader: VERTEX,
      fragmentShader: reduceFragment(true),
      depthTest: false,
      depthWrite: false,
    });
    this.reduceAverageMaterial = new ShaderMaterial({
      uniforms: { tInput: { value: null }, inputTexel: { value: { x: 1, y: 1 } } },
      vertexShader: VERTEX,
      fragmentShader: reduceFragment(false),
      depthTest: false,
      depthWrite: false,
    });
    this.adaptMaterial = new ShaderMaterial({
      uniforms: {
        tLog: { value: null },
        tPrevious: { value: null },
        seconds: { value: 0 },
        hasPrevious: { value: 0 },
        hasLog: { value: 0 },
      },
      vertexShader: VERTEX,
      fragmentShader: ADAPT_FRAGMENT,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.reduceLogMaterial);
  }

  private disposeChain() {
    for (const target of this.chain) target.dispose();
    this.chain = [];
    this.chainWidth = 0;
    this.chainHeight = 0;
  }

  private ensureChain(width: number, height: number) {
    if (width === this.chainWidth && height === this.chainHeight && this.chain.length) return;
    this.disposeChain();
    for (const { width: w, height: h, paired } of reductionTargets(width, height)) {
      const filter = paired ? LinearFilter : NearestFilter;
      this.chain.push(
        new WebGLRenderTarget(w, h, {
          // Reduction levels carry one scalar. Only the final adaptation pair needs EV and gain.
          format: RedFormat,
          type: HalfFloatType,
          depthBuffer: false,
          stencilBuffer: false,
          minFilter: filter,
          magFilter: filter,
        }),
      );
    }
    this.chainWidth = width;
    this.chainHeight = height;
  }

  override render(
    renderer: WebGLRenderer,
    _writeBuffer: unknown,
    readBuffer: { texture: Texture; width?: number; height?: number },
  ) {
    const width = Math.max(
      1,
      Math.floor(
        readBuffer.width ??
          (readBuffer.texture.image as { width?: number } | undefined)?.width ??
          1,
      ),
    );
    const height = Math.max(
      1,
      Math.floor(
        readBuffer.height ??
          (readBuffer.texture.image as { height?: number } | undefined)?.height ??
          1,
      ),
    );
    const previous = renderer.getRenderTarget();
    this.pendingSeconds += Math.max(0, this.step);
    this.step = 0;
    const measure = !this.locked && this.frame++ % Math.max(1, this.measureEvery) === 0;
    if (measure) {
      this.ensureChain(width, height);
      let input: Texture = readBuffer.texture;
      let inputWidth = width;
      let inputHeight = height;
      for (const [index, target] of this.chain.entries()) {
        const material = index === 0 ? this.reduceLogMaterial : this.reduceAverageMaterial;
        material.uniforms.tInput!.value = input;
        // Bilinear block centres are two source texels apart for a 4x4 reduction.
        const spacing =
          index > 0 && inputWidth === 4 * target.width && inputHeight === 4 * target.height ? 2 : 1;
        const texel = material.uniforms.inputTexel!.value as { x: number; y: number };
        texel.x = spacing / inputWidth;
        texel.y = spacing / inputHeight;
        this.quad.material = material;
        renderer.setRenderTarget(target);
        this.quad.render(renderer);
        input = target.texture;
        inputWidth = target.width;
        inputHeight = target.height;
      }
      this.measured = true;
    }
    if (!this.locked || !this.initialised) {
      const read = this.adaptation[this.current]!;
      const write = this.adaptation[1 - this.current]!;
      const uniforms = this.adaptMaterial.uniforms;
      uniforms.tPrevious!.value = read.texture;
      uniforms.hasPrevious!.value = this.initialised ? 1 : 0;
      uniforms.tLog!.value = this.chain.at(-1)?.texture ?? null;
      uniforms.hasLog!.value = this.measured && this.chain.length ? 1 : 0;
      uniforms.seconds!.value = this.initialised ? this.pendingSeconds : 0;
      this.quad.material = this.adaptMaterial;
      renderer.setRenderTarget(write);
      this.quad.render(renderer);
      this.current = 1 - this.current;
      this.exposure.value = write.texture;
      this.initialised = true;
    }
    // Locked time is not banked: unlocking resumes from the held exposure.
    this.pendingSeconds = 0;
    renderer.setRenderTarget(previous);
  }

  override dispose() {
    this.disposeChain();
    for (const target of this.adaptation) target.dispose();
    this.reduceLogMaterial.dispose();
    this.reduceAverageMaterial.dispose();
    this.adaptMaterial.dispose();
    this.quad.dispose();
  }
}
