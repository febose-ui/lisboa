import {
  HalfFloatType,
  LinearFilter,
  Matrix4,
  ShaderMaterial,
  Vector2,
  WebGLRenderTarget,
  type DepthTexture,
  type PerspectiveCamera,
  type Scene,
  type Texture,
  type WebGLRenderer,
} from "three";
import { CopyShader } from "three/examples/jsm/shaders/CopyShader.js";
import { FullScreenQuad, Pass } from "three/examples/jsm/postprocessing/Pass.js";
import { MotionVectors } from "./motion-vectors";
import {
  accumulationWeight,
  isCameraCut,
  jitterSequence,
  jitterTerms,
  settlingBlend,
  TAA_POLICY,
} from "./taa-math";

const vertexShader = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;

// Reprojection from depth handles camera motion. Moving objects without a
// velocity buffer are kept honest by clipping history into the current
// neighbourhood's colour box, in YCoCg and with luminance-weighted samples.
const fragmentShader = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform sampler2D tHistory;
  uniform sampler2D tDepth;
  uniform sampler2D tMotion;
  uniform mat4 uInverseViewProjection;
  uniform mat4 uPreviousViewProjection;
  uniform mat4 uViewProjection;
  uniform vec2 uResolution;
  uniform float uReset;
  uniform float uStillBlend;
  uniform float uMovingBlend;
  uniform float uBlendPerPixel;
  uniform float uClipGamma;
  uniform float uAccumulate;
  varying vec2 vUv;

  vec3 toYCoCg(vec3 c) {
    return vec3(0.25 * c.r + 0.5 * c.g + 0.25 * c.b, 0.5 * c.r - 0.5 * c.b, -0.25 * c.r + 0.5 * c.g - 0.25 * c.b);
  }
  vec3 fromYCoCg(vec3 c) {
    return vec3(c.x + c.y - c.z, c.x + c.z, c.x - c.y - c.z);
  }
  float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
  // Karis weighting: resolve in a compressed space so a single bright texel
  // cannot ring through the history.
  vec3 compress(vec3 c) { return c / (1.0 + luma(max(c, vec3(0.0)))); }
  vec3 expand(vec3 c) { return c / max(1e-4, 1.0 - luma(c)); }

  vec3 sampleColour(vec2 uv) { return toYCoCg(compress(max(texture2D(tDiffuse, uv).rgb, vec3(0.0)))); }

  // Five-fetch Catmull-Rom history filter keeps texture detail that a
  // bilinear history would blur away over many frames.
  vec3 sampleHistory(vec2 uv) {
    vec2 position = uv * uResolution;
    vec2 centre = floor(position - 0.5) + 0.5;
    vec2 f = position - centre;
    vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f));
    vec2 w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
    vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f));
    vec2 w3 = f * f * (-0.5 + 0.5 * f);
    vec2 w12 = w1 + w2;
    vec2 texel = 1.0 / uResolution;
    vec2 p0 = (centre - 1.0) * texel;
    vec2 p3 = (centre + 2.0) * texel;
    vec2 p12 = (centre + w2 / w12) * texel;
    vec3 result = texture2D(tHistory, vec2(p12.x, p0.y)).rgb * w12.x * w0.y
      + texture2D(tHistory, vec2(p0.x, p12.y)).rgb * w0.x * w12.y
      + texture2D(tHistory, p12).rgb * w12.x * w12.y
      + texture2D(tHistory, vec2(p3.x, p12.y)).rgb * w3.x * w12.y
      + texture2D(tHistory, vec2(p12.x, p3.y)).rgb * w12.x * w3.y;
    float weight = w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y;
    return max(result / max(weight, 1e-4), vec3(0.0));
  }

  void main() {
    vec2 texel = 1.0 / uResolution;
    vec3 current = sampleColour(vUv);
    vec3 moment1 = current;
    vec3 moment2 = current * current;
    // Nearest depth in the cross dilates silhouettes so edges reproject with
    // the foreground surface rather than the background behind them.
    float depth = texture2D(tDepth, vUv).x;
    for (int i = 0; i < 8; i++) {
      vec2 offset = vec2(
        i == 0 || i == 3 || i == 5 ? -1.0 : (i == 1 || i == 6 ? 0.0 : 1.0),
        i < 3 ? -1.0 : (i < 5 ? 0.0 : 1.0)
      );
      vec2 uv = vUv + offset * texel;
      vec3 c = sampleColour(uv);
      moment1 += c;
      moment2 += c * c;
      if (offset.x == 0.0 || offset.y == 0.0) depth = min(depth, texture2D(tDepth, uv).x);
    }
    vec3 mean = moment1 / 9.0;
    vec3 sigma = sqrt(max(moment2 / 9.0 - mean * mean, vec3(0.0)));

    vec4 world = uInverseViewProjection * vec4(vUv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
    world /= world.w;
    // Motion is the difference of two projections of the same point, so any
    // error in the reconstructed position (depth was drawn jittered) cancels
    // and a still camera reprojects to exactly the same texel.
    vec4 previous = uPreviousViewProjection * world;
    vec4 present = uViewProjection * world;
    vec2 previousUv = vUv + (previous.xy / previous.w - present.xy / present.w) * 0.5;
    // Moving objects carry their own motion. Dilate over the cross so the
    // silhouette edge follows the object rather than the world behind it.
    vec4 objectMotion = texture2D(tMotion, vUv);
    for (int i = 0; i < 4; i++) {
      vec2 offset = i == 0 ? vec2(1.0, 0.0) : i == 1 ? vec2(-1.0, 0.0) : i == 2 ? vec2(0.0, 1.0) : vec2(0.0, -1.0);
      vec4 candidate = texture2D(tMotion, vUv + offset * texel);
      if (candidate.a > objectMotion.a) objectMotion = candidate;
    }
    if (objectMotion.a > 0.5) previousUv = vUv + objectMotion.xy;
    bool inside = all(greaterThanEqual(previousUv, vec2(0.0))) && all(lessThanEqual(previousUv, vec2(1.0))) && present.w > 0.0;
    float motion = length((previousUv - vUv) * uResolution);

    vec3 result = current;
    if (uReset < 0.5 && inside && previous.w > 0.0) {
      vec3 history = toYCoCg(compress(sampleHistory(previousUv)));
      vec3 extent = max(uClipGamma * sigma, vec3(1e-4));
      vec3 offset = history - mean;
      vec3 units = abs(offset / extent);
      float reach = max(units.x, max(units.y, units.z));
      if (reach > 1.0) history = mean + offset / reach;
      // Right after a reset the history holds only a few jitter offsets, so
      // weight it as a running mean until the exponential weight takes over.
      float blend = max(uAccumulate, min(uMovingBlend, uStillBlend + motion * uBlendPerPixel));
      result = mix(history, current, blend);
    }
    gl_FragColor = vec4(expand(fromYCoCg(result)), 1.0);
  }`;

/**
 * Temporal anti-aliasing: jitters the scene projection by a Halton (2, 3)
 * sub-pixel sequence and resolves each frame against reprojected history.
 * Place it after the scene and AO and before bloom so it filters HDR colour.
 */
export class TemporalAntiAliasPass extends Pass {
  private readonly material: ShaderMaterial;
  private readonly copy: ShaderMaterial;
  private readonly quad: FullScreenQuad;
  private history: [WebGLRenderTarget, WebGLRenderTarget];
  private readonly sequence = jitterSequence(TAA_POLICY.samples);
  private readonly previousViewProjection = new Matrix4();
  private readonly viewProjection = new Matrix4();
  private readonly unjittered = new Matrix4();
  private previousPosition: [number, number, number] | undefined;
  /** Reused per frame; swapped with previousPosition, so no per-frame arrays. */
  private spare: [number, number, number] = [0, 0, 0];
  private index = 0;
  private reset = true;
  private width = 1;
  private height = 1;
  private jittered = false;
  private terms = { x: 0, y: 0 };
  /** Consecutive frames with an unchanged view-projection (read by QA). */
  stillFrames = 0;
  /** Frames resolved since the history was last discarded. */
  private sinceReset = 0;
  private stillBlend: number = TAA_POLICY.stillBlend;
  private settledBlend: number = TAA_POLICY.settledBlend;
  /** Sharpening the pipeline adds after the resolve (see applySharpening). */
  sharpenBoost: number = TAA_POLICY.sharpenBoost;
  /** Called when QA tuning changes a value the pipeline reads. */
  onTune?: () => void;

  private readonly motion: MotionVectors;

  constructor(
    private readonly camera: PerspectiveCamera,
    depth: DepthTexture,
    private readonly scene: Scene,
  ) {
    super();
    this.motion = new MotionVectors(depth);
    this.history = [this.makeTarget(), this.makeTarget()];
    this.material = new ShaderMaterial({
      name: "LisboaTemporalResolve",
      uniforms: {
        tDiffuse: { value: null },
        tHistory: { value: null },
        tDepth: { value: depth },
        tMotion: { value: null },
        uInverseViewProjection: { value: new Matrix4() },
        uPreviousViewProjection: { value: new Matrix4() },
        uViewProjection: { value: new Matrix4() },
        uResolution: { value: new Vector2(1, 1) },
        uReset: { value: 1 },
        uStillBlend: { value: TAA_POLICY.stillBlend },
        uMovingBlend: { value: TAA_POLICY.movingBlend },
        uBlendPerPixel: { value: TAA_POLICY.blendPerPixel },
        uClipGamma: { value: TAA_POLICY.clipGamma },
        uAccumulate: { value: 1 },
      },
      vertexShader,
      fragmentShader,
      depthTest: false,
      depthWrite: false,
    });
    this.copy = new ShaderMaterial({
      name: "LisboaTemporalCopy",
      uniforms: { tDiffuse: { value: null }, opacity: { value: 1 } },
      vertexShader: CopyShader.vertexShader,
      fragmentShader: CopyShader.fragmentShader,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.material);
    // QA tuning handle (tools/visual/shimmer.mjs --taa=...). Never in play.
    if (typeof location !== "undefined" && new URLSearchParams(location.search).has("qa"))
      (globalThis as { __lisboaTAA?: TemporalAntiAliasPass }).__lisboaTAA = this;
  }

  /** QA: override resolve weights; omitted fields keep their values. */
  tune(settings: {
    stillBlend?: number;
    settledBlend?: number;
    movingBlend?: number;
    blendPerPixel?: number;
    clipGamma?: number;
    sharpenBoost?: number;
  }) {
    const uniforms = this.material.uniforms;
    if (settings.stillBlend !== undefined) this.stillBlend = settings.stillBlend;
    if (settings.settledBlend !== undefined) this.settledBlend = settings.settledBlend;
    if (settings.movingBlend !== undefined) uniforms.uMovingBlend!.value = settings.movingBlend;
    if (settings.blendPerPixel !== undefined)
      uniforms.uBlendPerPixel!.value = settings.blendPerPixel;
    if (settings.clipGamma !== undefined) uniforms.uClipGamma!.value = settings.clipGamma;
    if (settings.sharpenBoost !== undefined) this.sharpenBoost = settings.sharpenBoost;
    this.reset = true;
    this.onTune?.();
  }

  private makeTarget() {
    const target = new WebGLRenderTarget(this.width, this.height, {
      type: HalfFloatType,
      depthBuffer: false,
      minFilter: LinearFilter,
      magFilter: LinearFilter,
    });
    target.texture.name = "taa-history";
    return target;
  }

  /** Shift the scene projection for this frame. Call before the scene renders. */
  jitter() {
    if (!this.enabled || this.jittered) return;
    const [x, y] = this.sequence[this.index % this.sequence.length]!;
    this.index = (this.index + 1) % this.sequence.length;
    this.terms = jitterTerms(x, y, this.width, this.height);
    this.applyJitter(this.terms);
  }

  /**
   * Re-apply this frame's offset for a later pass that reconstructs geometry
   * from the jittered depth (GTAO renders its normals with the camera), so its
   * normals and depth line up and its result is resolved like the scene.
   */
  repeatJitter() {
    if (!this.enabled || this.jittered) return;
    this.applyJitter(this.terms);
  }

  private applyJitter(terms: { x: number; y: number }) {
    const camera = this.camera;
    this.unjittered.copy(camera.projectionMatrix);
    camera.projectionMatrix.elements[8] += terms.x;
    camera.projectionMatrix.elements[9] += terms.y;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    this.jittered = true;
  }

  /** Restore the exact projection after the scene pass. */
  unjitter() {
    if (!this.jittered) return;
    this.camera.projectionMatrix.copy(this.unjittered);
    this.camera.projectionMatrixInverse.copy(this.unjittered).invert();
    this.jittered = false;
  }

  /** Per-object motion drawn this frame, or null while the resolve is off. */
  get motionTexture(): Texture | null {
    return this.enabled ? this.motion.texture : null;
  }

  /** Discard history, for example after a teleport or preset change. */
  invalidate() {
    this.reset = true;
  }

  override setSize(width: number, height: number) {
    if (width === this.width && height === this.height) return;
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    for (const target of this.history) target.setSize(this.width, this.height);
    this.motion.setSize(this.width, this.height);
    this.material.uniforms.uResolution!.value.set(this.width, this.height);
    this.reset = true;
  }

  override render(
    renderer: WebGLRenderer,
    writeBuffer: WebGLRenderTarget,
    readBuffer: WebGLRenderTarget,
  ) {
    this.unjitter();
    const camera = this.camera;
    camera.updateMatrixWorld();
    this.viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const position = camera.position;
    const here = this.spare;
    here[0] = position.x;
    here[1] = position.y;
    here[2] = position.z;
    const cut = isCameraCut(this.previousPosition, here);
    this.motion.render(
      renderer,
      this.scene,
      camera,
      this.viewProjection,
      this.previousViewProjection,
    );
    const uniforms = this.material.uniforms;
    uniforms.tMotion!.value = this.motion.texture;
    uniforms.tDiffuse!.value = readBuffer.texture;
    uniforms.tHistory!.value = this.history[0].texture;
    uniforms.uInverseViewProjection!.value.copy(this.viewProjection).invert();
    uniforms.uPreviousViewProjection!.value.copy(this.previousViewProjection);
    uniforms.uViewProjection!.value.copy(this.viewProjection);
    uniforms.uReset!.value = this.reset || cut ? 1 : 0;
    this.sinceReset = this.reset || cut ? 0 : this.sinceReset + 1;
    uniforms.uAccumulate!.value = accumulationWeight(this.sinceReset);
    const still =
      !this.reset && !cut && sameMatrix(this.viewProjection, this.previousViewProjection);
    this.stillFrames = still ? this.stillFrames + 1 : 0;
    uniforms.uStillBlend!.value = settlingBlend(
      this.stillFrames,
      this.stillBlend,
      this.settledBlend,
    );
    const resolved = this.history[1];
    this.quad.material = this.material;
    renderer.setRenderTarget(resolved);
    this.quad.render(renderer);
    // Present the resolved colour to the rest of the chain.
    this.copy.uniforms.tDiffuse!.value = resolved.texture;
    this.quad.material = this.copy;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
    this.history = [resolved, this.history[0]];
    this.previousViewProjection.copy(this.viewProjection);
    this.spare = this.previousPosition ?? [0, 0, 0];
    this.previousPosition = here;
    this.reset = false;
  }

  get texture(): Texture {
    return this.history[0].texture;
  }

  override dispose() {
    this.unjitter();
    for (const target of this.history) target.dispose();
    this.motion.dispose();
    this.material.dispose();
    this.copy.dispose();
    this.quad.dispose();
  }
}

function sameMatrix(a: Matrix4, b: Matrix4) {
  for (let i = 0; i < 16; i++) if (Math.abs(a.elements[i]! - b.elements[i]!) > 1e-6) return false;
  return true;
}
