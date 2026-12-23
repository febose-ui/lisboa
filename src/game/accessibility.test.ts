import { describe, expect, it } from "vitest";
import {
  FIELD_OF_VIEW,
  accessibility,
  applyAccessibility,
  createHoldLatch,
  wantsHighContrast,
} from "./accessibility";

describe("accessibility runtime", () => {
  it("clamps the field of view", () => {
    applyAccessibility({ fieldOfView: 120, toggleSprint: true });
    expect(accessibility.fieldOfView).toBe(FIELD_OF_VIEW.max);
    applyAccessibility({ fieldOfView: Number.NaN, toggleSprint: false });
    expect(accessibility.fieldOfView).toBe(FIELD_OF_VIEW.standard);
    expect(accessibility.toggleSprint).toBe(false);
  });

  it("holds or latches sprint", () => {
    const latch = createHoldLatch();
    expect(latch.update(true, false, true)).toBe(true);
    expect(latch.update(false, false, true)).toBe(false);
    // Toggle: press latches, release keeps it, next press clears it.
    expect(latch.update(true, true, true)).toBe(true);
    expect(latch.update(false, true, true)).toBe(true);
    expect(latch.update(false, true, true)).toBe(true);
    expect(latch.update(true, true, true)).toBe(false);
    expect(latch.update(false, true, true)).toBe(false);
    // Stopping clears a latched sprint.
    latch.update(true, true, true);
    latch.update(false, true, true);
    expect(latch.update(false, true, false)).toBe(false);
  });

  it("honours platform contrast preferences", () => {
    const none = () => false;
    expect(wantsHighContrast(false, none)).toBe(false);
    expect(wantsHighContrast(true, none)).toBe(true);
    expect(wantsHighContrast(false, (q) => q === "(forced-colors: active)")).toBe(true);
    expect(wantsHighContrast(false, (q) => q === "(prefers-contrast: more)")).toBe(true);
  });
});
