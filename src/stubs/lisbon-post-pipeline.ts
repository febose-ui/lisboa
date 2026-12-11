import { HalfFloatType, Vector2, WebGLRenderTarget } from "three";
import type { Camera, Scene, WebGLRenderer } from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import type { GTAOPass } from "three/examples/jsm/postprocessing/GTAOPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { SMAAPass } from "three/examples/jsm/postprocessing/SMAAPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";

import type { GraphicsQuality } from "./lisbon-post";

/** Display-referred grade: saturation, contrast, a warm Atlantic cast and a soft vignette. */
const LisbonGradeShader = {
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
      graded = mix(graded, (graded - 0.5) * contrast + 0.5, smoothstep(0.015, 0.30, luminance));
      graded += vec3(warmth, warmth * 0.35, -warmth) * (1.0 - luminance);
      vec2 offset = vUv - 0.5;
      graded *= 1.0 - vignette * dot(offset, offset) * 1.5;
      gl_FragColor = vec4(clamp(graded, 0.0, 1.0), colour.a);
    }
  `,
};

export function createPostPipeline(renderer: WebGLRenderer, scene: Scene, camera: Camera) {
  const size = renderer.getSize(new Vector2());
  const target = new WebGLRenderTarget(Math.max(1, size.x), Math.max(1, size.y), {
    type: HalfFloatType,
  });
  const composer = new EffectComposer(renderer, target);
  const bloom = new UnrealBloomPass(new Vector2(size.x, size.y), 0.22, 0.55, 0.88);
  const output = new OutputPass();
  const grade = new ShaderPass(LisbonGradeShader);
  const antialias = new SMAAPass();
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(bloom);
  composer.addPass(output);
  composer.addPass(grade);
  composer.addPass(antialias);

  let quality: GraphicsQuality = "balanced";
  let ao: GTAOPass | undefined;
  let pending = false;
  let disposed = false;
  async function loadAmbientOcclusion() {
    pending = true;
    try {
      const { GTAOPass } = await import("three/examples/jsm/postprocessing/GTAOPass.js");
      if (disposed) return;
      ao = new GTAOPass(scene, camera);
      ao.updateGtaoMaterial({
        radius: 1.6,
        distanceExponent: 1.4,
        thickness: 2.5,
        distanceFallOff: 0.6,
        scale: 1.15,
        samples: 12,
      });
      ao.blendIntensity = 0.85;
      ao.enabled = quality === "cinematic";
      composer.insertPass(ao, 1);
    } finally {
      pending = false;
    }
  }

  return {
    setQuality(next: GraphicsQuality) {
      quality = next;
      if (ao) ao.enabled = quality === "cinematic";
      else if (quality === "cinematic" && !pending)
        void loadAmbientOcclusion().catch((error: unknown) =>
          console.warn("Ambient occlusion could not load", error),
        );
    },
    setSize(width: number, height: number) {
      composer.setPixelRatio(
        Math.min(renderer.getPixelRatio(), quality === "cinematic" ? 1.5 : 1.25),
      );
      composer.setSize(width, height);
    },
    /** `night` is 0 in daylight and 1 at full night; it lifts the lamp and window bloom. */
    render(night: number, wetness = 0) {
      bloom.enabled = quality === "cinematic" || night > 0.05 || wetness > 0.25;
      bloom.strength = 0.16 + 0.3 * night + 0.1 * wetness;
      bloom.threshold = 0.9 - 0.18 * night;
      grade.uniforms.saturation!.value = 1.14 - 0.1 * night - 0.12 * wetness;
      composer.render();
    },
    dispose() {
      disposed = true;
      composer.dispose();
      ao?.dispose();
      bloom.dispose();
      output.dispose();
      grade.dispose();
      antialias.dispose();
    },
  };
}
