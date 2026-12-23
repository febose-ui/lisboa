import { describe, expect, it } from "vitest";
import { ONBOARDING_TOPICS, shouldShowOnboarding } from "./onboarding";
import { DEFAULT_PREFERENCES } from "./preferences";
import { STRINGS } from "./strings";

describe("first-run onboarding", () => {
  it("explains walking, driving, missions, map/travel, radio and the leash ball", () => {
    const ids = ONBOARDING_TOPICS.map((topic) => topic.id);
    expect(ids).toEqual(["walk", "drive", "missions", "map", "radio", "leash", "pause"]);
    for (const topic of ONBOARDING_TOPICS) {
      expect(topic.badge.trim()).not.toBe("");
      for (const locale of ["pt-PT", "en"] as const) {
        expect(STRINGS[locale][topic.titleKey]).toBeTruthy();
        expect(STRINGS[locale][topic.bodyKey]).toBeTruthy();
      }
    }
  });

  it("shows only until dismissed", () => {
    expect(shouldShowOnboarding(DEFAULT_PREFERENCES)).toBe(true);
    expect(shouldShowOnboarding({ ...DEFAULT_PREFERENCES, onboardingDismissed: true })).toBe(false);
  });
});
