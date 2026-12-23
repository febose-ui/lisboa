/**
 * Physically motivated camera shake (R13.4). Events add "trauma" in 0..1; the
 * visible offset grows with trauma squared, so a kerb tap barely registers
 * while a hard crash is felt, and trauma drains linearly so a shake always
 * ends. The motion is a sum of incommensurate sines, smooth rather than random
 * per frame, so TAA and motion blur see a coherent path instead of noise.
 */
export interface ShakeState {
  trauma: number;
  time: number;
}

export interface ShakeOffset {
  /** Metres along the camera's right axis. */
  x: number;
  /** Metres along the camera's up axis. */
  y: number;
  /** Radians of roll about the view axis. */
  roll: number;
}

export const SHAKE = {
  /** Largest sideways and vertical travel at full trauma. */
  maxX: 0.16,
  maxY: 0.11,
  maxRoll: 0.026,
  /** Trauma lost per second: a full-strength shake lasts 1.25 s. */
  decay: 0.8,
  /** Impact severity 0..1 from the vehicle model, mapped to trauma. */
  impactBase: 0.22,
  impactScale: 0.7,
  /** A close pass at speed. */
  nearMiss: 0.16,
} as const;

export function createShake(): ShakeState {
  return { trauma: 0, time: 0 };
}

export function addTrauma(state: ShakeState, amount: number) {
  if (!(amount > 0)) return;
  state.trauma = Math.min(1, state.trauma + amount);
}

export function impactTrauma(severity: number) {
  const s = Math.max(0, Math.min(1, severity));
  return SHAKE.impactBase + SHAKE.impactScale * s;
}

/** Smooth, zero-mean wobble in about -1..1. */
function wobble(t: number, a: number, b: number, c: number) {
  return (Math.sin(t * a) + Math.sin(t * b + 1.7) * 0.6 + Math.sin(t * c + 4.1) * 0.35) / 1.95;
}

/**
 * Advances the shake by `dt` and writes the offset for this frame into `out`.
 * `scale` is 0 when the player turned shake off or prefers reduced motion.
 */
export function stepShake(state: ShakeState, dt: number, scale: number, out: ShakeOffset) {
  const step = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0;
  state.time += step;
  state.trauma = Math.max(0, state.trauma - SHAKE.decay * step);
  const amount = state.trauma * state.trauma * Math.max(0, Math.min(1, scale));
  const t = state.time;
  out.x = amount * SHAKE.maxX * wobble(t, 31, 47.3, 71.9);
  out.y = amount * SHAKE.maxY * wobble(t + 9.2, 37.1, 53.7, 83.3);
  out.roll = amount * SHAKE.maxRoll * wobble(t + 3.3, 23.9, 41.1, 61.7);
  return out;
}

/**
 * Closest approach between two cars moving in straight lines over the next
 * `horizon` seconds, given relative position `(dx, dz)` and relative velocity
 * `(vx, vz)`. Returns the time and the distance at that time.
 */
export function closestApproach(dx: number, dz: number, vx: number, vz: number, horizon: number) {
  const speed2 = vx * vx + vz * vz;
  const t = speed2 > 1e-6 ? Math.max(0, Math.min(horizon, -(dx * vx + dz * vz) / speed2)) : 0;
  return { time: t, distance: Math.hypot(dx + vx * t, dz + vz * t) };
}

/**
 * A pass counts as a near miss when it is fast and close but not a contact:
 * centres under 2.5 m apart leave about 0.7 m between two cars, closer than
 * ordinary oncoming traffic in the next lane.
 */
export function isNearMiss(relativeSpeed: number, distance: number) {
  return relativeSpeed > 9 && distance > 1.9 && distance < 2.5;
}
