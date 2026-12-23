import { beforeEach, describe, expect, it } from "vitest";
import {
  clearSave,
  DEFAULT_PREFERENCES,
  detectLocale,
  dismissOnboarding,
  getPreferences,
  hoursForTimeOption,
  parseBoolean,
  parseGraphics,
  parseLocale,
  parseMapTheme,
  parseMinimap,
  parseTimeOfDay,
  parseUnits,
  parseWeather,
  PREFERENCE_KEYS,
  readPreferences,
  resetPreferencesForTests,
  resetSave,
  SAVE_KEYS,
  setPreferences,
  storedPreferences,
  subscribePreferences,
  timeOptionFor,
  writePreferences,
  type StorageLike,
} from "./preferences";

function memoryStorage(
  initial: Record<string, string> = {},
): StorageLike & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
}

describe("UI preferences", () => {
  beforeEach(() => resetPreferencesForTests());

  it("parses stored values and rejects invalid ones", () => {
    expect(parseLocale("pt-PT")).toBe("pt-PT");
    expect(parseLocale("en")).toBe("en");
    expect(parseLocale("fr")).toBeNull();
    expect(parseGraphics("fast")).toBe("fast");
    expect(parseGraphics("ultra")).toBeNull();
    expect(parseWeather("rain")).toBe("rain");
    expect(parseWeather("snow")).toBeNull();
    expect(parseTimeOfDay("20.5")).toBe(20.5);
    expect(parseTimeOfDay("24")).toBeNull();
    expect(parseTimeOfDay("")).toBeNull();
    expect(parseMinimap("north")).toBe("north");
    expect(parseMinimap("up")).toBeNull();
    expect(parseMapTheme("dark")).toBe("dark");
    expect(parseUnits("imperial")).toBe("imperial");
    expect(parseBoolean("true")).toBe(true);
    expect(parseBoolean("0")).toBe(false);
    expect(parseBoolean("maybe")).toBeNull();
  });

  it("detects Portuguese browsers and defaults to English otherwise", () => {
    expect(detectLocale("pt-PT")).toBe("pt-PT");
    expect(detectLocale("pt-BR")).toBe("pt-PT");
    expect(detectLocale("en-GB")).toBe("en");
    expect(detectLocale(undefined)).toBe("en");
  });

  it("reads defaults when storage is empty or unavailable", () => {
    expect(readPreferences(null, "en-GB")).toEqual(DEFAULT_PREFERENCES);
    expect(readPreferences(memoryStorage(), "pt-PT").locale).toBe("pt-PT");
  });

  it("round-trips every preference through storage", () => {
    const storage = memoryStorage();
    const preferences = {
      locale: "pt-PT" as const,
      graphics: "balanced" as const,
      timeOfDay: 20.5,
      weather: "fog" as const,
      onboardingDismissed: true,
      minimap: "north" as const,
      mapTheme: "dark" as const,
      units: "imperial" as const,
      oneWayArrows: false,
      showLabels: false,
    };
    writePreferences(storage, preferences);
    expect(readPreferences(storage, "en-GB")).toEqual(preferences);
    expect(storedPreferences(storage)).toEqual(preferences);
  });

  it("only reports keys that were actually stored", () => {
    const storage = memoryStorage({ [PREFERENCE_KEYS.locale]: "pt-PT" });
    expect(storedPreferences(storage)).toEqual({ locale: "pt-PT" });
  });

  it("clears only progress keys on reset save", () => {
    const storage = memoryStorage({
      [SAVE_KEYS[0]]: "{}",
      [SAVE_KEYS[1]]: "[]",
      [PREFERENCE_KEYS.locale]: "pt-PT",
      [PREFERENCE_KEYS.onboarding]: "dismissed",
    });
    expect(clearSave(storage)).toEqual([...SAVE_KEYS]);
    expect(storage.data.has(SAVE_KEYS[0])).toBe(false);
    expect(storage.data.has(SAVE_KEYS[1])).toBe(false);
    expect(storage.data.get(PREFERENCE_KEYS.locale)).toBe("pt-PT");
    expect(storage.data.get(PREFERENCE_KEYS.onboarding)).toBe("dismissed");
    expect(clearSave(storage)).toEqual([]);
    expect(resetSave(storage)).toEqual([]);
  });

  it("maps hours to the nearest time-of-day option", () => {
    expect(timeOptionFor(8)).toBe("morning");
    expect(timeOptionFor(14.8)).toBe("afternoon");
    expect(timeOptionFor(20)).toBe("sunset");
    expect(timeOptionFor(23)).toBe("night");
    // Midnight is the wrap point: 00:30 and 23:45 are both nearest to Night.
    expect(timeOptionFor(0.5)).toBe("night");
    expect(timeOptionFor(23.75)).toBe("night");
    expect(timeOptionFor(24.5)).toBe("night");
    expect(timeOptionFor(-0.5)).toBe("night");
    expect(timeOptionFor(6.5)).toBe("morning");
    expect(timeOptionFor(12)).toBe("afternoon");
    expect(timeOptionFor(Number.NaN)).toBe("afternoon");
    expect(hoursForTimeOption("sunset")).toBe(20.5);
    expect(hoursForTimeOption("night")).toBe(23);
  });

  it("notifies subscribers and persists onboarding dismissal", () => {
    const seen: string[] = [];
    const unsubscribe = subscribePreferences((preferences) => seen.push(preferences.locale));
    setPreferences({ locale: "pt-PT" });
    expect(getPreferences().locale).toBe("pt-PT");
    expect(seen).toEqual(["pt-PT"]);
    dismissOnboarding();
    expect(getPreferences().onboardingDismissed).toBe(true);
    expect(seen).toEqual(["pt-PT", "pt-PT"]);
    unsubscribe();
    setPreferences({ locale: "en" });
    expect(seen).toEqual(["pt-PT", "pt-PT"]);
  });
});
