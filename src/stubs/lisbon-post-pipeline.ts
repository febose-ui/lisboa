import { GRAPHICS_PRESETS } from "../game/graphics-presets";
import { renderProfile } from "../rendering/render-profile";
import { markSceneComplete } from "../rendering/frame-counts";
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
import type { AntiAliasingMode } from "../game/graphics-presets";
import { createEyeAdaptation } from "../game/eye-adaptation";
import { antiAliasingSpec, defaultAntiAliasingMode } from "../rendering/anti-aliasing";
import { createGradedOutput } from "../rendering/grade-output";
import { LuminanceProbePass } from "../rendering/luminance-probe";
import { createSharpenPass, sharpeningForRenderScale } from "../rendering/sharpen";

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
  const profile = renderProfile(renderer);
  const timed = (name: string, pass: Pass) => profile?.pass(name, pass) ?? pass;
  const size = renderer.getSize(new Vector2());
  const target = new WebGLRenderTarget(Math.max(1, size.x), Math.max(1, size.y), {
    type: HalfFloatType,
  });
  const composer = new EffectComposer(renderer, target);
  // GTAO reconstructs normals from the depth of the actual rendered poses.
  // This avoids drawing every tile and all instances a second time with a
  // normal override that cannot reproduce custom vertex animation.
  const sceneDepth = new DepthTexture(target.width, target.height);
  sceneDepth.name = `camera-depth`;
  composer.renderTarget2.depthTexture = sceneDepth;
  (sceneDepth as DepthTexture & { renderTarget: unknown }).renderTarget = null;
  const depthCopy = new DepthCopyPass(sceneDepth, target.width, target.height);
  depthCopy.enabled = false;
  const bloom = new UnrealBloomPass(new Vector2(size.x, size.y), 0.22, 0.55, 0.88);
  const graded = createGradedOutput(COLOUR_LOOKS.lisboa);
  const output = graded.pass;
  const fxaa = new ShaderPass(FXAAShader);
  const sharpen = createSharpenPass();
  sharpen.setStrength(0);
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
  class ScenePass extends RenderPass {
    override render(...args: Parameters<RenderPass["render"]>) {
      super.render(...args);
      markSceneComplete(renderer);
    }
  }
  composer.addPass(new ScenePass(scene, camera));
  composer.addPass(timed("luminance", luminanceProbe));
  composer.addPass(timed("depth", depthCopy));
  composer.addPass(timed("dof", bokeh));
  composer.addPass(timed("bloom", bloom));
  composer.addPass(timed("grade", output));
  composer.addPass(timed("aa", fxaa));
  composer.addPass(timed("sharpen", sharpen.pass));

  let quality: GraphicsQuality = "medium";
  let antiAliasingMode: AntiAliasingMode = defaultAntiAliasingMode(quality);
  let antiAliasingOverridden = false;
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
      if (!ao) {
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
        ao.enabled = GRAPHICS_PRESETS[quality].ambientOcclusion.mode !== "off";
        composer.insertPass(timed("ao", ao), 2);
        resizeOcclusion();
      }
      if (!smaa) {
        smaa = new SMAAPass();
        smaa.enabled = antiAliasingSpec(antiAliasingMode).smaa;
        composer.insertPass(timed("aa", smaa), composer.passes.indexOf(output));
      }
      syncAntiAliasing();
    } finally {
      pending = false;
    }
  }

  function resizeOcclusion() {
    // The denoised lighting term is low frequency. Keep full resolution for
    // scene colour, depth, silhouettes and morphological edge detection.
    const { width, height } = composer.renderTarget2;
    const scale = GRAPHICS_PRESETS[quality].ambientOcclusion.resolution;
    ao?.setSize(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
  }

  function syncAntiAliasing() {
    const spec = antiAliasingSpec(antiAliasingMode);
    const sceneTarget = composer.renderTarget2;
    if (sceneTarget.samples !== spec.samples) {
      sceneTarget.samples = spec.samples;
      sceneTarget.dispose();
    }
    if (smaa) smaa.enabled = spec.smaa;
    fxaa.enabled = spec.fxaa || (spec.smaa && !smaa);
    if (
      (spec.smaa || GRAPHICS_PRESETS[quality].ambientOcclusion.mode !== "off") &&
      !pending &&
      (!smaa || !ao)
    )
      void loadCinematicPasses().catch((error: unknown) =>
        console.warn("Cinematic passes could not load", error),
      );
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
      graded.setLook(next);
    },
    setQuality(next: GraphicsQuality) {
      quality = next;
      if (!antiAliasingOverridden) antiAliasingMode = defaultAntiAliasingMode(next);
      const cinematic = GRAPHICS_PRESETS[next].hdr;
      const display = composer.renderTarget1;
      const type = cinematic ? HalfFloatType : UnsignedByteType;
      if (display.texture.type !== type) {
        display.dispose();
        display.texture.type = type;
        display.depthBuffer = cinematic;
      }
      composer.writeBuffer = display;
      composer.readBuffer = composer.renderTarget2;
      if (ao) {
        ao.enabled = GRAPHICS_PRESETS[next].ambientOcclusion.mode !== "off";
        resizeOcclusion();
      }
      syncAntiAliasing();
    },
    setAntiAliasing(next?: AntiAliasingMode) {
      antiAliasingOverridden = next !== undefined;
      antiAliasingMode = next ?? defaultAntiAliasingMode(quality);
      syncAntiAliasing();
    },
    setRenderScale(scale: number) {
      sharpen.setStrength(sharpeningForRenderScale(scale));
    },
    setSize(width: number, height: number) {
      bokehUniforms.aspect!.value = width / Math.max(1, height);
      const ratio = renderer.getPixelRatio();
      composer.setPixelRatio(ratio);
      composer.setSize(width, height);
      fxaa.uniforms.resolution!.value.set(1 / (width * ratio), 1 / (height * ratio));
      sharpen.setSize(width * ratio, height * ratio);
      resizeOcclusion();
      bloom.setSize(width * ratio * 0.65, height * ratio * 0.65);
    },
    /** `night` is 0 in daylight and 1 at full night; it lifts the lamp and window bloom. */
    render(night: number, wetness = 0) {
      bloom.enabled = GRAPHICS_PRESETS[quality].bloom;
      bloom.strength = 0.16 + 0.3 * night + 0.1 * wetness;
      bloom.threshold = 0.9 - 0.18 * night;
      const look = COLOUR_LOOKS[colourLook];
      const dynamicSaturation = look.saturation - 0.08 * night - 0.07 * wetness;
      graded.setDynamicSaturationScale(dynamicSaturation / Math.max(0.001, look.saturation));
      graded.setTime(performance.now() / 1000);
      composer.readBuffer = composer.renderTarget2;
      composer.writeBuffer = composer.renderTarget1;
      const baseExposure = renderer.toneMappingExposure;
      const adaptationMin = night > 0.45 ? 0.62 : 0.78;
      const adaptationMax = night > 0.45 ? 1.32 : 1.16;
      const adaptation = Math.max(
        adaptationMin,
        Math.min(adaptationMax, eyeAdaptation.exposure / 1.1),
      );
      renderer.toneMappingExposure = baseExposure * adaptation * exposureOffset;
      // Only a sampled frame needs the full log-luminance reduction chain.
      luminanceProbe.enabled = ++luminanceFrame % 15 === 0 && !readingLuminance;
      try {
        composer.render();
      } finally {
        renderer.toneMappingExposure = baseExposure;
      }
      if (luminanceProbe.enabled) {
        readingLuminance = true;
        const now = performance.now();
        const deltaSeconds = Math.min(1, Math.max(0.001, (now - lastLuminanceAt) / 1000));
        lastLuminanceAt = now;
        luminanceProbe
          .readLogAverage(renderer)
          .then((logAverage) => {
            eyeAdaptation.sample(logAverage, deltaSeconds);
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
      sharpen.pass.dispose();
      sceneDepth.dispose();
      smaa?.dispose();
    },
  };
}
