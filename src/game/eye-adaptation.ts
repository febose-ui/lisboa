/** Automatic exposure state and smoothing rules for HDR eye adaptation. */
export interface EyeAdaptationOptions {
  readonly minExposure?: number;
  readonly maxExposure?: number;
  readonly initialExposure?: number;
  /** Seconds to adapt toward darker scenes (opening the exposure). */
  readonly darkeningSeconds?: number;
  /** Seconds to adapt toward brighter scenes (closing the exposure). */
  readonly brighteningSeconds?: number;
  /** Key of the log-average scene luminance mapped to the initial exposure. */
  readonly key?: number;
}

export interface EyeAdaptationSample {
  readonly exposure: number;
  readonly targetExposure: number;
  readonly logAverageLuminance: number;
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

/** Exposure follows a smoothed inverse of log average luminance. */
export function targetExposure(
  logAverageLuminance: number,
  key = 0.18,
  minExposure = 0.35,
  maxExposure = 2.6,
) {
  if (!Number.isFinite(logAverageLuminance)) return 1;
  const sceneKey = Math.exp(logAverageLuminance);
  return clamp(key / Math.max(sceneKey, 1e-5), minExposure, maxExposure);
}

export function createEyeAdaptation(options: EyeAdaptationOptions = {}) {
  const minExposure = options.minExposure ?? 0.35;
  const maxExposure = options.maxExposure ?? 2.6;
  const darkeningSeconds = Math.max(0.05, options.darkeningSeconds ?? 0.8);
  const brighteningSeconds = Math.max(0.05, options.brighteningSeconds ?? 1.8);
  const key = options.key ?? 0.18;
  let exposure = clamp(options.initialExposure ?? 1.1, minExposure, maxExposure);
  return {
    sample(logAverageLuminance: number, deltaSeconds: number): EyeAdaptationSample {
      const target = targetExposure(logAverageLuminance, key, minExposure, maxExposure);
      const seconds = target > exposure ? darkeningSeconds : brighteningSeconds;
      const blend = 1 - Math.exp(-Math.max(0, deltaSeconds) / seconds);
      exposure += (target - exposure) * blend;
      exposure = clamp(exposure, minExposure, maxExposure);
      return { exposure, targetExposure: target, logAverageLuminance };
    },
    reset(nextExposure = 1.1) {
      exposure = clamp(nextExposure, minExposure, maxExposure);
    },
    get exposure() {
      return exposure;
    },
    get range() {
      return { minExposure, maxExposure, darkeningSeconds, brighteningSeconds, key };
    },
  };
}
