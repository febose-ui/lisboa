/**
 * Walking and running from foot placement.
 *
 * Each foot is planted on the ground, stays there while the body passes over
 * it, rolls from heel to toe and swings through. Hip and knee angles are then
 * solved to reach it, so a planted foot never slides at any speed. The player
 * and the crowd share the same joints: hip 0.9 m, knee 0.48 m, ankle 0.07 m.
 *
 * Angles are rotations about +X for a figure facing -Z: positive swings a limb
 * forward and tips a toe up.
 */

export const HIP_HEIGHT = 0.9;
const THIGH = 0.42;
const SHIN = 0.41;
const ANKLE = 0.07;
/** Ankle to the back of the heel, and to the ball of the foot. */
const HEEL = 0.085;
const BALL = 0.1;
/** Just short of a locked knee. */
const REACH = (THIGH + SHIN) * 0.998;
/** Hips settle so that a planted leg keeps this much bend. */
const KNEE_SOFT = (THIGH + SHIN) * 0.992;
const TWO_PI = Math.PI * 2;

export interface LegPose {
  thigh: number;
  /** Fold of the knee, never negative. */
  knee: number;
  /** Rotation of the foot relative to the shin. */
  foot: number;
}

export interface GaitPose {
  readonly left: LegPose;
  readonly right: LegPose;
  /** Height of the hips above the ground. */
  hips: number;
  armLeft: number;
  armRight: number;
  elbowLeft: number;
  elbowRight: number;
  /** Turn of the shoulders about +Y, against the hips. */
  twist: number;
  /** Side to side roll of the hips, towards the planted leg. */
  sway: number;
  lean: number;
}

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

function ease(from: number, to: number, value: number): number {
  const t = clamp((value - from) / (to - from), 0, 1);
  return t * t * (3 - 2 * t);
}

function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** 0 walking, 1 running. */
export function runShare(speed: number): number {
  return ease(2.55, 3.3, speed);
}

/** Ground covered by one full cycle of two steps, in metres. */
export function cycleLength(speed: number): number {
  const v = clamp(speed, 0, 8);
  const walk = 0.8 * Math.min(1, v / 0.5) + 0.36 * v;
  return Math.max(0.05, mix(walk, 0.9 + 0.44 * v, runShare(v)));
}

/** Share of the cycle that each foot spends on the ground. */
export function dutyFactor(speed: number): number {
  const v = clamp(speed, 0, 8);
  return mix(clamp(0.7 - 0.085 * v, 0.46, 0.7), clamp(0.42 - 0.029 * v, 0.22, 0.36), runShare(v));
}

export function advancePhase(phase: number, speed: number, seconds: number): number {
  const v = clamp(speed, 0, 8);
  const next = phase + (v * seconds) / cycleLength(v);
  return next - Math.floor(next);
}

interface Ankle {
  forward: number;
  up: number;
  /** Toe-down pitch of the sole. */
  pitch: number;
  /** How far the hips must keep this foot in reach: 1 while it is planted. */
  hold: number;
}

/** Ankle of a foot that rolls about the heel, then the ball. */
function rolled(flat: number, pitch: number): { forward: number; up: number } {
  const c = Math.cos(pitch);
  const s = Math.sin(pitch);
  if (pitch >= 0) {
    return { forward: flat + BALL - BALL * c + ANKLE * s, up: BALL * s + ANKLE * c };
  }
  return { forward: flat - HEEL + HEEL * c + ANKLE * s, up: -HEEL * s + ANKLE * c };
}

function ankleAt(phase: number, speed: number, run: number): Ankle {
  const pace = Math.min(1, speed / 0.5);
  const duty = dutyFactor(speed);
  const travel = cycleLength(speed) * duty;
  // The roll onto the toe carries the ankle forward, so plant a little short.
  const front = travel * mix(0.46, 0.4, run);
  const strike = -mix(0.3, 0.02, run) * pace;
  const push = mix(0.72, 0.85, run) * pace;
  if (phase < duty) {
    const u = phase / duty;
    const pitch =
      strike * (1 - ease(0, 0.2, u)) + push * ease(mix(0.56, 0.45, run), 1, u) * ease(0.4, 1, u);
    return { ...rolled(front - travel * u, pitch), pitch, hold: 1 };
  }
  const u = (phase - duty) / (1 - duty);
  const off = rolled(front - travel, push);
  const on = rolled(front, strike);
  const t = ease(0, 1, u);
  const lift = mix(0.045, 0.3, run) * pace;
  // Skewed early: the heel comes up behind before the leg reaches forward.
  const rise = Math.sin(Math.PI * Math.pow(u, mix(0.8, 0.72, run)));
  return {
    forward: mix(off.forward, on.forward, t),
    up: mix(off.up, on.up, t) + lift * rise,
    pitch: mix(push, strike, ease(0, 0.8, u)) + 0.35 * run * Math.sin(Math.PI * u),
    hold: Math.max(1 - ease(0, 0.3, u), ease(0.5, 1, u)),
  };
}

