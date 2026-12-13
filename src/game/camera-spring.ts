import { Vector3 } from "three";

export interface CriticalSpringState {
  value: number;
  velocity: number;
}

/** Exact integration of x'' = ω²(target-x) - 2ωx' at critical damping. */
export function stepCriticalSpring(
  state: CriticalSpringState,
  target: number,
  omega: number,
  dt: number,
) {
  if (!Number.isFinite(target) || !Number.isFinite(dt) || dt <= 0 || omega <= 0) return;
  const step = Math.min(0.25, dt);
  const offset = state.value - target;
  const combined = state.velocity + omega * offset;
  const decay = Math.exp(-omega * step);
  state.value = target + (offset + combined * step) * decay;
  state.velocity = (state.velocity - omega * combined * step) * decay;
  if (Math.abs(state.value - target) < 1e-6 && Math.abs(state.velocity) < 1e-6) {
    state.value = target;
    state.velocity = 0;
  }
  if (step < dt) stepCriticalSpring(state, target, omega, dt - step);
}

/** Angle variant that follows the shortest wrapped angular path. */
export function stepCriticalAngleSpring(
  state: CriticalSpringState,
  target: number,
  omega: number,
  dt: number,
) {
  const unwrappedTarget = state.value + shortestAngleDelta(state.value, target);
  stepCriticalSpring(state, unwrappedTarget, omega, dt);
}

export function wrapRadians(angle: number) {
  const wrapped = angle % (Math.PI * 2);
  if (wrapped > Math.PI) return wrapped - Math.PI * 2;
  if (wrapped < -Math.PI) return wrapped + Math.PI * 2;
  return wrapped;
}

export function shortestAngleDelta(from: number, to: number) {
  return wrapRadians(to - from);
}

/** Three independent critically damped axes with no per-frame object allocation. */
export class CriticalVectorSpring {
  readonly x: CriticalSpringState = { value: 0, velocity: 0 };
  readonly y: CriticalSpringState = { value: 0, velocity: 0 };
  readonly z: CriticalSpringState = { value: 0, velocity: 0 };
  active = false;

  reset(position: Vector3) {
    this.x.value = position.x;
    this.y.value = position.y;
    this.z.value = position.z;
    this.x.velocity = this.y.velocity = this.z.velocity = 0;
    this.active = true;
  }

  clear() {
    this.active = false;
    this.x.velocity = this.y.velocity = this.z.velocity = 0;
  }

  update(target: Vector3, omega: number, dt: number, out: Vector3) {
    stepCriticalSpring(this.x, target.x, omega, dt);
    stepCriticalSpring(this.y, target.y, omega, dt);
    stepCriticalSpring(this.z, target.z, omega, dt);
    out.set(this.x.value, this.y.value, this.z.value);
    return out;
  }
}
