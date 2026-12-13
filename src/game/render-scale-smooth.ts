/** Fine-grained adaptive resolution controller used by the visual overhaul. */
export interface SmoothRenderScaleOptions {
  readonly minScale?: number;
  readonly maxScale?: number;
  readonly step?: number;
  readonly downAfterMs?: number;
  readonly upAfterMs?: number;
  readonly rampPerSecond?: number;
}

export interface SmoothRenderScaleFrame {
  readonly target: number;
  readonly current: number;
  readonly changed: boolean;
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export function quantizeRenderScale(value: number, step = 0.05, min = 0.6, max = 1) {
  return Number(clamp(Math.round(clamp(value, min, max) / step) * step, min, max).toFixed(4));
}

export function createSmoothRenderScale(options: SmoothRenderScaleOptions = {}) {
  const min = options.minScale ?? 0.6;
  const max = options.maxScale ?? 1;
  const step = options.step ?? 0.05;
  const downAfterMs = options.downAfterMs ?? 520;
  const upAfterMs = options.upAfterMs ?? 4200;
  const rampPerSecond = options.rampPerSecond ?? 0.3;
  let target = max;
  let current = max;
  let slowMs = 0;
  let fastMs = 0;
  let manualHoldMs = 0;

  function quantize(value: number) {
    return quantizeRenderScale(value, step, min, max);
  }
  return {
    sample(frameMs: number, targetMs: number, paused = false): SmoothRenderScaleFrame {
      if (!Number.isFinite(frameMs) || frameMs <= 0 || paused)
        return { target, current, changed: false };
      const dt = Math.min(120, frameMs);
      if (manualHoldMs > 0) manualHoldMs -= dt;
      else if (frameMs > targetMs * 1.13) {
        slowMs += dt;
        fastMs = 0;
      } else if (frameMs < targetMs * 1.04) {
        fastMs += dt;
        slowMs = Math.max(0, slowMs - dt * 2);
      } else {
        slowMs = Math.max(0, slowMs - dt);
        fastMs = Math.max(0, fastMs - dt);
      }
      if (slowMs >= downAfterMs && target > min) {
        target = quantize(target - step);
        slowMs = 0;
        fastMs = 0;
      } else if (fastMs >= upAfterMs && target < max) {
        target = quantize(target + step);
        slowMs = 0;
        fastMs = 0;
      }
      const before = current;
      const maxDelta = (rampPerSecond * dt) / 1000;
      current += clamp(target - current, -maxDelta, maxDelta);
      if (Math.abs(current - target) < 0.001) current = target;
      return { target, current, changed: Math.abs(current - before) > 1e-5 };
    },
    setScale(value: number, holdMs = 2500) {
      target = quantize(value);
      current = target;
      manualHoldMs = holdMs;
      slowMs = 0;
      fastMs = 0;
    },
    reset() {
      target = max;
      current = max;
      slowMs = 0;
      fastMs = 0;
      manualHoldMs = 0;
    },
    get target() {
      return target;
    },
    get current() {
      return current;
    },
    get range() {
      return { min, max, step };
    },
  };
}

/** One allocation per scale change. Never resize composer targets every frame. */
export function createGpuScaleController() {
  let scale = 1,
    over = 0,
    under = 0;
  return {
    reset() {
      scale = 1;
      over = under = 0;
    },
    sample(frameMs: number, gpuMs: number | null, budgetMs: number, paused = false) {
      if (paused || frameMs <= 0 || !Number.isFinite(frameMs) || budgetMs <= 0) return scale;
      const dt = Math.min(50, frameMs);
      const hasGpu = gpuMs !== null && gpuMs > 0 && Number.isFinite(gpuMs);
      const load = hasGpu ? gpuMs / budgetMs : frameMs / (1000 / 60);
      // A 5% increase costs up to 17.4% more pixels at the bottom of the range.
      over = load > 1.06 ? over + dt : Math.max(0, over - 2 * dt);
      under = load < (hasGpu ? 0.79 : 1.02) && frameMs <= 17 ? under + dt : 0;
      if (over >= 180 || under >= 230) {
        scale = quantizeRenderScale(scale + (over >= 180 ? -0.05 : 0.05));
        over = under = 0;
      }
      return scale;
    },
  };
}
