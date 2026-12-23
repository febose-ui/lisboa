import { DepthTexture, HalfFloatType, Vector2, WebGLRenderTarget } from "three";
import type { Camera, Scene, WebGLRenderer } from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { GTAOPass } from "three/examples/jsm/postprocessing/GTAOPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { SMAAPass } from "three/examples/jsm/postprocessing/SMAAPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";

/**
 * `cinematic` adds ambient occlusion, bloom, grading and SMAA. `balanced` drops
 * the depth-based occlusion pass. `fast` renders
 * straight to the canvas with no post-processing.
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
    saturation: { value: 1.075 },
    contrast: { value: 1.035 },
    warmth: { value: 0.009 },
    vignette: { value: 0.15 },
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
      graded += vec3(warmth, warmth * 0.35, -warmth) * (1.0 - luminance);
      vec2 offset = vUv - 0.5;
      graded *= 1.0 - vignette * dot(offset, offset) * 1.5;
      gl_FragColor = vec4(clamp(graded, 0.0, 1.0), colour.a);
    }
  `,
};

// Only the occlusion and denoising buffers run at half resolution. The city,
// final composite, antialiasing and display grade retain the full pixel grid.
export class LisbonOcclusion extends GTAOPass {
  override setSize(width: number, height: number) {
    super.setSize(Math.max(1, Math.ceil(width / 2)), Math.max(1, Math.ceil(height / 2)));
  }
}

function createPipeline(renderer: WebGLRenderer, scene: Scene, camera: Camera) {
  const size = renderer.getSize(new Vector2());
  const target = new WebGLRenderTarget(Math.max(1, size.x), Math.max(1, size.y), {
    type: HalfFloatType,
    depthTexture: new DepthTexture(size.x, size.y),
  });
  const composer = new EffectComposer(renderer, target);
  const ao = new LisbonOcclusion(scene, camera, 1, 1, { depthTexture: target.depthTexture! });
  ao.updateGtaoMaterial({
    radius: 0.95,
    distanceExponent: 1.4,
    thickness: 0.65,
    distanceFallOff: 0.6,
    scale: 1.15,
    samples: 12,
  });
  ao.blendIntensity = 0.68;
  const bloom = new UnrealBloomPass(new Vector2(size.x, size.y), 0.22, 0.55, 0.88);
  const grade = new ShaderPass(LisbonGradeShader);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(ao);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  composer.addPass(grade);
  composer.addPass(new SMAAPass());

  composer.setSize(size.x, size.y);
  return { composer, ao, grade, bloom };
}

export function createLisbonPost(
  renderer: WebGLRenderer,
  scene: Scene,
  camera: Camera,
  initial: GraphicsQuality,
) {
  let quality = initial;
  let pipeline: ReturnType<typeof createPipeline> | undefined;
  function dispose() {
    if (!pipeline) return;
    for (const pass of pipeline.composer.passes) pass.dispose();
    pipeline.composer.dispose();
    pipeline = undefined;
  }
  return {
    get quality() {
      return quality;
    },
    setQuality(next: GraphicsQuality) {
      quality = next;
      if (next === "fast") dispose();
    },
    setSize(width: number, height: number) {
      pipeline?.composer.setSize(width, height);
    },
    render(night: number, wetness = 0) {
      if (quality === "fast") {
        renderer.render(scene, camera);
        return;
      }
      pipeline ??= createPipeline(renderer, scene, camera);
      const { composer, ao, grade, bloom } = pipeline;
      ao.enabled = quality === "cinematic";
      // EffectComposer swaps targets. Always sample the depth written by this
      // frame's RenderPass, including the first frame after a quality switch.
      if (ao.enabled && ao.depthTexture !== composer.readBuffer.depthTexture)
        ao.setGBuffer(composer.readBuffer.depthTexture!);
      bloom.enabled = night > 0.02 || wetness > 0.05;
      bloom.strength = 0.08 + 0.48 * night + 0.1 * wetness;
      bloom.threshold = 0.96 - 0.25 * night;
      grade.uniforms.saturation!.value = 1.075 - 0.07 * night - 0.09 * wetness;
      composer.render();
    },
    dispose,
  };
}
