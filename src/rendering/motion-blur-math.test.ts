import { describe, expect, it } from "vitest";
import { GRAPHICS_PRESETS } from "../game/graphics-presets";
import {
  clampVelocity,
  maxBlurPixels,
  MOTION_BLUR,
  motionBlurStrength,
  shutterScale,
  tileGrid,
} from "./motion-blur-math";

const driving = { presetStrength: 0.18, enabled: true, reducedMotion: false, driving: true };

describe("motion blur policy", () => {
  it("blurs only while driving with the option on", () => {
    expect(motionBlurStrength(driving)).toBeCloseTo(0.18);
    expect(motionBlurStrength({ ...driving, driving: false })).toBe(0);
    expect(motionBlurStrength({ ...driving, enabled: false })).toBe(0);
  });

  it("is fully off under reduced motion", () => {
    expect(motionBlurStrength({ ...driving, reducedMotion: true })).toBe(0);
  });

  it("is on at low strength for High and Ultra and off for Low and Medium", () => {
    const strength = (id: "low" | "medium" | "high" | "ultra") =>
      motionBlurStrength({ ...driving, presetStrength: GRAPHICS_PRESETS[id].motionBlur });
    expect(strength("low")).toBe(0);
    expect(strength("medium")).toBe(0);
    expect(strength("high")).toBeGreaterThan(0);
    expect(strength("high")).toBeLessThanOrEqual(0.25);
    expect(strength("ultra")).toBeGreaterThanOrEqual(strength("high"));
    expect(strength("ultra")).toBeLessThanOrEqual(0.3);
  });
});

describe("shutterScale", () => {
  it("keeps the blur length independent of the frame rate", () => {
    const perFrameAt60 = 10 * shutterScale(0.2, 1 / 60);
    const perFrameAt120 = 5 * shutterScale(0.2, 1 / 120);
    expect(perFrameAt120).toBeCloseTo(perFrameAt60);
  });

  it("does not stretch a hitch across the screen", () => {
    expect(shutterScale(0.2, 0.25)).toBeCloseTo(0.1);
    expect(shutterScale(0.2, 1 / 1000)).toBeCloseTo(0.4);
  });

  it("is zero when off or the interval is invalid", () => {
    expect(shutterScale(0, 1 / 60)).toBe(0);
    expect(shutterScale(0.2, 0)).toBe(0);
    expect(shutterScale(0.2, Number.NaN)).toBe(0);
  });
});

describe("tiles and clamps", () => {
  it("covers the buffer with whole tiles", () => {
    expect(tileGrid(1632, 918)).toEqual([102, 58]);
    expect(tileGrid(1, 1)).toEqual([1, 1]);
    expect(tileGrid(17, 16, 16)).toEqual([2, 1]);
  });

  it("limits the blur to a fraction of the width", () => {
    expect(maxBlurPixels(1920)).toBe(Math.round(1920 * MOTION_BLUR.maxFraction));
    expect(maxBlurPixels(10)).toBe(4);
  });

  it("clamps length but keeps direction", () => {
    const [x, y] = clampVelocity(30, 40, 10);
    expect(Math.hypot(x, y)).toBeCloseTo(10);
    expect(y / x).toBeCloseTo(40 / 30);
    expect(clampVelocity(3, 4, 10)).toEqual([3, 4]);
    expect(clampVelocity(0, 0, 10)).toEqual([0, 0]);
  });
});
