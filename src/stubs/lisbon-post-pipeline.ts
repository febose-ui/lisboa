import { scenePixels } from "../game/render-scale-smooth";
import { compileSceneTarget } from "../rendering/program-registry";
import { weightOcclusion } from "../rendering/indirect-occlusion";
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
import type { Camera, PerspectiveCamera, Scene, WebGLRenderer } from "three";
import { FXAAShader } from "three/examples/jsm/shaders/FXAAShader.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { FullScreenQuad, Pass } from "three/examples/jsm/postprocessing/Pass.js";
import type { GTAOPass } from "three/examples/jsm/postprocessing/GTAOPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import type { SMAAPass } from "three/examples/jsm/postprocessing/SMAAPass.js";
import { BloomPyramid } from "../rendering/bloom";
import { MotionBlurPass } from "../rendering/motion-blur";
import { DEPTH_OF_FIELD, DepthOfFieldPass } from "../rendering/depth-of-field";
import type { DepthOfFieldSettings } from "../rendering/depth-of-field";

import type { GraphicsQuality } from "./lisbon-post";
import { COLOUR_LOOKS, type ColourLookName } from "../game/colour-grade";
import type { AntiAliasingMode } from "../game/graphics-presets";
import { antiAliasingSpec, defaultAntiAliasingMode } from "../rendering/anti-aliasing";
import { createGradedOutput } from "../rendering/grade-output";
import { LuminanceProbePass } from "../rendering/luminance-probe";
import { createSharpenPass, sharpeningForRenderScale } from "../rendering/sharpen";
import { TemporalAntiAliasPass } from "../rendering/taa";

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
  // Keep the depth attachment owned by the scene target. On resize Three
  // must release its immutable storage alongside the MSAA colour buffer.
  composer.setPixelRatio(1);
  const depthCopy = new DepthCopyPass(sceneDepth, target.width, target.height);
  depthCopy.enabled = false;
  const graded = createGradedOutput(COLOUR_LOOKS.lisboa);
  const output = graded.pass;
  const fxaa = new ShaderPass(FXAAShader);
  const sharpen = createSharpenPass();
  sharpen.setStrength(0);
  const bokeh = new DepthOfFieldPass(depthCopy.texture, camera as PerspectiveCamera);
  let photoFocus: DepthOfFieldSettings & { enabled: boolean } = {
    enabled: false,
    focus: 18,
    aperture: 0,
    maxblur: 0.012,
  };
  let distantBlur = false;
  function syncDepthOfField() {
    const photo = photoFocus.enabled && photoFocus.aperture > 0;
    const settings = photo
      ? photoFocus
      : distantBlur
        ? { ...DEPTH_OF_FIELD.gameplay, farOnly: true }
        : undefined;
    depthCopy.enabled = settings !== undefined;
    bokeh.enabled = depthCopy.enabled;
    if (settings) bokeh.configure(settings);
  }
  let smaa: SMAAPass | undefined;
  const luminanceProbe = new LuminanceProbePass();
  graded.setExposureSource(luminanceProbe.exposure);
  const bloom = new BloomPyramid(luminanceProbe.exposure);
  const taa = new TemporalAntiAliasPass(camera as PerspectiveCamera, sceneDepth, scene);
  taa.enabled = false;
  class ScenePass extends RenderPass {
    override render(...args: Parameters<RenderPass["render"]>) {
      // Only the scene draw (and GTAO, which reads its depth) is jittered.
      // Later passes see the exact projection.
      taa.jitter();
      try {
        super.render(...args);
      } finally {
        taa.unjitter();
      }
      markSceneComplete(renderer);
    }
  }
  composer.addPass(new ScenePass(scene, camera));
  composer.addPass(timed("luminance", luminanceProbe));
  composer.addPass(timed("depth", depthCopy));
  // Shares the "aa" GPU budget: only one anti-aliasing resolve runs at a time.
  composer.addPass(timed("aa", taa));
  // Linear HDR after the resolve, so lamps streak with their full energy.
  const motionBlur = new MotionBlurPass(camera as PerspectiveCamera, sceneDepth);
  motionBlur.objectMotion = () => taa.motionTexture;
  composer.addPass(timed("motionBlur", motionBlur));
  composer.addPass(timed("dof", bokeh));
  composer.addPass(timed("bloom", bloom));
  composer.addPass(timed("grade", output));
  composer.addPass(timed("aa", fxaa));
  composer.addPass(timed("sharpen", sharpen.pass));

  let quality: GraphicsQuality = "medium";
  let antiAliasingMode: AntiAliasingMode = defaultAntiAliasingMode(quality);
  let antiAliasingOverridden = false;
  let lastFrameAt = performance.now();
  let ao: GTAOPass | undefined;
  let pending = false;
  let cinematicReady: Promise<void> | undefined;
  let disposed = false;
  let exposureOffset = 1;
  let renderScale = 1;
  const applySharpening = () =>
    sharpen.setStrength(
      sharpeningForRenderScale(renderScale) + (taa.enabled ? taa.sharpenBoost : 0),
    );
  taa.onTune = applySharpening;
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
        weightOcclusion(ao.blendMaterial, composer.renderTarget2.texture);
        ao.blendIntensity = 1.0;
        ao.enabled = GRAPHICS_PRESETS[quality].ambientOcclusion.mode !== "off";
        const occlusionRender = ao.render.bind(ao);
        ao.render = (...args) => {
          taa.repeatJitter();
          try {
            occlusionRender(...args);
          } finally {
            taa.unjitter();
          }
        };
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
    if (taa.enabled !== spec.temporal) taa.invalidate();
    taa.enabled = spec.temporal;
    applySharpening();
    if (
      (spec.smaa || GRAPHICS_PRESETS[quality].ambientOcclusion.mode !== "off") &&
      !pending &&
      (!smaa || !ao)
    )
      cinematicReady = loadCinematicPasses().catch((error: unknown) =>
        console.warn("Cinematic passes could not load", error),
      );
  }

  return {
    async warm() {
      await cinematicReady;
      if (!disposed) await compileSceneTarget(renderer, scene, camera, composer.renderTarget2);
    },
    setDepthOfField(settings: {
      enabled: boolean;
      focus: number;
      aperture: number;
      maxblur: number;
    }) {
      photoFocus = { ...settings };
      syncDepthOfField();
    },
    /** Gameplay option: a very subtle far-field blur, off by default. */
    setDistantBlur(enabled: boolean) {
      distantBlur = enabled;
      syncDepthOfField();
    },
    setExposureLock(value: boolean) {
      luminanceProbe.locked = value;
    },
    setExposureOffset(next: number) {
      exposureOffset = Math.max(0.5, Math.min(1.5, next));
    },
    setColourLook(next: ColourLookName, grain = false, vignette = true) {
      colourLook = next;
      graded.setLook(next, grain, vignette);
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
      taa.invalidate();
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
      renderScale = scale;
      applySharpening();
    },
    /** Drop temporal history, for example after a cut or a paused redraw. */
    invalidateHistory() {
      taa.invalidate();
      motionBlur.reset();
    },
    /** Shutter fraction of a 60 Hz frame (see motion-blur-math.ts); 0 is off. */
    setMotionBlur(strength: number) {
      const enabled = strength > 0;
      if (enabled && !motionBlur.enabled) motionBlur.reset();
      motionBlur.enabled = enabled;
      motionBlur.strength = strength;
    },
    setSize(width: number, height: number, sceneScale: number) {
      const pixels = renderer.getDrawingBufferSize(size);
      pixels.set(scenePixels(pixels.x, sceneScale), scenePixels(pixels.y, sceneScale));
      renderer.domElement.dataset.sceneWidth = String(pixels.x);
      renderer.domElement.dataset.sceneHeight = String(pixels.y);
      composer.setSize(pixels.x, pixels.y);
      fxaa.uniforms.resolution!.value.set(1 / pixels.x, 1 / pixels.y);
      sharpen.setSize(pixels.x, pixels.y);
      taa.setSize(pixels.x, pixels.y);
      motionBlur.setSize(pixels.x, pixels.y);
      bokeh.setSize(pixels.x, pixels.y);
      resizeOcclusion();
    },
    /** `night` is 0 in daylight and 1 at full night; it lifts the lamp and window bloom. */
    render(night: number, wetness = 0, compensation = 1) {
      bloom.enabled = GRAPHICS_PRESETS[quality].bloom;
      graded.setBloom(bloom.texture, bloom.enabled ? 0.045 + 0.16 * night + 0.04 * wetness : 0);
      const look = COLOUR_LOOKS[colourLook];
      const dynamicSaturation = look.saturation - 0.08 * night - 0.07 * wetness;
      graded.setDynamicSaturationScale(dynamicSaturation / Math.max(0.001, look.saturation));
      graded.setTime(performance.now() / 1000);
      composer.readBuffer = composer.renderTarget2;
      composer.writeBuffer = composer.renderTarget1;
      const now = performance.now();
      // Automatic exposure lives on the GPU (see LuminanceProbePass); the
      // CPU only supplies the frame clock and the user's offsets.
      luminanceProbe.step = (now - lastFrameAt) / 1000;
      motionBlur.frameSeconds = luminanceProbe.step;
      lastFrameAt = now;
      renderer.toneMappingExposure = compensation * Math.max(0.5, Math.min(1.5, exposureOffset));
      composer.render();
    },
    dispose() {
      disposed = true;
      composer.dispose();
      ao?.dispose();
      bloom.dispose();
      luminanceProbe.dispose();
      depthCopy.dispose();
      taa.dispose();
      motionBlur.dispose();
      bokeh.dispose();
      output.dispose();
      fxaa.dispose();
      sharpen.pass.dispose();
      sceneDepth.dispose();
      smaa?.dispose();
    },
  };
}
