import { riverReflection } from "../rendering/river-reflection";
import { GpuTimer } from "../rendering/gpu-timer";
import { GRAPHICS_PRESETS, SOFTWARE_PIXEL_BUDGET, SOFTWARE_DPR } from "../game/graphics-presets";
import { renderProfile } from "../rendering/render-profile";
import { beginRenderFrame } from "../rendering/frame-counts";
import { motionBlurStrength } from "../rendering/motion-blur-math";
import type { Camera, Scene, WebGLRenderer } from "three";
import type { ColourLookName } from "../game/colour-grade";
import type { AntiAliasingMode } from "../game/graphics-presets";
import type { createPostPipeline } from "./lisbon-post-pipeline";

export type GraphicsQuality = import("../game/graphics-presets").ResolvedPreset;

export { migrateGraphicsQuality as parseGraphicsQuality } from "../game/graphics-presets";

/** Limit the 3D framebuffer independently of the page's full-resolution UI. */
export function renderPixelRatio(
  quality: GraphicsQuality,
  width: number,
  height: number,
  deviceRatio: number,
  software: boolean,
) {
  const budget = software ? SOFTWARE_PIXEL_BUDGET : GRAPHICS_PRESETS[quality].pixelBudget;
  const budgetRatio = Math.sqrt(budget / Math.max(1, width * height));
  const softwareRatio = quality === "low" ? 0.45 : SOFTWARE_DPR;
  return Math.min(
    deviceRatio,
    software ? softwareRatio : GRAPHICS_PRESETS[quality].maxDevicePixelRatio,
    budgetRatio,
  );
}

/** Every hardware preset uses the post pipeline for at least FXAA. Fast keeps
 * the expensive HDR/GTAO/SMAA features off inside the pipeline instead of
 * accepting visibly crawling edges. */
