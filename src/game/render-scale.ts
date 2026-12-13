import { migrateGraphicsQuality } from "./graphics-presets";
const LEVELS = [1, 0.9, 0.8, 0.7] as const;

/** Resize only after sustained pressure or sustained headroom. */
export function createRenderScale() {
  let level = 0;
  let slowMs = 0;
  let fastMs = 0;
  let settleMs = 0;

  function clearSamples() {
    slowMs = 0;
    fastMs = 0;
    settleMs = 0;
  }
  return {
    reset() {
      level = 0;
      clearSamples();
    },
    sample(frameMs: number, targetMs: number): number | undefined {
      if (frameMs <= 0 || !Number.isFinite(frameMs)) return;
      const dt = Math.min(120, frameMs);
      if (settleMs > 0) {
        settleMs -= dt;
        return;
      }
      slowMs = frameMs > targetMs * 1.22 ? slowMs + dt : Math.max(0, slowMs - 2 * dt);
      fastMs = frameMs < targetMs * 1.07 ? fastMs + dt : Math.max(0, fastMs - 3 * dt);
      if (slowMs >= 800 && level < LEVELS.length - 1) level++;
      else if (fastMs >= 5800 && level > 0) level--;
      else return;
      clearSamples();
      settleMs = 900;
      return LEVELS[level];
    },
  };
}

/** A session recommendation is weaker than a URL or saved user choice. */
export function automaticQuality(software: boolean, recommendation: string | null) {
  const preset = migrateGraphicsQuality(recommendation);
  if (software || preset === "low") return "low";
  if (preset === "medium") return "medium";
  return "high";
}

/**
 * Give dynamic resolution the first chance to recover. A few late frames
 * during streaming, switching tabs or opening the map should never change
 * the preset. The caller latches Fast for the session on the first true.
 */
export function createQualityPicker() {
  let pressure = 0;
  return (ms: number, scale: number) => {
    if (scale > 0.8 || !Number.isFinite(ms) || ms <= 0 || ms > 250) {
      pressure = 0;
      return false;
    }
    const dt = Math.min(ms, 80);
    pressure = Math.max(0, pressure + (ms > 24 ? dt : -2 * dt));
    return pressure >= 2400;
  };
}
