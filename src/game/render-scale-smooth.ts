import { SCALE_POLICY as PACING } from "./graphics-presets";

export function scenePixels(output: number, scale: number) {
  return Math.max(1, Math.round(output * scale));
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export function quantizeRenderScale(
  value: number,
  step: number = PACING.step,
  min: number = PACING.min,
  max: number = PACING.max,
) {
  return Number(clamp(Math.round(clamp(value, min, max) / step) * step, min, max).toFixed(4));
}

/** One allocation per scale change. Never resize composer targets every frame. */
export function createGpuScaleController(initialCeiling = 1) {
  let ceiling = quantizeRenderScale(initialCeiling);
  let scale = ceiling,
    over = 0,
    under = 0,
    settle = 0,
    windowMs = 0,
    frames = 0,
    late = 0,
    calm = 0;
  const clearWindow = () => {
    windowMs = frames = late = 0;
  };
  const change = (delta: number) => {
    scale = quantizeRenderScale(scale + delta, PACING.step, PACING.min, ceiling);
    over = under = 0;
    clearWindow();
    calm = 0;
    settle = PACING.settleMs;
  };
  return {
    get current() {
      return scale;
    },
    get relativeScale() {
      return scale / ceiling;
    },
    reset(maxScale = ceiling, initial = maxScale) {
      ceiling = quantizeRenderScale(maxScale);
      scale = quantizeRenderScale(initial, PACING.step, PACING.min, ceiling);
      over = under = settle = calm = 0;
      clearWindow();
    },
    sample(frameMs: number, gpuMs: number | null, budgetMs: number, paused = false) {
      if (paused || frameMs <= 0 || !Number.isFinite(frameMs) || budgetMs <= 0) return scale;
      const dt = Math.min(50, frameMs);
      const hasGpu = gpuMs !== null && gpuMs > 0 && Number.isFinite(gpuMs);
      if (hasGpu) {
        settle = calm = 0;
        clearWindow();
        const load = gpuMs / budgetMs;
        // A 5% increase costs up to 17.4% more pixels at the bottom of the range.
        over = load > PACING.overload ? over + dt : Math.max(0, over - 2 * dt);
        under = load < PACING.headroom && frameMs <= 17 ? under + dt : 0;
        if (over >= PACING.gpuDownMs || under >= PACING.gpuUpMs)
          change(over >= PACING.gpuDownMs ? -PACING.step : PACING.step);
        return scale;
      }
      over = under = 0;
      if (settle > 0) {
        settle -= frameMs;
        return scale;
      }
      windowMs += frameMs;
      frames++;
      if (frameMs > (1000 / 60) * PACING.lateFactor) late++;
      if (windowMs < PACING.windowMs) return scale;
      const share = late / frames;
      clearWindow();
      if (share >= PACING.downShare) {
        if (scale > PACING.min) change(-PACING.step);
        return scale;
      }
      calm = share <= PACING.calmShare ? calm + 1 : 0;
      if (calm >= PACING.calmWindows && scale < ceiling) change(PACING.step);
      return scale;
    },
  };
}
