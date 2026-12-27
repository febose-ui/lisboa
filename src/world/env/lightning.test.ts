import { describe, expect, it } from "vitest";
import { createLightning, slidingFlashGate, stormStrength } from "./lightning";
import { MAX_FLASHES_PER_SECOND, worstFlashesPerSecond } from "../../game/photosensitivity";

const RATE = 120;

function run(
  seconds: number,
  storm: number,
  reduced = false,
  gate = slidingFlashGate(3, () => reduced),
) {
  const lightning = createLightning(11);
  const samples: number[] = [];
  let strikes = 0;
  for (let i = 0; i < seconds * RATE; i++) {
    const state = lightning.update(i / RATE, storm, gate);
    samples.push(state.flash);
    strikes = state.strikes;
  }
  return { samples, strikes };
}

describe("lightning", () => {
  it("only strikes under a full storm deck", () => {
    expect(stormStrength(0.93, 0.78)).toBe(0);
    expect(stormStrength(1, 1)).toBe(1);
    expect(run(120, stormStrength(0.93, 0.78)).strikes).toBe(0);
    expect(Math.max(...run(120, 0).samples)).toBe(0);
  });

  it("strikes every few seconds and lights the scene for a frame or two", () => {
    const { samples, strikes } = run(120, 1);
    expect(strikes).toBeGreaterThanOrEqual(8);
    expect(strikes).toBeLessThanOrEqual(30);
    const peak = Math.max(...samples);
    expect(peak).toBeGreaterThan(2);
    // A stroke falls below a tenth of its peak within 0.15 s.
    const at = samples.indexOf(peak);
    expect(samples[at + Math.round(0.15 * RATE)]!).toBeLessThan(peak * 0.1);
  });

  it("never exceeds the photosensitivity flash limit", () => {
    const { samples } = run(300, 1);
    expect(worstFlashesPerSecond(samples, RATE)).toBeLessThanOrEqual(MAX_FLASHES_PER_SECOND);
  });

  it("drops strokes the gate refuses", () => {
    const closed = { allow: () => false, reduced: () => false };
    expect(Math.max(...run(60, 1, false, closed).samples)).toBe(0);
  });

  it("swaps strokes for one slow, dim swell when flashing is reduced", () => {
    const { samples, strikes } = run(120, 1, true);
    expect(strikes).toBeGreaterThan(0);
    const peak = Math.max(...samples);
    expect(peak).toBeLessThanOrEqual(0.46);
    // No frame-to-frame jump anywhere near a flash: the swell takes 0.6 s to peak.
    let steepest = 0;
    for (let i = 1; i < samples.length; i++)
      steepest = Math.max(steepest, Math.abs(samples[i]! - samples[i - 1]!));
    expect(steepest).toBeLessThan(0.02);
  });

  it("does not replay strikes when the clock is rewound", () => {
    const lightning = createLightning(3);
    const gate = slidingFlashGate();
    let strikes = 0;
    for (let i = 0; i < 40 * RATE; i++) strikes = lightning.update(i / RATE, 1, gate).strikes;
    const after = lightning.update(0, 1, gate);
    expect(after.strikes).toBe(strikes);
    expect(after.flash).toBe(0);
  });
});
