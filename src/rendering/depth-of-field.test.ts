import { describe, expect, it } from "vitest";
import { PHOTO_CAMERA_LIMITS } from "../game/photo-mode";
import { circleOfConfusion, DEPTH_OF_FIELD, spiralStep } from "./depth-of-field";

const photo = { focus: 18, aperture: PHOTO_CAMERA_LIMITS.maxAperture, maxblur: 0.012 };

describe("circle of confusion", () => {
  it("is zero at the focus distance and signed by field", () => {
    expect(circleOfConfusion(18, photo)).toBe(0);
    expect(circleOfConfusion(6, photo)).toBeLessThan(0);
    expect(circleOfConfusion(80, photo)).toBeGreaterThan(0);
  });

  it("grows with distance from focus and saturates in the far field", () => {
    expect(circleOfConfusion(40, photo)).toBeLessThan(circleOfConfusion(400, photo));
    expect(circleOfConfusion(4000, photo)).toBeCloseTo(circleOfConfusion(40000, photo), 3);
  });

  it("reaches about one percent of the width at the photo maximum", () => {
    expect(circleOfConfusion(1e6, photo)).toBeGreaterThan(0.009);
    expect(circleOfConfusion(1e6, photo)).toBeLessThanOrEqual(photo.maxblur);
  });

  it("never exceeds the maximum blur", () => {
    expect(circleOfConfusion(0.5, photo)).toBe(-photo.maxblur);
  });

  it("keeps the near field sharp in far-only mode", () => {
    const far = { ...DEPTH_OF_FIELD.gameplay, farOnly: true };
    expect(circleOfConfusion(5, far)).toBe(0);
    expect(circleOfConfusion(2000, far)).toBeGreaterThan(0);
    expect(circleOfConfusion(2000, far)).toBeLessThanOrEqual(far.maxblur);
  });

  it("is off without an aperture or a valid depth", () => {
    expect(circleOfConfusion(50, { ...photo, aperture: 0 })).toBe(0);
    expect(circleOfConfusion(0, photo)).toBe(0);
  });
});

describe("spiralStep", () => {
  it("spends about the configured taps on a full radius", () => {
    const radius = 23;
    const step = spiralStep(radius, 64);
    let r = Math.sqrt(step);
    let taps = 0;
    while (r < radius) {
      r += step / r;
      taps++;
    }
    expect(taps).toBeGreaterThan(48);
    expect(taps).toBeLessThan(80);
  });
});