function solveLeg(ankle: Ankle, hips: number, out: LegPose): void {
  const down = hips - ankle.up;
  const distance = clamp(Math.hypot(ankle.forward, down), 0.3, REACH);
  const inner = (THIGH * THIGH + SHIN * SHIN - distance * distance) / (2 * THIGH * SHIN);
  const lift = (THIGH * THIGH + distance * distance - SHIN * SHIN) / (2 * THIGH * distance);
  out.knee = Math.PI - Math.acos(clamp(inner, -1, 1));
  out.thigh = Math.atan2(ankle.forward, down) + Math.acos(clamp(lift, -1, 1));
  out.foot = -ankle.pitch - (out.thigh - out.knee);
}

export function createGaitPose(): GaitPose {
  return {
    left: { thigh: 0, knee: 0, foot: 0 },
    right: { thigh: 0, knee: 0, foot: 0 },
    hips: HIP_HEIGHT,
    armLeft: 0,
    armRight: 0,
    elbowLeft: 0,
    elbowRight: 0,
    twist: 0,
    sway: 0,
    lean: 0,
  };
}

/**
 * Writes the pose at `phase` (0 to 1, zero as the left heel lands) into `out`.
 * `slope` is the rise of the ground per metre walked.
 */
export function gaitPose(
  phase: number,
  speed: number,
  out: GaitPose = createGaitPose(),
  slope = 0,
): GaitPose {
  const v = clamp(speed, 0, 8);
  const run = runShare(v);
  const pace = Math.min(1, v / 0.5);
  const at = phase - Math.floor(phase);
  const other = at < 0.5 ? at + 0.5 : at - 0.5;
  const left = ankleAt(at, v, run);
  const right = ankleAt(other, v, run);

  if (slope !== 0) {
    const tilt = Math.atan(slope);
    for (const ankle of [left, right]) {
      ankle.up += slope * ankle.forward;
      ankle.pitch -= tilt * ankle.hold;
    }
  }

  const duty = dutyFactor(v);
  const bounce = Math.cos(2 * TWO_PI * (at - duty / 2));
  let hips = mix(mix(0.897, 0.888 + 0.008 * bounce, pace), 0.845 - 0.035 * bounce, run);
  // Sink just enough for the feet on the ground to stay in reach, easing in
  // before a foot lands and out after it lifts.
  for (const ankle of [left, right]) {
    if (ankle.hold === 0) continue;
    const across = Math.min(Math.abs(ankle.forward), KNEE_SOFT * 0.95);
    const limit = ankle.up + Math.sqrt(KNEE_SOFT * KNEE_SOFT - across * across);
    const gap = 0.03;
    const over = clamp(0.5 + (0.5 * (hips - limit)) / gap, 0, 1);
    const held = Math.min(limit, mix(hips, limit, over) - gap * over * (1 - over));
    hips = mix(hips, held, ankle.hold);
  }
  out.hips = hips;
  solveLeg(left, hips, out.left);
  solveLeg(right, hips, out.right);

  const beat = Math.cos(TWO_PI * at);
  const swing = mix(0.14 + 0.16 * Math.min(v, 2.4), 0.72, run) * pace;
  const middle = mix(-0.02, 0.05, run);
  out.armLeft = middle - swing * beat;
  out.armRight = middle + swing * beat;
  const elbow = mix(0.2, 1.45, run);
  const pump = mix(0.28, 0.3, run) * pace;
  out.elbowLeft = elbow + pump * (0.5 - 0.5 * beat);
  out.elbowRight = elbow + pump * (0.5 + 0.5 * beat);
  out.twist = -mix(0.07, 0.16, run) * pace * beat;
  out.sway = 0.028 * pace * Math.sin(TWO_PI * (at + 0.02)) * (1 - 0.4 * run);
  out.lean = mix(0.02 + 0.016 * v, 0.16, run) * pace + clamp(slope, -0.2, 0.4) * 0.3 * pace;
  return out;
}
