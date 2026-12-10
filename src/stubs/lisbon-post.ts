import { HalfFloatType, Vector2, WebGLRenderTarget } from "three";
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
 * the occlusion pass, which re-renders the scene for normals. `fast` renders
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
    saturation: { value: 1.14 },
    contrast: { value: 1.07 },
    warmth: { value: 0.018 },
    vignette: { value: 0.34 },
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

export function createLisbonPost(
  renderer: WebGLRenderer,
  scene: Scene,
  camera: Camera,
  initial: GraphicsQuality,
) {
  const size = renderer.getSize(new Vector2());
  const target = new WebGLRenderTarget(Math.max(1, size.x), Math.max(1, size.y), {
    type: HalfFloatType,
  });
  const composer = new EffectComposer(renderer, target);
  const ao = new GTAOPass(scene, camera, size.x, size.y);
  ao.updateGtaoMaterial({
    radius: 1.6,
    distanceExponent: 1.4,
    thickness: 2.5,
    distanceFallOff: 0.6,
    scale: 1.15,
    samples: 12,
  });
  ao.blendIntensity = 0.85;
  const bloom = new UnrealBloomPass(new Vector2(size.x, size.y), 0.22, 0.55, 0.88);
  const grade = new ShaderPass(LisbonGradeShader);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(ao);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  composer.addPass(grade);
  composer.addPass(new SMAAPass());

  let quality = initial;
  const apply = () => {
    ao.enabled = quality === "cinematic";
  };
  apply();

  return {
    get quality() {
      return quality;
    },
    setQuality(next: GraphicsQuality) {
      quality = next;
      apply();
    },
    setSize(width: number, height: number) {
      composer.setPixelRatio(renderer.getPixelRatio());
      composer.setSize(width, height);
    },
    /** `night` is 0 in daylight and 1 at full night; it lifts the lamp and window bloom. */
    render(night: number, wetness = 0) {
      if (quality === "fast") {
        renderer.render(scene, camera);
        return;
      }
      bloom.strength = 0.16 + 0.55 * night + 0.1 * wetness;
      bloom.threshold = 0.9 - 0.25 * night;
      grade.uniforms.saturation!.value = 1.14 - 0.1 * night - 0.12 * wetness;
      composer.render();
    },
    dispose() {
      composer.dispose();
      ao.dispose();
      bloom.dispose();
    },
  };
}
