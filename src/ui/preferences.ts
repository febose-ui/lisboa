import type { Locale } from "./strings";
import type { MapThemeName, MinimapOrientation, SpeedUnits } from "./types";

export type GraphicsQuality = "cinematic" | "balanced" | "fast";
export type WeatherKind = "clear" | "cloudy" | "rain" | "fog";

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface UiPreferences {
  readonly locale: Locale;
  readonly graphics: GraphicsQuality | null;
  readonly timeOfDay: number;
  readonly weather: WeatherKind;
  readonly onboardingDismissed: boolean;
  readonly minimap: MinimapOrientation;
  readonly mapTheme: MapThemeName;
  readonly units: SpeedUnits;
  readonly oneWayArrows: boolean;
  readonly showLabels: boolean;
}

export const PREFERENCE_KEYS = {
  locale: "lisboa:locale",
  graphics: "lisboa:graphics",
  timeOfDay: "lisboa:time",
  weather: "lisboa:weather",
  onboarding: "lisboa:onboarding",
  minimap: "lisboa:minimap",
  mapTheme: "lisboa:map-theme",
  units: "lisboa:units",
  oneWayArrows: "lisboa:one-way-arrows",
  showLabels: "lisboa:show-labels",
} as const;

/** Progress keys cleared by the reset-save action. */
export const SAVE_KEYS = ["lisboa-gameplay-v1", "lisboa:miradouros"] as const;

export const GRAPHICS_OPTIONS: readonly GraphicsQuality[] = ["cinematic", "balanced", "fast"];
export const WEATHER_OPTIONS: readonly WeatherKind[] = ["clear", "cloudy", "rain", "fog"];

export const TIME_OPTIONS = [
  { id: "morning", hours: 8 },
  { id: "afternoon", hours: 15 },
  { id: "sunset", hours: 20.5 },
  { id: "night", hours: 23 },
] as const;

export type TimeOptionId = (typeof TIME_OPTIONS)[number]["id"];

export const DEFAULT_PREFERENCES: UiPreferences = {
  locale: "en",
  graphics: null,
  timeOfDay: 15,
  weather: "clear",
  onboardingDismissed: false,
  minimap: "heading",
  mapTheme: "light",
  units: "metric",
  oneWayArrows: true,
  showLabels: true,
};

