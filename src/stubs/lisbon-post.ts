import {
  DepthTexture,
  HalfFloatType,
  Matrix4,
  NearestFilter,
  NoBlending,
  ShaderMaterial,
  UniformsUtils,
  UnsignedIntType,
  Vector2,
  WebGLRenderTarget,
} from "three";
import type { Camera, PerspectiveCamera, Scene, WebGLRenderer } from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { GTAOPass } from "three/examples/jsm/postprocessing/GTAOPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { SMAAPass } from "three/examples/jsm/postprocessing/SMAAPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";

/**
 * `cinematic` adds ambient occlusion, bloom, grading and SMAA. `balanced` drops
 * the occlusion pass. `fast` renders straight to the canvas with no
 * post-processing.
 */
export type GraphicsQuality = "cinematic" | "balanced" | "fast";

export const GRAPHICS_QUALITIES: readonly GraphicsQuality[] = ["cinematic", "balanced", "fast"];

export function parseGraphicsQuality(
  value: string | null | undefined,
): GraphicsQuality | undefined {
  return GRAPHICS_QUALITIES.find((quality) => quality === value);
}

/** Display-referred grade: saturation, contrast, a warm Atlantic cast and a soft vignette. */
export const LisbonGradeShader = {
  name: "LisbonGradeShader",
  uniforms: {
    tDiffuse: { value: null },
    saturation: { value: 1.01 },
    contrast: { value: 0.995 },
    warmth: { value: 0.011 },
    vignette: { value: 0.2 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float saturation;
    uniform float contrast;
    uniform float warmth;
    uniform float vignette;
    varying vec2 vUv;
    void main() {
      vec4 colour = texture2D(tDiffuse, vUv);
      float luminance = dot(colour.rgb, vec3(0.2126, 0.7152, 0.0722));
      vec3 graded = mix(vec3(luminance), colour.rgb, saturation);
      graded = (graded - 0.5) * contrast + 0.5;
      graded += vec3(warmth, warmth * 0.4, -warmth) * luminance;
      graded += vec3(.025,.034,.044)*pow(1.-clamp(luminance,0.,1.),3.);
      vec2 offset = vUv - 0.5;
      graded *= 1.0 - vignette * dot(offset, offset) * 1.5;
      gl_FragColor = vec4(clamp(graded, 0.0, 1.0), colour.a);
    }
  `,
};

/** Surface directions from depth, taking the smoother neighbour on each axis. */
const DepthNormalShader = {
  uniforms: { tDepth: { value: null }, inverseProjection: { value: new Matrix4() } },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = vec4(position.xy, 0.0, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform highp sampler2D tDepth;
    uniform mat4 inverseProjection;
    varying vec2 vUv;
    float depthAt(ivec2 offset) {
      return texelFetch(tDepth, ivec2(vUv * vec2(textureSize(tDepth, 0))) + offset, 0).r;
    }
    vec3 viewAt(vec2 uv, float depth) {
      vec4 view = inverseProjection * vec4(vec3(uv, depth) * 2.0 - 1.0, 1.0);
      return view.xyz / view.w;
    }
    vec3 slope(vec3 centre, float depth, ivec2 axis, vec2 texel) {
      float before = depthAt(-axis);
      float after = depthAt(axis);
      vec2 along = vec2(axis) * texel;
      return abs(2.0 * before - depthAt(-2 * axis) - depth) <
          abs(2.0 * after - depthAt(2 * axis) - depth)
        ? centre - viewAt(vUv - along, before)
        : viewAt(vUv + along, after) - centre;
    }
    void main() {
      float depth = depthAt(ivec2(0));
      if (depth >= 1.0) {
        gl_FragColor = vec4(0.5, 0.5, 1.0, 1.0);
        return;
      }
      vec2 texel = 1.0 / vec2(textureSize(tDepth, 0));
      vec3 centre = viewAt(vUv, depth);
      vec3 normal = cross(
        slope(centre, depth, ivec2(1, 0), texel),
        slope(centre, depth, ivec2(0, 1), texel)
      );
      gl_FragColor = vec4(normalize(normal) * 0.5 + 0.5, 1.0);
    }
  `,
};

/**
 * Spreads the smaller occlusion image over the screen. Each pixel listens only
 * to samples at its own distance, or a pale rim shows round everyone's outline.
 */
const BLEND_BY_DEPTH = /* glsl */ `
  uniform float intensity;
  uniform float cameraNear;
  uniform float cameraFar;
  uniform sampler2D tDiffuse;
  uniform highp sampler2D tDepth;
  varying vec2 vUv;
  float distanceAt(vec2 uv) {
    float depth = textureLod(tDepth, uv, 0.0).r;
    return cameraNear * cameraFar / (cameraFar - depth * (cameraFar - cameraNear));
  }
  void main() {
    vec2 size = vec2(textureSize(tDiffuse, 0));
    vec2 corner = floor(vUv * size - 0.5);
    vec2 part = vUv * size - 0.5 - corner;
    float here = distanceAt(vUv);
    float total = 0.0;
    float weights = 0.0;
    for (int i = 0; i < 4; i++) {
      vec2 step = vec2(i & 1, i >> 1);
      vec2 uv = (corner + step + 0.5) / size;
      vec2 share = mix(1.0 - part, part, step);
      float gap = abs(distanceAt(uv) - here) / here;
      float weight = (share.x * share.y + 0.001) / (0.002 + gap);
      total += textureLod(tDiffuse, uv, 0.0).r * weight;
      weights += weight;
    }
    gl_FragColor = vec4(vec3(mix(1.0, total / weights, intensity)), 1.0);
  }
`;

/**
 * Occlusion from the depth the scene pass already wrote. The stock pass draws
 * the whole scene again for normals, and three redraws the shadow map with it.
 * Reading depth also keeps glass, decals and leaf cut-outs from casting
 * occlusion as solid surfaces. Normals are worked out once per pixel: left to
 * itself, the denoiser derives them again for every one of its samples. The
 * occlusion is smooth, so a quarter of the pixels is enough to carry it.
 */
export class SceneDepthAOPass extends GTAOPass {
  private readonly normals: WebGLRenderTarget;
  private readonly normalQuad = new FullScreenQuad(
    new ShaderMaterial({
      ...DepthNormalShader,
      uniforms: UniformsUtils.clone(DepthNormalShader.uniforms),
      blending: NoBlending,
      depthTest: false,
      depthWrite: false,
    }),
  );

  constructor(
    scene: Scene,
    private readonly view: PerspectiveCamera,
    width: number,
    height: number,
    depthTexture: DepthTexture,
  ) {
    const normals = new WebGLRenderTarget(1, 1, {
      minFilter: NearestFilter,
      magFilter: NearestFilter,
      depthBuffer: false,
    });
    super(scene, view, width, height, { depthTexture, normalTexture: normals.texture });
    this.normals = normals;
    this.blendMaterial.fragmentShader = BLEND_BY_DEPTH;
    Object.assign(this.blendMaterial.uniforms, {
      tDepth: { value: depthTexture },
      cameraNear: { value: view.near },
      cameraFar: { value: view.far },
    });
  }

  override setSize(width: number, height: number) {
    const columns = Math.max(1, Math.ceil(width / 2));
    const rows = Math.max(1, Math.ceil(height / 2));
    super.setSize(columns, rows);
    this.normals.setSize(columns, rows);
  }

  override dispose() {
    super.dispose();
    this.normals.dispose();
    this.normalQuad.material.dispose();
    this.normalQuad.dispose();
  }

  override render(
    renderer: WebGLRenderer,
    writeBuffer: WebGLRenderTarget,
    readBuffer: WebGLRenderTarget,
    deltaTime: number,
    maskActive: boolean,
  ) {
    // The composer swaps its two targets, so the scene is in either one.
    const depth = readBuffer.depthTexture;
    this.gtaoMaterial.uniforms.tDepth!.value = depth;
    this.pdMaterial.uniforms.tDepth!.value = depth;
    this.blendMaterial.uniforms.tDepth!.value = depth;
    const { uniforms } = this.normalQuad.material as ShaderMaterial;
    uniforms.tDepth!.value = depth;
    (uniforms.inverseProjection!.value as Matrix4).copy(this.view.projectionMatrixInverse);
    renderer.setRenderTarget(this.normals);
    this.normalQuad.render(renderer);
    super.render(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
  }
}

export function createLisbonPost(
  renderer: WebGLRenderer,
  scene: Scene,
  camera: Camera,
  initial: GraphicsQuality,
) {
  const size = renderer.getSize(new Vector2());
  let quality = initial;
  let pipeline:
    | {
        composer: EffectComposer;
        ao: SceneDepthAOPass;
        bloom: UnrealBloomPass;
        grade: ShaderPass;
      }
    | undefined;

  const build = () => {
    if (pipeline) return pipeline;
    const depthTexture = new DepthTexture(1, 1, UnsignedIntType);
    const target = new WebGLRenderTarget(Math.max(1, size.x), Math.max(1, size.y), {
      type: HalfFloatType,
      depthTexture,
    });
    const composer = new EffectComposer(renderer, target);
    const ao = new SceneDepthAOPass(
      scene,
      camera as PerspectiveCamera,
      size.x,
      size.y,
      depthTexture,
    );
    ao.updateGtaoMaterial({
      radius: 1.6,
      distanceExponent: 1.4,
      thickness: 2.5,
      distanceFallOff: 0.6,
      scale: 1.15,
      samples: 12,
    });
    // The denoiser counts in occlusion pixels, which are two screen pixels wide.
    ao.updatePdMaterial({ radius: 4 });
    ao.blendIntensity = 0.85;
    const bloom = new UnrealBloomPass(new Vector2(size.x, size.y), 0.22, 0.55, 0.88);
    const grade = new ShaderPass(LisbonGradeShader);
    composer.addPass(new RenderPass(scene, camera));
    composer.addPass(ao);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
    composer.addPass(grade);
    composer.addPass(new SMAAPass());
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(size.x, size.y);
    pipeline = { composer, ao, bloom, grade };
    return pipeline;
  };

  const apply = () => {
    if (pipeline) pipeline.ao.enabled = quality === "cinematic";
  };
  if (quality !== "fast") {
    build();
    apply();
  }

  return {
    get quality() {
      return quality;
    },
    setQuality(next: GraphicsQuality) {
      quality = next;
      if (quality !== "fast") {
        build();
        apply();
      }
    },
    setSize(width: number, height: number) {
      size.set(width, height);
      if (!pipeline) return;
      pipeline.composer.setPixelRatio(renderer.getPixelRatio());
      pipeline.composer.setSize(width, height);
    },
    /** Where the scene itself is drawn; null is the canvas. */
    get sceneTarget() {
      return quality === "fast" ? null : build().composer.readBuffer;
    },
    /** `night` is 0 in daylight and 1 at full night; it lifts the lamp and window bloom. */
    render(night: number, wetness = 0) {
      if (quality === "fast") {
        renderer.render(scene, camera);
        return;
      }
      const { composer, bloom, grade } = build();
      bloom.strength = 0.16 + 0.22 * night + 0.1 * wetness;
      bloom.threshold = 0.9 - 0.12 * night;
      grade.uniforms.saturation!.value = 1.01 - 0.1 * night - 0.12 * wetness;
      composer.render();
    },
    dispose() {
      if (!pipeline) return;
      pipeline.composer.dispose();
      pipeline.ao.dispose();
      pipeline.bloom.dispose();
      pipeline = undefined;
    },
  };
}
