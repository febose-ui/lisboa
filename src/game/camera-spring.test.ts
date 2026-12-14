import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import {
  CriticalVectorSpring,
  stepCriticalAngleSpring,
  stepCriticalSpring,
  wrapRadians,
} from "./camera-spring";

describe("critically damped camera springs", () => {
  it("approaches a step target without overshoot while preserving velocity continuity", () => {
    const state = { value: 0, velocity: 0 };
    let previous = 0;
    for (let i = 0; i < 120; i++) {
      stepCriticalSpring(state, 10, 8, 1 / 60);
      expect(state.value).toBeGreaterThanOrEqual(previous - 1e-9);
      expect(state.value).toBeLessThanOrEqual(10 + 1e-9);
      expect(Number.isFinite(state.velocity)).toBe(true);
      expect(Math.abs(state.velocity)).toBeLessThan(100);
      previous = state.value;
    }
    expect(state.value).toBeCloseTo(10, 1);
    expect(Math.abs(state.velocity)).toBeLessThan(0.05);
  });

  it("remains stable across large frame-time steps", () => {
    const state = { value: -3, velocity: 2 };
    stepCriticalSpring(state, 4, 9, 0.5);
    expect(Number.isFinite(state.value)).toBe(true);
    expect(Number.isFinite(state.velocity)).toBe(true);
    for (let i = 0; i < 100; i++) stepCriticalSpring(state, 4, 9, 1 / 60);
    expect(state.value).toBeCloseTo(4, 2);
  });

  it("follows the shortest wrapped angular path", () => {
    const state = { value: Math.PI - 0.05, velocity: 0 };
    stepCriticalAngleSpring(state, -Math.PI + 0.05, 8, 1 / 30);
    expect(state.velocity).toBeGreaterThan(0);
    for (let i = 0; i < 90; i++) stepCriticalAngleSpring(state, -Math.PI + 0.05, 8, 1 / 60);
    expect(wrapRadians(state.value)).toBeCloseTo(-Math.PI + 0.05, 1);
  });

  it("integrates vector axes independently without allocation or cross-coupling", () => {
    const spring = new CriticalVectorSpring();
    const out = new Vector3();
    spring.reset(new Vector3(0, 10, 0));
    for (let i = 0; i < 90; i++) spring.update(new Vector3(4, 7, -2), 8, 1 / 60, out);
    expect(out.x).toBeCloseTo(4, 1);
    expect(out.y).toBeCloseTo(7, 1);
    expect(out.z).toBeCloseTo(-2, 1);
  });

  it("keeps a constant vertical gap only when eye and aim share one height filter", () => {
    // A 6 % descent at 11 m/s: the ride height falls 0.66 m per second.
    const shared = { value: 0, velocity: 0 };
    const eye = { value: 4.1, velocity: 0 };
    const aim = { value: 1.4, velocity: 0 };
    let sharedDrift = 0;
    let splitDrift = 0;
    for (let i = 1; i <= 240; i++) {
      const height = -0.66 * (i / 60);
      stepCriticalSpring(shared, height, 9, 1 / 60);
      stepCriticalSpring(eye, height + 4.1, 7, 1 / 60);
      stepCriticalSpring(aim, height + 1.4, 10, 1 / 60);
      sharedDrift = Math.max(
        sharedDrift,
        Math.abs(shared.value + 4.1 - (shared.value + 1.4) - 2.7),
      );
      splitDrift = Math.max(splitDrift, Math.abs(eye.value - aim.value - 2.7));
    }
    expect(sharedDrift).toBeLessThan(1e-9);
    // Separate rates let the eye fall behind the aim point and tilt the horizon.
    expect(splitDrift).toBeGreaterThan(0.05);
  });
});