export function browserStorage(): StorageLike | null {
  try {
    if (typeof window === "undefined" || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

export function detectLocale(language?: string): Locale {
  return language?.toLowerCase().startsWith("pt") ? "pt-PT" : "en";
}

export function parseLocale(value: string | null): Locale | null {
  return value === "pt-PT" || value === "en" ? value : null;
}

export function parseGraphics(value: string | null): GraphicsQuality | null {
  return value === "cinematic" || value === "balanced" || value === "fast" ? value : null;
}

export function parseWeather(value: string | null): WeatherKind | null {
  return value === "clear" || value === "cloudy" || value === "rain" || value === "fog"
    ? value
    : null;
}

export function parseTimeOfDay(value: string | null): number | null {
  if (value === null || value.trim() === "") return null;
  const hours = Number(value);
  if (!Number.isFinite(hours) || hours < 0 || hours >= 24) return null;
  return hours;
}

export function parseMinimap(value: string | null): MinimapOrientation | null {
  return value === "north" || value === "heading" ? value : null;
}

export function parseMapTheme(value: string | null): MapThemeName | null {
  return value === "light" || value === "dark" ? value : null;
}

export function parseUnits(value: string | null): SpeedUnits | null {
  return value === "metric" || value === "imperial" ? value : null;
}

export function parseBoolean(value: string | null): boolean | null {
  if (value === "true" || value === "1") return true;
  if (value === "false" || value === "0") return false;
  return null;
}

export function readPreferences(storage: StorageLike | null, language?: string): UiPreferences {
  const get = (key: string): string | null => {
    try {
      return storage?.getItem(key) ?? null;
    } catch {
      return null;
    }
  };
  const onboarding = get(PREFERENCE_KEYS.onboarding);
  return {
    locale: parseLocale(get(PREFERENCE_KEYS.locale)) ?? detectLocale(language),
    graphics: parseGraphics(get(PREFERENCE_KEYS.graphics)),
    timeOfDay: parseTimeOfDay(get(PREFERENCE_KEYS.timeOfDay)) ?? DEFAULT_PREFERENCES.timeOfDay,
    weather: parseWeather(get(PREFERENCE_KEYS.weather)) ?? DEFAULT_PREFERENCES.weather,
    onboardingDismissed: onboarding === "dismissed" || onboarding === "1" || onboarding === "true",
    minimap: parseMinimap(get(PREFERENCE_KEYS.minimap)) ?? DEFAULT_PREFERENCES.minimap,
    mapTheme: parseMapTheme(get(PREFERENCE_KEYS.mapTheme)) ?? DEFAULT_PREFERENCES.mapTheme,
    units: parseUnits(get(PREFERENCE_KEYS.units)) ?? DEFAULT_PREFERENCES.units,
    oneWayArrows:
      parseBoolean(get(PREFERENCE_KEYS.oneWayArrows)) ?? DEFAULT_PREFERENCES.oneWayArrows,
    showLabels: parseBoolean(get(PREFERENCE_KEYS.showLabels)) ?? DEFAULT_PREFERENCES.showLabels,
  };
}

export function storedPreferences(
  storage: StorageLike | null = browserStorage(),
): Partial<UiPreferences> {
  const get = (key: string): string | null => {
    try {
      return storage?.getItem(key) ?? null;
    } catch {
      return null;
    }
  };
  const stored: { -readonly [K in keyof UiPreferences]?: UiPreferences[K] } = {};
  const locale = parseLocale(get(PREFERENCE_KEYS.locale));
  if (locale) stored.locale = locale;
  const graphics = parseGraphics(get(PREFERENCE_KEYS.graphics));
  if (graphics) stored.graphics = graphics;
  const timeOfDay = parseTimeOfDay(get(PREFERENCE_KEYS.timeOfDay));
  if (timeOfDay !== null) stored.timeOfDay = timeOfDay;
  const weather = parseWeather(get(PREFERENCE_KEYS.weather));
  if (weather) stored.weather = weather;
  const onboarding = get(PREFERENCE_KEYS.onboarding);
  if (onboarding === "dismissed" || onboarding === "1" || onboarding === "true") {
    stored.onboardingDismissed = true;
  }
  const minimap = parseMinimap(get(PREFERENCE_KEYS.minimap));
  if (minimap) stored.minimap = minimap;
  const mapTheme = parseMapTheme(get(PREFERENCE_KEYS.mapTheme));
  if (mapTheme) stored.mapTheme = mapTheme;
  const units = parseUnits(get(PREFERENCE_KEYS.units));
  if (units) stored.units = units;
  const oneWayArrows = parseBoolean(get(PREFERENCE_KEYS.oneWayArrows));
  if (oneWayArrows !== null) stored.oneWayArrows = oneWayArrows;
  const showLabels = parseBoolean(get(PREFERENCE_KEYS.showLabels));
  if (showLabels !== null) stored.showLabels = showLabels;
  return stored;
}

export function writePreference(
  storage: StorageLike | null,
  key: string,
  value: string | null,
): void {
  if (!storage) return;
  try {
    if (value === null) storage.removeItem(key);
    else storage.setItem(key, value);
  } catch {
    // Private windows can refuse storage; the choice still applies for this session.
  }
}

export function writePreferences(storage: StorageLike | null, preferences: UiPreferences): void {
  writePreference(storage, PREFERENCE_KEYS.locale, preferences.locale);
  writePreference(storage, PREFERENCE_KEYS.graphics, preferences.graphics);
  writePreference(storage, PREFERENCE_KEYS.timeOfDay, String(preferences.timeOfDay));
  writePreference(storage, PREFERENCE_KEYS.weather, preferences.weather);
  writePreference(
    storage,
    PREFERENCE_KEYS.onboarding,
    preferences.onboardingDismissed ? "dismissed" : null,
  );
  writePreference(storage, PREFERENCE_KEYS.minimap, preferences.minimap);
  writePreference(storage, PREFERENCE_KEYS.mapTheme, preferences.mapTheme);
  writePreference(storage, PREFERENCE_KEYS.units, preferences.units);
  writePreference(storage, PREFERENCE_KEYS.oneWayArrows, String(preferences.oneWayArrows));
  writePreference(storage, PREFERENCE_KEYS.showLabels, String(preferences.showLabels));
}

export function clearSave(storage: StorageLike | null): string[] {
  const removed: string[] = [];
  if (!storage) return removed;
  for (const key of SAVE_KEYS) {
    try {
      if (storage.getItem(key) !== null) {
        storage.removeItem(key);
        removed.push(key);
      }
    } catch {
      // Storage refused; nothing to clear.
    }
  }
  return removed;
}

export function timeOptionFor(hours: number): TimeOptionId {
  if (!Number.isFinite(hours)) return "afternoon";
  const wrapped = ((hours % 24) + 24) % 24;
  let best: TimeOptionId = "afternoon";
  let bestDistance = Infinity;
  for (const option of TIME_OPTIONS) {
    // The clock wraps at midnight, so 23:30 is half an hour from Night, not
    // seven and a half hours from Morning.
    const difference = Math.abs(option.hours - wrapped);
    const distance = Math.min(difference, 24 - difference);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = option.id;
    }
  }
  return best;
}

export function hoursForTimeOption(id: TimeOptionId): number {
  return TIME_OPTIONS.find((option) => option.id === id)?.hours ?? DEFAULT_PREFERENCES.timeOfDay;
}

let current: UiPreferences | null = null;
const listeners = new Set<(preferences: UiPreferences) => void>();

function browserLanguage(): string | undefined {
  return typeof navigator === "undefined" ? undefined : navigator.language;
}

export function getPreferences(): UiPreferences {
  current ??= readPreferences(browserStorage(), browserLanguage());
  return current;
}

export function setPreferences(patch: Partial<UiPreferences>): UiPreferences {
  const next: UiPreferences = { ...getPreferences(), ...patch };
  current = next;
  writePreferences(browserStorage(), next);
  for (const listener of listeners) listener(next);
  return next;
}

export function subscribePreferences(listener: (preferences: UiPreferences) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function dismissOnboarding(): UiPreferences {
  return setPreferences({ onboardingDismissed: true });
}

export function resetSave(storage: StorageLike | null = browserStorage()): string[] {
  return clearSave(storage);
}

export function resetPreferencesForTests(): void {
  current = null;
  listeners.clear();
}
