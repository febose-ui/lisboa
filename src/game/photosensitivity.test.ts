import { describe, expect, it } from "vitest";
import { BEACON, beaconIntensity } from "../vehicles/beacon";
import {
  MAX_FLASHES_PER_SECOND,
  createFlashLimiter,
  reducedFlashing,
  setReduceFlashing,
  worstFlashesPerSecond,
} from "./photosensitivity";

const RATE = 480;
const bar = (reduced: boolean) =>
  Array.from({ length: RATE * 10 }, (_, index) => {
    const time = 3.17 + index / RATE;
    return Math.max(beaconIntensity(time, 0, reduced), beaconIntensity(time, 1, reduced));
  });

describe("photosensitivity limits", () => {
  it("keeps the whole police bar under three flashes per second", () => {
    expect(worstFlashesPerSecond(bar(false), RATE)).toBeLessThanOrEqual(MAX_FLASHES_PER_SECOND);
    for (const lamp of [0, 1] as const) {
      const single = Array.from({ length: RATE * 4 }, (_, i) => beaconIntensity(i / RATE, lamp));
      expect(worstFlashesPerSecond(single, RATE)).toBeLessThanOrEqual(2);
    }
  });

  it("reduced flashing is dim and smooth", () => {
    const samples = bar(true);
    expect(Math.max(...samples)).toBeLessThanOrEqual(BEACON.reducedPeak + 1e-9);
    let steepest = 0;
    for (let index = 1; index < samples.length; index++)
      steepest = Math.max(steepest, Math.abs(samples[index]! - samples[index - 1]!));
    // No step: the largest change between 2 ms samples is a small fraction of the range.
    expect(steepest).toBeLessThan(0.02);
    const lamp = Array.from({ length: RATE * 8 }, (_, i) => beaconIntensity(i / RATE, 0, true));
    expect(worstFlashesPerSecond(lamp, RATE)).toBeLessThanOrEqual(1);
  });

  it("one switch reduces every flashing source", () => {
    setReduceFlashing(true);
    expect(reducedFlashing()).toBe(true);
    expect(beaconIntensity(0.1, 0)).toBeLessThanOrEqual(BEACON.reducedPeak);
    setReduceFlashing(false);
    expect(beaconIntensity(0.1, 0)).toBe(BEACON.peak);
  });

  it("is dark when switched off", () => {
    expect(beaconIntensity(undefined, 0)).toBe(BEACON.idle);
    expect(beaconIntensity(Number.NaN, 1)).toBe(BEACON.idle);
  });

  it("counts flashes in sliding windows", () => {
    const square = (hz: number) =>
      Array.from({ length: RATE * 3 }, (_, i) => (Math.floor((i / RATE) * hz * 2) % 2 ? 1 : 0));
    expect(worstFlashesPerSecond(square(2), RATE)).toBe(2);
    expect(worstFlashesPerSecond(square(5), RATE)).toBe(5);
  });

  it("limits discrete flashes such as lightning", () => {
    const limiter = createFlashLimiter();
    const allowed = [0, 0.1, 0.2, 0.3, 0.4, 1.05, 1.1, 1.2, 1.25].filter((t) => limiter.allow(t));
    expect(allowed).toEqual([0, 0.1, 0.2, 1.05, 1.1, 1.2]);
  });
});
