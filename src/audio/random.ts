/**
 * Small deterministic PRNG used by every procedural audio planner.
 *
 * The audio layer must be reproducible in tests and repeatable between runs, so
 * nothing here reads `Math.random`. Seeds are mixed with a mulberry32 step; the
 * stream is stable across platforms for the same seed.
 */
export interface RandomSource {
  next(): number;
  between(min: number, max: number): number;
  int(min: number, maxInclusive: number): number;
  pick<T>(items: readonly T[]): T;
  chance(probability: number): boolean;
  fork(salt: string | number): RandomSource;
}

export function hashSeed(seed: string | number): number {
  if (typeof seed === "number") return seed >>> 0 || 1;
  let hash = 2166136261;
  for (let index = 0; index < seed.length; index += 1) {
    hash ^= seed.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0 || 1;
}

export function createRandom(seed: string | number): RandomSource {
  let state = hashSeed(seed);

  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };

  const between = (min: number, max: number): number => min + next() * (max - min);

  return {
    next,
    between,
    int(min, maxInclusive) {
      return Math.floor(between(min, maxInclusive + 1));
    },
    pick(items) {
      if (items.length === 0) throw new Error("Cannot pick from an empty list");
      return items[Math.floor(next() * items.length)] as (typeof items)[number];
    },
    chance(probability) {
      return next() < probability;
    },
    fork(salt) {
      return createRandom((state ^ hashSeed(salt)) >>> 0);
    },
  };
}

export function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

export function clamp01(value: number): number {
  return clamp(value, 0, 1);
}

export function smoothstep(edge0: number, edge1: number, value: number): number {
  if (edge0 === edge1) return value < edge0 ? 0 : 1;
  const t = clamp01((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/** Equal-power stereo pan gains for a position in [-1, 1]. */
export function panGains(pan: number): { left: number; right: number } {
  const angle = ((clamp(pan, -1, 1) + 1) / 2) * (Math.PI / 2);
  return { left: Math.cos(angle), right: Math.sin(angle) };
}

export function midiToFrequency(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12);
}
