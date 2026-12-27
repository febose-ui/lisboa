import { migrateGraphicsQuality } from "./graphics-presets";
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
 * the preset. The caller lowers the preset for the session on the first true.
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