export function createLisbonPost(
  renderer: WebGLRenderer,
  scene: Scene,
  camera: Camera,
  initial: GraphicsQuality,
  env?: import("../world/env/environment").TagusEnvironment,
  frozen?: () => boolean,
) {
  const profile = renderProfile(renderer);
  const river = env
    ? riverReflection(renderer, scene, camera as import("three").PerspectiveCamera, env, profile)
    : undefined;
  const timer = profile
    ? undefined
    : new GpuTimer(renderer.getContext() as WebGL2RenderingContext, 16, 8);
  let frame = 0;
  let quality = initial;
  let width = 1;
  let height = 1;
  let sceneScale = 1;
  let pipeline: ReturnType<typeof createPostPipeline> | undefined;
  let loading: Promise<void> | undefined;
  let disposed = false;
  let depthOfField = {
    enabled: false,
    focus: 18,
    aperture: 0,
    maxblur: 0.012,
  };
  let exposureOffset = 1;
  let filmGrain = false,
    useVignette = true;
  let colourLook: ColourLookName = "lisboa";
  let currentRenderScale = 1;
  let antiAliasing: "auto" | AntiAliasingMode = "auto";
  let motionBlurOption = { enabled: true, reducedMotion: false };
  let driving = false;
  let distantBlur = false;
  const motionBlur = () =>
    motionBlurStrength({
      ...motionBlurOption,
      driving,
      presetStrength: GRAPHICS_PRESETS[quality].motionBlur,
    });

  function configure() {
    pipeline?.setQuality(quality);
    pipeline?.setSize(width, height, sceneScale);
    if (pipeline || disposed) return;
    loading ??= import("./lisbon-post-pipeline")
      .then(({ createPostPipeline }) => {
        if (disposed) return;
        pipeline = createPostPipeline(renderer, scene, camera);
        pipeline.setDepthOfField(depthOfField);
        pipeline.setExposureOffset(exposureOffset);
        pipeline.setColourLook(colourLook, filmGrain, useVignette);
        pipeline.setRenderScale(currentRenderScale);
        pipeline.setAntiAliasing(antiAliasing === "auto" ? undefined : antiAliasing);
        pipeline.setMotionBlur(motionBlur());
        pipeline.setDistantBlur(distantBlur);
        configure();
      })
      .catch((error: unknown) => console.warn("Graphics passes could not load", error))
      .finally(() => {
        loading = undefined;
      });
  }
  configure();

  return {
    async warm() {
      await loading;
      if (pipeline) await pipeline.warm();
      else if (!disposed) await renderer.compileAsync(scene, camera);
    },
    get profilingStall() {
      return profile?.profilingStall ?? false;
    },
    get gpuMs() {
      return (profile?.gpu ?? timer)?.budgetFrameMs() ?? null;
    },
    get quality() {
      return quality;
    },
    setQuality(next: GraphicsQuality) {
      if (quality === next) return;
      quality = next;
      (profile?.gpu ?? timer)?.reset();
      configure();
      pipeline?.setMotionBlur(motionBlur());
    },
    setDepthOfField(next: Partial<typeof depthOfField>) {
      depthOfField = { ...depthOfField, ...next };
      pipeline?.setDepthOfField(depthOfField);
    },
    get depthOfField() {
      return { ...depthOfField };
    },
    setExposureLock(value: boolean) {
      pipeline?.setExposureLock(value);
    },
    setExposureOffset(next: number) {
      exposureOffset = Math.max(0.5, Math.min(1.5, next));
      pipeline?.setExposureOffset(exposureOffset);
    },
    setColourLook(next: ColourLookName, grain = false, vignette = true) {
      colourLook = next;
      filmGrain = grain;
      useVignette = vignette;
      pipeline?.setColourLook(next, grain, vignette);
    },
    setRenderScale(next: number) {
      currentRenderScale = Math.max(0.5, Math.min(1.5, next));
      pipeline?.setRenderScale(currentRenderScale);
    },
    /** Settings toggle and reduced motion (Settings or the OS preference). */
    setMotionBlurOption(next: { enabled: boolean; reducedMotion: boolean }) {
      motionBlurOption = { ...next };
      pipeline?.setMotionBlur(motionBlur());
    },
    /** Settings: subtle far-field depth of field during play. */
    setDistantBlur(next: boolean) {
      distantBlur = next;
      pipeline?.setDistantBlur(next);
    },
    /** Motion blur applies only while the player drives. */
    setDriving(next: boolean) {
      if (driving === next) return;
      driving = next;
      pipeline?.setMotionBlur(motionBlur());
    },
    setAntiAliasing(next: "auto" | AntiAliasingMode) {
      antiAliasing = next;
      pipeline?.setAntiAliasing(next === "auto" ? undefined : next);
    },
    setSize(nextWidth: number, nextHeight: number, scale = 1) {
      sceneScale = scale;
      width = nextWidth;
      height = nextHeight;
      pipeline?.setSize(width, height, sceneScale);
    },
    /** Recreate composer targets after WebGL restores the underlying context. */
    contextRestored() {
      if (disposed) return;
      pipeline?.dispose();
      pipeline = undefined;
      loading = undefined;
      configure();
    },
    render(
      state?: Pick<
        import("../world/env/environment").EnvironmentState,
        "night" | "wetness" | "exposure"
      >,
      sample = true,
    ) {
      const probe = sample && timer?.supported && ++frame % 5 === 0 ? timer : undefined;
      probe?.beginFrame(true);
      probe?.switchTo("frame");
      beginRenderFrame(renderer);
      profile?.begin();
      try {
        const preset = GRAPHICS_PRESETS[quality];
        river?.render(
          preset.reflections === "planar",
          preset.planarReflectionHz,
          frozen?.() === true,
        );
        if (!pipeline) renderer.render(scene, camera);
        else pipeline.render(state?.night ?? 0, state?.wetness ?? 0, state?.exposure ?? 1);
      } finally {
        profile?.end();
        probe?.endFrame();
      }
    },
    dispose() {
      river?.dispose();
      timer?.dispose();
      disposed = true;
      pipeline?.dispose();
    },
  };
}
