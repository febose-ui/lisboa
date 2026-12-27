import { clamp, clamp01 } from "./random";

/**
 * Automatic gearbox map used by the engine voice.
 *
 * Speeds are metres per second. Adjacent gears overlap, so an upshift drops the
 * revs instead of pinning them, and the downshift points sit below the upshift
 * points so a car hovering on a boundary cannot shift back and forth.
 */
interface GearBand {
  readonly minSpeed: number;
  readonly maxSpeed: number;
  readonly upshiftAt: number;
  readonly downshiftAt: number;
}

export const ENGINE_GEARS: readonly GearBand[] = [
  { minSpeed: 0, maxSpeed: 12, upshiftAt: 12, downshiftAt: 0 },
  { minSpeed: 7.5, maxSpeed: 21, upshiftAt: 21, downshiftAt: 7 },
  { minSpeed: 15, maxSpeed: 33, upshiftAt: 33, downshiftAt: 14.5 },
  { minSpeed: 25, maxSpeed: 48, upshiftAt: 48, downshiftAt: 24 },
  { minSpeed: 38, maxSpeed: 67, upshiftAt: 67, downshiftAt: 37 },
  { minSpeed: 52, maxSpeed: 96, upshiftAt: 120, downshiftAt: 51 },
];

export interface EngineInput {
  /** Signed speed in metres per second. Negative is reverse. */
  readonly speedMps: number;
  /** Optional driver throttle in [0, 1]; falls back to measured acceleration. */
  readonly throttle?: number;
  readonly brake?: number;
  readonly handbrake?: boolean;
}

export interface EngineTelemetry {
  readonly speedMps: number;
  readonly speedKph: number;
  /** 1..6 forward, -1 reverse. */
  readonly gear: number;
  readonly rpm: number;
  /** Smoothed load in [0, 1]. */
  readonly load: number;
  readonly brake: number;
  /** True for the single update in which the gearbox changed gear. */
  readonly shifting: boolean;
  readonly redline: boolean;
}

export interface EngineModelOptions {
  readonly idleRpm?: number;
  readonly redlineRpm?: number;
  readonly smoothSeconds?: number;
}

const DEFAULTS = {
  idleRpm: 820,
  redlineRpm: 6500,
  smoothSeconds: 0.18,
} as const;

export class EngineModel {
  private readonly idleRpm: number;
  private readonly redlineRpm: number;
  private readonly smoothSeconds: number;
  private gear = 1;
  private load = 0;
  private previousSpeed = 0;
  private shifting = false;

  constructor(options: EngineModelOptions = {}) {
    this.idleRpm = options.idleRpm ?? DEFAULTS.idleRpm;
    this.redlineRpm = options.redlineRpm ?? DEFAULTS.redlineRpm;
    this.smoothSeconds = options.smoothSeconds ?? DEFAULTS.smoothSeconds;
  }

  reset(): void {
    this.gear = 1;
    this.load = 0;
    this.previousSpeed = 0;
    this.shifting = false;
  }

  update(input: EngineInput, deltaSeconds: number): EngineTelemetry {
    const speed = input.speedMps;
    const dt = clamp(deltaSeconds, 1 / 240, 0.25);
    const reverse = speed < -0.4;
    this.shifting = false;

    if (reverse) {
      this.gear = -1;
    } else {
      if (this.gear < 1) this.gear = 1;
      let gear = this.gear;
      let guard = 0;
      while (gear < ENGINE_GEARS.length && guard < 8) {
        const band = ENGINE_GEARS[gear - 1];
        if (!band || speed < band.upshiftAt) break;
        gear += 1;
        guard += 1;
      }
      guard = 0;
      while (gear > 1 && guard < 8) {
        const band = ENGINE_GEARS[gear - 1];
        if (!band || speed > band.downshiftAt) break;
        gear -= 1;
        guard += 1;
      }
      this.shifting = gear !== this.gear;
      this.gear = gear;
    }

    const throttle = input.throttle === undefined ? undefined : clamp01(input.throttle);
    const acceleration = (speed - this.previousSpeed) / dt;
    const target =
      throttle ??
      clamp01(
        Math.abs(acceleration) / 7 + (Math.abs(speed) > 0.2 ? 0.12 : 0) + (reverse ? 0.1 : 0),
      );
    this.load += (target - this.load) * (1 - Math.exp(-dt / this.smoothSeconds));
    this.previousSpeed = speed;

    const rpm = reverse ? this.reverseRpm(speed) : this.forwardRpm(speed);
    return {
      speedMps: speed,
      speedKph: speed * 3.6,
      gear: this.gear,
      rpm,
      load: clamp01(this.load),
      brake: clamp01(input.handbrake ? 1 : (input.brake ?? 0)),
      shifting: this.shifting,
      redline: rpm >= this.redlineRpm * 0.97,
    };
  }

  private forwardRpm(speed: number): number {
    const band = ENGINE_GEARS[Math.max(0, this.gear - 1)];
    if (!band) return this.idleRpm;
    const span = band.maxSpeed - band.minSpeed;
    const normalized = span <= 0 ? 0 : clamp01((Math.abs(speed) - band.minSpeed) / span);
    const revs = this.idleRpm + normalized * (this.redlineRpm - this.idleRpm);
    return clamp(revs + this.load * 160, this.idleRpm, this.redlineRpm + 150);
  }

  private reverseRpm(speed: number): number {
    const normalized = clamp01(Math.abs(speed) / 9);
    return clamp(
      this.idleRpm + normalized * (this.redlineRpm * 0.55 - this.idleRpm) + this.load * 120,
      this.idleRpm,
      this.redlineRpm,
    );
  }
}

/**
 * Throttle for the engine voice from a signed pedal. Braking against the
 * direction of travel is not acceleration, so it must not rev the engine.
 */
export function pedalLoad(pedal: number, speedMps: number): number {
  return pedal * speedMps < -0.05 && Math.abs(speedMps) > 0.5 ? 0 : clamp01(Math.abs(pedal));
}

/** Deterministic, allocation-free telemetry for a stationary idle car. */
export function idleEngineTelemetry(): EngineTelemetry {
  return {
    speedMps: 0,
    speedKph: 0,
    gear: 1,
    rpm: DEFAULTS.idleRpm,
    load: 0,
    brake: 0,
    shifting: false,
    redline: false,
  };
}
