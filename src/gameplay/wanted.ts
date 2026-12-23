/**
 * Fictional wanted heat and pursuit progression. This is a game simulation only: it tracks a
 * stylized heat value, star level and a pursuit flag so the HUD, radio and traffic response can
 * react. It contains no real policing data and models no real person or agency.
 */

export const MAX_WANTED_LEVEL = 5;

export type CrimeSeverity = "minor" | "standard" | "serious" | "major" | "weapon";

const CRIME_HEAT: Readonly<Record<CrimeSeverity, number>> = {
  minor: 0.08,
  standard: 0.22,
  serious: 0.45,
  major: 0.7,
  weapon: 0.12,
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

export interface WantedSystem {
  readonly state: WantedState;
  report(severity: CrimeSeverity | number): WantedState;
  step(deltaSeconds: number): WantedState;
  /** Someone who counts can see the player, so the cool-off starts over. */
  spotted(): WantedState;
  clear(): WantedState;
  restore(save: WantedSave): void;
  save(): WantedSave;
}

export function wantedLevelForHeat(heat: number): number {
  if (!Number.isFinite(heat) || heat <= 0) return 0;
  return Math.min(MAX_WANTED_LEVEL, Math.ceil(Math.min(heat, 1) * MAX_WANTED_LEVEL - 1e-9));
}

/** Heat below this is a floating-point residue, not a pursuit. */
const HEAT_EPSILON = 1e-9;

function clampHeat(value: number): number {
  const clamped = Math.min(1, Math.max(0, value));
  return clamped < HEAT_EPSILON ? 0 : clamped;
}

/** Fast travel stays locked while any heat, including a foot chase, is active. */
export function blocksFastTravel(state: Pick<WantedState, "level">): boolean {
  return state.level > 0;
}

function derive(save: WantedSave, cooloffSeconds: number): WantedState {
  const heat = clampHeat(save.heat);
  const pursuit = heat > 0;
  return {
    heat,
    secondsSinceCrime: Math.max(0, save.secondsSinceCrime),
    incidents: Math.max(0, Math.floor(save.incidents)),
    level: wantedLevelForHeat(heat),
    pursuit,
    evading: pursuit && save.secondsSinceCrime >= cooloffSeconds,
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
  let state = derive(save, cooloffSeconds);

  function update(next: WantedSave): WantedState {
    save = {
      heat: clampHeat(next.heat),
      secondsSinceCrime: Math.max(0, next.secondsSinceCrime),
      incidents: Math.max(0, Math.floor(next.incidents)),
    };
    state = derive(save, cooloffSeconds);
    return state;
  }

  return {
    get state() {
      return state;
    },
    report(severity) {
      const amount = typeof severity === "number" ? clampHeat(severity) : CRIME_HEAT[severity];
      if (!Number.isFinite(amount) || amount <= 0) return state;
      return update({
        heat: save.heat + amount,
        secondsSinceCrime: 0,
        incidents: save.incidents + 1,
      });
    },
    step(deltaSeconds) {
      if (!Number.isFinite(deltaSeconds) || deltaSeconds <= 0) return state;
      const secondsSinceCrime = save.secondsSinceCrime + deltaSeconds;
      const heat =
        state.pursuit && secondsSinceCrime >= cooloffSeconds
          ? Math.max(0, save.heat - decayPerSecond * deltaSeconds)
          : save.heat;
      return update({ heat, secondsSinceCrime, incidents: save.incidents });
    },
    spotted() {
      return state.pursuit ? update({ ...save, secondsSinceCrime: 0 }) : state;
    },
    clear() {
      return update({ heat: 0, secondsSinceCrime: 0, incidents: save.incidents });
    },
    restore(next) {
      update(next);
    },
    save() {
      return { ...save };
    },
  };
}
