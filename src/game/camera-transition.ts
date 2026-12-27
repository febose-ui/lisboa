import type { Quaternion, Vector3 } from "three";

/**
 * Blends the camera from the last pose of one mode (on foot, car, tram cab,
 * ferry, panorama, interior) into the live pose of the next, so switching
 * modes eases instead of cutting (R13.4). Teleports still cut: a blend across
 * the city would sweep the camera through buildings.
 */
export const TRANSITION = {
  seconds: 0.65,
  /** Reduced motion keeps the blend but makes it shorter and linear-ish. */
  reducedSeconds: 0.35,
  /** Further than this between poses is a cut, not a transition. */
  maxMetres: 40,
} as const;

/** Smootherstep weight of the new pose after `elapsed` of `duration`. */
export function transitionWeight(elapsed: number, duration: number) {
  if (!(duration > 0)) return 1;
  const t = Math.max(0, Math.min(1, elapsed / duration));
  return t * t * t * (t * (t * 6 - 15) + 10);
}

export function shouldBlend(fromMode: string, toMode: string, gapMetres: number) {
  return fromMode !== toMode && gapMetres <= TRANSITION.maxMetres;
}

export interface CameraTransition {
  readonly fromPosition: Vector3;
  readonly fromQuaternion: Quaternion;
  elapsed: number;
  duration: number;
  active: boolean;
}

/** Applies the blend in place; returns false once the live pose has taken over. */
export function applyTransition(
  state: CameraTransition,
  position: Vector3,
  quaternion: Quaternion,
  dt: number,
) {
  if (!state.active) return false;
  state.elapsed += Math.max(0, Math.min(dt, 0.1));
  const w = transitionWeight(state.elapsed, state.duration);
  if (w >= 1) {
    state.active = false;
    return false;
  }
  position.lerpVectors(state.fromPosition, position, w);
  quaternion.slerpQuaternions(state.fromQuaternion, quaternion, w);
  return true;
}
