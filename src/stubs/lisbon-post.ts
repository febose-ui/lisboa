import { beginRenderFrame } from "../rendering/frame-counts";
import type { Camera, Scene, WebGLRenderer } from "three";
import type { ColourLookName } from "../game/colour-grade";
import type { AntiAliasingMode } from "../game/graphics-presets";
import type { createPostPipeline } from "./lisbon-post-pipeline";

export type GraphicsQuality = "ultra" | "cinematic" | "balanced" | "fast";

const GRAPHICS_QUALITIES: readonly GraphicsQuality[] = ["ultra", "cinematic", "balanced", "fast"];

export function parseGraphicsQuality(
  value: string | null | undefined,
): GraphicsQuality | undefined {
  return GRAPHICS_QUALITIES.find((quality) => quality === value);
}

const PIXEL_BUDGET = {
  fast: 1920 * 1080,
  balanced: 4_000_000,
  cinematic: Infinity,
  ultra: Infinity,
};
const MAX_DPR = { fast: 1.25, balanced: 1.5, cinematic: 2, ultra: 2 };
const SOFTWARE_PIXEL_BUDGET = 960 * 540;

/** Limit the 3D framebuffer independently of the page's full-resolution UI. */
export function renderPixelRatio(
  quality: GraphicsQuality,
  width: number,
  height: number,
  deviceRatio: number,
  software: boolean,
) {
  const budget = software ? SOFTWARE_PIXEL_BUDGET : PIXEL_BUDGET[quality];
  const budgetRatio = Math.sqrt(budget / Math.max(1, width * height));
  return Math.min(deviceRatio, software ? 0.75 : MAX_DPR[quality], budgetRatio);
}

/** Every hardware preset uses the post pipeline for at least FXAA. Fast keeps
 * the expensive HDR/GTAO/SMAA features off inside the pipeline instead of
 * accepting visibly crawling edges. */
export function createLisbonPost(
  renderer: WebGLRenderer,
  scene: Scene,
  camera: Camera,
  initial: GraphicsQuality,
) {
  let quality = initial;
  let width = 1;
  let height = 1;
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
  let colourLook: ColourLookName = "lisboa";
  let currentRenderScale = 1;
  let antiAliasing: "auto" | AntiAliasingMode = "auto";

  function configure() {
    pipeline?.setQuality(quality);
    pipeline?.setSize(width, height);
    if (pipeline || disposed) return;
    loading ??= import("./lisbon-post-pipeline")
      .then(({ createPostPipeline }) => {
        if (disposed) return;
        pipeline = createPostPipeline(renderer, scene, camera);
        pipeline.setDepthOfField(depthOfField);
        pipeline.setExposureOffset(exposureOffset);
        pipeline.setColourLook(colourLook);
        pipeline.setRenderScale(currentRenderScale);
        pipeline.setAntiAliasing(antiAliasing === "auto" ? undefined : antiAliasing);
        configure();
      })
      .catch((error: unknown) => console.warn("Graphics passes could not load", error))
      .finally(() => {
        loading = undefined;
      });
  }
  configure();

  return {
    get quality() {
      return quality;
    },
    setQuality(next: GraphicsQuality) {
      if (quality === next) return;
      quality = next;
      configure();
    },
    setDepthOfField(next: Partial<typeof depthOfField>) {
      depthOfField = { ...depthOfField, ...next };
      pipeline?.setDepthOfField(depthOfField);
    },
    get depthOfField() {
      return { ...depthOfField };
    },
    setExposureOffset(next: number) {
      exposureOffset = Math.max(0.5, Math.min(1.5, next));
      pipeline?.setExposureOffset(exposureOffset);
    },
    setColourLook(next: ColourLookName) {
      colourLook = next;
      pipeline?.setColourLook(next);
    },
    setRenderScale(next: number) {
      currentRenderScale = Math.max(0.5, Math.min(1.5, next));
      pipeline?.setRenderScale(currentRenderScale);
    },
    setAntiAliasing(next: "auto" | AntiAliasingMode) {
      antiAliasing = next;
      pipeline?.setAntiAliasing(next === "auto" ? undefined : next);
    },
    setSize(nextWidth: number, nextHeight: number) {
      width = nextWidth;
      height = nextHeight;
      pipeline?.setSize(width, height);
    },
    /** Recreate composer targets after WebGL restores the underlying context. */
    contextRestored() {
      if (disposed) return;
      pipeline?.dispose();
      pipeline = undefined;
      loading = undefined;
      configure();
    },
    render(night: number, wetness: number) {
      beginRenderFrame(renderer);
      if (!pipeline) renderer.render(scene, camera);
      else pipeline.render(night, wetness);
    },
    dispose() {
      disposed = true;
      pipeline?.dispose();
    },
  };
}
