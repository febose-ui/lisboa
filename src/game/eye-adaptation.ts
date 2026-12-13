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

/** Shared constants for the scene meter. The GPU adaptation pass in
 * `rendering/luminance-probe.ts` is generated from these, so the CPU model
 * below stays the executable reference for what the shader does. */
export const SCENE_METER = {
  /** Log of the scene key that maps to 0 EV. */
  keyLog: Math.log(0.32),
  minEv: -0.45,
  maxEv: 0.38,
  /** Seconds to open up toward a darker scene. */
  openingSeconds: 1.5,
  /** Seconds to close down toward a brighter scene. */
  closingSeconds: 0.6,
  /** Longest step one update integrates, so a stall cannot snap exposure. */
  maxStepSeconds: 0.1,
} as const;

/** One exponential adaptation step from `ev` toward the metered target. */
export function adaptSceneEv(ev: number, logLuminance: number, seconds: number) {
  const target = clamp(
    (SCENE_METER.keyLog - logLuminance) / Math.LN2,
    SCENE_METER.minEv,
    SCENE_METER.maxEv,
  );
  const tau = target > ev ? SCENE_METER.openingSeconds : SCENE_METER.closingSeconds;
  return ev + (target - ev) * -Math.expm1(-clamp(seconds, 0, SCENE_METER.maxStepSeconds) / tau);
}

/** One meter for every post pass. The asynchronous read supplies a target,
 * while the rendered frame clock drives continuous EV adaptation. */
export function createSceneMeter() {
  let logLuminance = SCENE_METER.keyLog;
  let ev = 0;
  let locked = false;
  let output = 1;
  return {
    lock(value: boolean) {
      locked = value;
    },
    get locked() {
      return locked;
    },
    measure(value: number) {
      if (!locked && Number.isFinite(value)) logLuminance = value;
    },
    update(seconds: number, compensation: number, brightness: number) {
      if (locked) return output;
      ev = adaptSceneEv(ev, logLuminance, seconds);
      output = 2 ** ev * compensation * clamp(brightness, 0.5, 1.5);
      return output;
    },
  };
}
