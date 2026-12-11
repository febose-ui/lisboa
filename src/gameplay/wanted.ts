/**
 * Fictional wanted heat and pursuit progression. This is a game simulation only: it tracks a
 * stylized heat value, star level and a pursuit flag so the HUD, radio and traffic response can
 * react. It contains no real policing data and models no real person or agency.
 */

export const MAX_WANTED_LEVEL = 5;

export type CrimeSeverity = "minor" | "standard" | "serious" | "major";

const CRIME_HEAT: Readonly<Record<CrimeSeverity, number>> = {
  minor: 0.08,
  standard: 0.22,
  serious: 0.45,
  major: 0.7,
};

export interface WantedSave {
  /** Normalized heat from 0 to 1. */
  readonly heat: number;
  /** Seconds since the last reported crime; drives the cool-off timer. */
  readonly secondsSinceCrime: number;
  /** Number of crimes reported in this run, regardless of whether heat was already full. */
  readonly incidents: number;
}

export interface WantedState extends WantedSave {
  /** Integer star level from 0 to 5, derived from heat. */
  readonly level: number;
  /** True while heat is above zero. */
  readonly pursuit: boolean;
  /** True once the cool-off timer elapsed and heat is decaying. */
  readonly evading: boolean;
}

export interface WantedOptions {
  /** Heat lost per second once the cool-off timer has elapsed. */
  readonly decayPerSecond?: number;
  /** Seconds without a crime before heat starts decaying. */
  readonly cooloffSeconds?: number;
  readonly initial?: WantedSave;
}

/** Per-step adjustments, for example from the district the chase is in. */
export interface WantedStepTuning {
  /** Multiplier on the decay rate. */
  readonly decay?: number;
  /** Multiplier on the seconds unseen before heat decays. */
  readonly cooloff?: number;
}

export interface WantedSystem {
  readonly state: WantedState;
  report(severity: CrimeSeverity | number): WantedState;
  step(deltaSeconds: number, observed?: boolean, tuning?: WantedStepTuning): WantedState;
  clear(): WantedState;
  restore(save: WantedSave): void;
  save(): WantedSave;
}

export function wantedLevelForHeat(heat: number): number {
  if (!Number.isFinite(heat) || heat <= 0) return 0;
  return Math.min(MAX_WANTED_LEVEL, Math.ceil(Math.min(heat, 1) * MAX_WANTED_LEVEL - 1e-9));
}

function clampHeat(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function derive(save: WantedSave, evading: boolean): WantedState {
  const heat = clampHeat(save.heat);
  const pursuit = heat > 0;
  return {
    heat,
    secondsSinceCrime: Math.max(0, save.secondsSinceCrime),
    incidents: Math.max(0, Math.floor(save.incidents)),
    level: wantedLevelForHeat(heat),
    pursuit,
    evading: pursuit && evading,
  };
}

export function createWantedSystem(options: WantedOptions = {}): WantedSystem {
  const decayPerSecond = options.decayPerSecond ?? 0.05;
  const cooloffSeconds = options.cooloffSeconds ?? 6;
  let save: WantedSave = {
    heat: clampHeat(options.initial?.heat ?? 0),
    secondsSinceCrime: Math.max(0, options.initial?.secondsSinceCrime ?? 0),
    incidents: Math.max(0, Math.floor(options.initial?.incidents ?? 0)),
  };
  let unseenSeconds = save.secondsSinceCrime;
  let cooloff = cooloffSeconds;
  let state = derive(save, unseenSeconds >= cooloff);

  function update(next: WantedSave): WantedState {
    save = {
      heat: clampHeat(next.heat),
      secondsSinceCrime: Math.max(0, next.secondsSinceCrime),
      incidents: Math.max(0, Math.floor(next.incidents)),
    };
    state = derive(save, unseenSeconds >= cooloff);
    return state;
  }

  return {
    get state() {
      return state;
    },
    report(severity) {
      const amount = typeof severity === "number" ? clampHeat(severity) : CRIME_HEAT[severity];
      if (!Number.isFinite(amount) || amount <= 0) return state;
      unseenSeconds = 0;
      return update({
        heat: save.heat + amount,
        secondsSinceCrime: 0,
        incidents: save.incidents + 1,
      });
    },
    step(deltaSeconds, observed = false, tuning) {
      if (!Number.isFinite(deltaSeconds) || deltaSeconds <= 0) return state;
      const secondsSinceCrime = save.secondsSinceCrime + deltaSeconds;
      unseenSeconds = observed ? 0 : unseenSeconds + deltaSeconds;
      const scale = tuning?.cooloff;
      cooloff =
        cooloffSeconds * (scale !== undefined && Number.isFinite(scale) && scale >= 0 ? scale : 1);
      const tunedDecay = tuning?.decay;
      const decay =
        decayPerSecond *
        (tunedDecay !== undefined && Number.isFinite(tunedDecay) && tunedDecay >= 0
          ? tunedDecay
          : 1);
      const heat =
        state.pursuit && unseenSeconds >= cooloff
          ? Math.max(0, save.heat - decay * deltaSeconds)
          : save.heat;
      return update({ heat, secondsSinceCrime, incidents: save.incidents });
    },
    clear() {
      unseenSeconds = 0;
      return update({ heat: 0, secondsSinceCrime: 0, incidents: save.incidents });
    },
    restore(next) {
      unseenSeconds = Math.max(0, next.secondsSinceCrime);
      update(next);
    },
    save() {
      return { ...save };
    },
  };
}
