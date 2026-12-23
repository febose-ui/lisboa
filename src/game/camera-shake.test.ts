import { describe, expect, it } from "vitest";
import {
  SHAKE,
  addTrauma,
  closestApproach,
  createShake,
  impactTrauma,
  isNearMiss,
  stepShake,
} from "./camera-shake";

describe("camera shake", () => {
  it("scales with trauma squared and stays inside its limits", () => {
    const out = { x: 0, y: 0, roll: 0 };
    let light = 0;
    let heavy = 0;
    const a = createShake();
    const b = createShake();
    addTrauma(a, 0.3);
    addTrauma(b, 1);
    for (let i = 0; i < 30; i++) {
      stepShake(a, 1 / 60, 1, out);
      light = Math.max(light, Math.abs(out.x));
      stepShake(b, 1 / 60, 1, out);
      heavy = Math.max(heavy, Math.abs(out.x));
      expect(Math.abs(out.x)).toBeLessThanOrEqual(SHAKE.maxX);
      expect(Math.abs(out.y)).toBeLessThanOrEqual(SHAKE.maxY);
      expect(Math.abs(out.roll)).toBeLessThanOrEqual(SHAKE.maxRoll);
    }
    expect(heavy).toBeGreaterThan(light * 4);
  });

  it("always ends, and is silent when shake is off", () => {
    const state = createShake();
    const out = { x: 0, y: 0, roll: 0 };
    addTrauma(state, 5);
    expect(state.trauma).toBe(1);
    stepShake(state, 1 / 60, 0, out);
    expect(Math.abs(out.x) + Math.abs(out.y) + Math.abs(out.roll)).toBe(0);
    for (let i = 0; i < 90; i++) stepShake(state, 1 / 60, 1, out);
    expect(state.trauma).toBe(0);
    expect(Math.abs(out.x)).toBe(0);
  });

  it("moves smoothly from frame to frame", () => {
    const state = createShake();
    addTrauma(state, 1);
    const out = { x: 0, y: 0, roll: 0 };
    let previous = stepShake(state, 1 / 60, 1, out).x;
    for (let i = 0; i < 60; i++) {
      const x = stepShake(state, 1 / 60, 1, out).x;
      expect(Math.abs(x - previous)).toBeLessThan(SHAKE.maxX * 0.75);
      previous = x;
    }
  });

  it("maps impact severity and recognises near misses", () => {
    expect(impactTrauma(0)).toBeCloseTo(SHAKE.impactBase);
    expect(impactTrauma(2)).toBeCloseTo(SHAKE.impactBase + SHAKE.impactScale);
    // A car 20 m ahead, closing at 20 m/s, passes 2.2 m away (0.4 m of air).
    const pass = closestApproach(2.2, -20, 0, 20, 2);
    expect(pass.time).toBeCloseTo(1);
    expect(pass.distance).toBeCloseTo(2.2);
    // Ordinary oncoming traffic one lane over is not a near miss.
    expect(isNearMiss(28, 3.2)).toBe(false);
    expect(isNearMiss(20, pass.distance)).toBe(true);
    expect(isNearMiss(4, pass.distance)).toBe(false);
    expect(isNearMiss(20, 1.2)).toBe(false);
  });
});
