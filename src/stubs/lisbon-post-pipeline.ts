import { DepthTexture, HalfFloatType, UnsignedByteType, Vector2, WebGLRenderTarget } from "three";
import type { Camera, Scene, WebGLRenderer } from "three";
import { FXAAShader } from "three/examples/jsm/shaders/FXAAShader.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import type { GTAOPass } from "three/examples/jsm/postprocessing/GTAOPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import type { SMAAPass } from "three/examples/jsm/postprocessing/SMAAPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";

import type { GraphicsQuality } from "./lisbon-post";

/** Finish tone mapping, display conversion and the Lisbon grade in one pass. */
function createGradedOutput() {
  const output = new OutputPass();
  const grade = { value: 1.11 };
  output.uniforms.lisbonSaturation = grade;
  output.material.fragmentShader = output.material.fragmentShader
    .replace("varying vec2 vUv;", "varying vec2 vUv;\nuniform float lisbonSaturation;")
    .replace(
      /}\s*$/,
      /* glsl */ `
      vec3 colour = gl_FragColor.rgb;
      float luminance = dot(colour, vec3(0.2126, 0.7152, 0.0722));
      vec3 graded = mix(vec3(luminance), colour, lisbonSaturation);
      graded = mix(graded, (graded - 0.5) * 1.065 + 0.5, smoothstep(0.015, 0.30, luminance));
      graded = mix(graded, sqrt(max(graded, vec3(0.0))), 0.075);
      graded += vec3(0.014, 0.005, -0.010) * (1.0 - luminance);
      vec2 offset = vUv - 0.5;
      graded *= 1.0 - 0.21 * dot(offset, offset) * 1.5;
      gl_FragColor.rgb = clamp(graded, 0.0, 1.0);
    }`,
    );
  return { output, grade };
}

export function createPostPipeline(renderer: WebGLRenderer, scene: Scene, camera: Camera) {
  const size = renderer.getSize(new Vector2());
  const target = new WebGLRenderTarget(Math.max(1, size.x), Math.max(1, size.y), {
    type: HalfFloatType,
  });
  const composer = new EffectComposer(renderer, target);
  // GTAO reconstructs normals from the depth of the actual rendered poses.
  // This avoids drawing every tile and all instances a second time with a
  // normal override that cannot reproduce custom vertex animation.
  const sceneDepth = new DepthTexture(target.width, target.height);
  composer.renderTarget2.depthTexture = sceneDepth;
  const bloom = new UnrealBloomPass(new Vector2(size.x, size.y), 0.22, 0.55, 0.88);
  const { output, grade } = createGradedOutput();
  const fxaa = new ShaderPass(FXAAShader);
  let smaa: SMAAPass | undefined;
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(bloom);
  composer.addPass(output);
  composer.addPass(fxaa);

  let quality: GraphicsQuality = "balanced";
  let ao: GTAOPass | undefined;
  let pending = false;
  let disposed = false;
  async function loadCinematicPasses() {
    pending = true;
    try {
      const [{ GTAOPass }, { SMAAPass }] = await Promise.all([
        import("three/examples/jsm/postprocessing/GTAOPass.js"),
        import("three/examples/jsm/postprocessing/SMAAPass.js"),
      ]);
      if (disposed) return;
      ao = new GTAOPass(scene, camera, size.x, size.y, { depthTexture: sceneDepth });
      ao.updateGtaoMaterial({
        radius: 2.1,
        distanceExponent: 1.4,
        thickness: 2.5,
        distanceFallOff: 0.6,
        scale: 1.15,
        samples: 16,
      });
      ao.blendIntensity = 1.0;
      ao.enabled = quality === "cinematic";
      composer.insertPass(ao, 1);
      resizeOcclusion();
      smaa = new SMAAPass();
      smaa.enabled = quality === "cinematic";
      fxaa.enabled = !smaa.enabled;
      composer.addPass(smaa);
    } finally {
      pending = false;
    }
  }

  function resizeOcclusion() {
    // The denoised lighting term is low frequency. Keep full resolution for
    // scene colour, depth, silhouettes and morphological edge detection.
    const { width, height } = composer.renderTarget2;
    ao?.setSize(Math.max(1, Math.round(width * 0.55)), Math.max(1, Math.round(height * 0.55)));
  }
  return {
    setQuality(next: GraphicsQuality) {
      quality = next;
      const cinematic = next === "cinematic";
      // Balanced swaps twice: scene + optional bloom stay HDR in rt2,
      // OutputPass writes display RGB in rt1, then FXAA goes to screen.
      // That intermediate needs neither HDR precision nor a depth buffer.
      // Cinematic can also swap in the AO pass and requires two HDR targets.
      const display = composer.renderTarget1;
      const type = cinematic ? HalfFloatType : UnsignedByteType;
      if (display.texture.type !== type) {
        display.dispose();
        display.texture.type = type;
        display.depthBuffer = cinematic;
      }
      composer.writeBuffer = display;
      composer.readBuffer = composer.renderTarget2;
      fxaa.enabled = !cinematic || !smaa;
      if (smaa) smaa.enabled = cinematic;
      if (ao) ao.enabled = cinematic;
      else if (cinematic && !pending)
        void loadCinematicPasses().catch((error: unknown) =>
          console.warn("Cinematic passes could not load", error),
        );
    },
    setSize(width: number, height: number) {
      const ratio = renderer.getPixelRatio();
      composer.setPixelRatio(ratio);
      composer.setSize(width, height);
      fxaa.uniforms.resolution!.value.set(1 / (width * ratio), 1 / (height * ratio));
      resizeOcclusion();
      bloom.setSize(width * ratio * 0.65, height * ratio * 0.65);
    },
    /** `night` is 0 in daylight and 1 at full night; it lifts the lamp and window bloom. */
    render(night: number, wetness = 0) {
      bloom.enabled = quality === "cinematic" || night > 0.05 || wetness > 0.25;
      bloom.strength = 0.16 + 0.3 * night + 0.1 * wetness;
      bloom.threshold = 0.9 - 0.18 * night;
      grade.value = 1.11 - 0.08 * night - 0.07 * wetness;
      // Cinematic has an odd number of buffer swaps. Start each frame on
      // the target whose depth attachment is sampled by the AO pass.
      composer.readBuffer = composer.renderTarget2;
      composer.writeBuffer = composer.renderTarget1;
      composer.render();
    },
    dispose() {
      disposed = true;
      composer.dispose();
      ao?.dispose();
      bloom.dispose();
      output.dispose();
      fxaa.dispose();
      smaa?.dispose();
    },
  };
}
