import {
  DepthTexture,
  HalfFloatType,
  NearestFilter,
  ShaderMaterial,
  UnsignedByteType,
  Vector2,
  WebGLRenderTarget,
} from "three";
import type { Camera, Scene, WebGLRenderer } from "three";
import { FXAAShader } from "three/examples/jsm/shaders/FXAAShader.js";
import { BokehShader } from "three/examples/jsm/shaders/BokehShader.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { FullScreenQuad, Pass } from "three/examples/jsm/postprocessing/Pass.js";
import type { GTAOPass } from "three/examples/jsm/postprocessing/GTAOPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import type { SMAAPass } from "three/examples/jsm/postprocessing/SMAAPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";

import type { GraphicsQuality } from "./lisbon-post";
import { COLOUR_LOOKS, type ColourLookName } from "../game/colour-grade";
import { createEyeAdaptation } from "../game/eye-adaptation";
import { createGradedOutput } from "../rendering/grade-output";
import { LuminanceProbePass } from "../rendering/luminance-probe";

class DepthCopyPass extends Pass {
  private readonly target: WebGLRenderTarget;
  private readonly material: ShaderMaterial;
  private readonly quad: FullScreenQuad;

  constructor(depthTexture: DepthTexture, width: number, height: number) {
    super();
    this.needsSwap = false;
    this.target = new WebGLRenderTarget(width, height, {
      type: HalfFloatType,
      depthBuffer: false,
      minFilter: NearestFilter,
      magFilter: NearestFilter,
    });
    this.material = new ShaderMaterial({
      uniforms: { tDepth: { value: depthTexture } },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDepth;
        varying vec2 vUv;
        void main() {
          gl_FragColor = vec4(texture2D(tDepth, vUv).x, 0.0, 0.0, 1.0);
        }`,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.material);
  }

  get texture() {
    return this.target.texture;
  }

  override render(renderer: WebGLRenderer) {
    renderer.setRenderTarget(this.target);
    renderer.clear();
    this.quad.render(renderer);
  }

  override setSize(width: number, height: number) {
    this.target.setSize(width, height);
  }

  override dispose() {
    this.target.dispose();
    this.material.dispose();
    this.quad.dispose();
  }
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
  const depthCopy = new DepthCopyPass(sceneDepth, target.width, target.height);
  depthCopy.enabled = false;
  const bloom = new UnrealBloomPass(new Vector2(size.x, size.y), 0.22, 0.55, 0.88);
  const graded = createGradedOutput(COLOUR_LOOKS.lisboa);
  const output = graded.pass;
  const fxaa = new ShaderPass(FXAAShader);
  const bokeh = new ShaderPass(BokehShader, "tColor");
  bokeh.material.defines.DEPTH_PACKING = 0;
  bokeh.material.depthTest = false;
  bokeh.material.depthWrite = false;
  bokeh.enabled = false;
  const bokehUniforms = bokeh.uniforms as Record<string, { value: number | null | object }>;
  bokehUniforms.tDepth!.value = depthCopy.texture;
  bokehUniforms.focus!.value = 18;
  bokehUniforms.aperture!.value = 0;
  bokehUniforms.maxblur!.value = 0.012;
  const photoCamera = camera as Camera & { near: number; far: number };
  bokehUniforms.nearClip!.value = photoCamera.near;
  bokehUniforms.farClip!.value = photoCamera.far;
  let smaa: SMAAPass | undefined;
  const luminanceProbe = new LuminanceProbePass();
  const eyeAdaptation = createEyeAdaptation({ key: 0.32, initialExposure: 1.1 });
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(luminanceProbe);
  composer.addPass(depthCopy);
  composer.addPass(bokeh);
  composer.addPass(bloom);
  composer.addPass(output);
  composer.addPass(fxaa);

  let quality: GraphicsQuality = "balanced";
  let luminanceFrame = 0;
  let readingLuminance = false;
  let lastLuminanceAt = performance.now();
  let ao: GTAOPass | undefined;
  let pending = false;
  let disposed = false;
  let exposureOffset = 1;
  let colourLook: ColourLookName = "lisboa";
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
      composer.insertPass(ao, 2);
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
    setDepthOfField(settings: {
      enabled: boolean;
      focus: number;
      aperture: number;
      maxblur: number;
    }) {
      depthCopy.enabled = settings.enabled && settings.aperture > 0;
      bokeh.enabled = depthCopy.enabled;
      bokehUniforms.focus!.value = settings.focus;
      bokehUniforms.aperture!.value = settings.aperture;
      bokehUniforms.maxblur!.value = settings.maxblur;
    },
    setExposureOffset(next: number) {
      exposureOffset = Math.max(0.5, Math.min(1.5, next));
    },
    setColourLook(next: ColourLookName) {
      colourLook = next;
    },
    setQuality(next: GraphicsQuality) {
      quality = next;
      const cinematic = next === "cinematic" || next === "ultra";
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
      bokehUniforms.aspect!.value = width / Math.max(1, height);
      const ratio = renderer.getPixelRatio();
      composer.setPixelRatio(ratio);
      composer.setSize(width, height);
      fxaa.uniforms.resolution!.value.set(1 / (width * ratio), 1 / (height * ratio));
      resizeOcclusion();
      bloom.setSize(width * ratio * 0.65, height * ratio * 0.65);
    },
    /** `night` is 0 in daylight and 1 at full night; it lifts the lamp and window bloom. */
    render(night: number, wetness = 0) {
      bloom.enabled =
        quality === "cinematic" || quality === "ultra" || night > 0.05 || wetness > 0.25;
      bloom.strength = 0.16 + 0.3 * night + 0.1 * wetness;
      bloom.threshold = 0.9 - 0.18 * night;
      const look = COLOUR_LOOKS[colourLook];
      graded.setGrade({
        ...look,
        saturation: look.saturation - 0.08 * night - 0.07 * wetness,
      });
      graded.setTime(performance.now() / 1000);
      // Cinematic has an odd number of buffer swaps. Start each frame on
      // the target whose depth attachment is sampled by the AO pass.
      composer.readBuffer = composer.renderTarget2;
      composer.writeBuffer = composer.renderTarget1;
      // The environment owns the artistic base exposure. Eye adaptation is a
      // relative multiplier around the calibrated 1.1 starting point, applied
      // only while OutputPass samples the renderer state.
      const baseExposure = renderer.toneMappingExposure;
      const adaptation = Math.max(0.72, Math.min(1.22, eyeAdaptation.exposure / 1.1));
      renderer.toneMappingExposure = baseExposure * adaptation * exposureOffset;
      composer.render();
      renderer.toneMappingExposure = baseExposure;
      if (++luminanceFrame % 45 === 0 && !readingLuminance) {
        readingLuminance = true;
        const now = performance.now();
        const deltaSeconds = Math.min(0.25, Math.max(0.001, (now - lastLuminanceAt) / 1000));
        lastLuminanceAt = now;
        luminanceProbe
          .readLogAverage(renderer)
          .then((logAverage) => {
            const adapted = eyeAdaptation.sample(logAverage, deltaSeconds);
            renderer.toneMappingExposure = adapted.exposure;
          })
          .catch(() => eyeAdaptation.reset(renderer.toneMappingExposure))
          .finally(() => {
            readingLuminance = false;
          });
      }
    },
    dispose() {
      disposed = true;
      composer.dispose();
      ao?.dispose();
      bloom.dispose();
      luminanceProbe.dispose();
      depthCopy.dispose();
      bokeh.dispose();
      output.dispose();
      fxaa.dispose();
      smaa?.dispose();
    },
  };
}
