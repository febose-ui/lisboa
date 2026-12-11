export type GameLanguage = "en" | "pt-PT";
export type GameQuality = "cinematic" | "balanced" | "fast";

export interface GameSettings {
  readonly language: GameLanguage;
  readonly quality: GameQuality;
  readonly volume: number;
  readonly sensitivity: number;
  readonly deadzone: number;
  readonly invertY: boolean;
}

export const GAME_SETTINGS_KEY = "lisboa:settings";

export const DEFAULT_GAME_SETTINGS: GameSettings = {
  language: "en",
  quality: "balanced",
  volume: 0.68,
  sensitivity: 1,
  deadzone: 0.18,
  invertY: false,
};

function finiteSetting(value: unknown, fallback: number, min: number, max: number) {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(min, Math.min(max, value))
    : fallback;
}

/** An automatically chosen preset must not become a manual override when
 * the player saves language or volume. Older saves with quality are explicit. */
export function readPreferences(
  raw: string | null,
  defaults: GameSettings = DEFAULT_GAME_SETTINGS,
) {
  let value: Partial<GameSettings> = {};
  try {
    if (raw) value = JSON.parse(raw) ?? {};
  } catch {
    // Invalid records have no stored choices.
  }
  const { quality, language } = value;
  const selectedQuality =
    quality === "cinematic" || quality === "balanced" || quality === "fast" ? quality : undefined;
  const settings: GameSettings = {
    language: language === "pt-PT" || language === "en" ? language : defaults.language,
    quality: selectedQuality ?? defaults.quality,
    volume: finiteSetting(value.volume, defaults.volume, 0, 1),
    sensitivity: finiteSetting(value.sensitivity, defaults.sensitivity, 0.25, 2.5),
    deadzone: finiteSetting(value.deadzone, defaults.deadzone, 0.05, 0.45),
    invertY: typeof value.invertY === "boolean" ? value.invertY : defaults.invertY,
  };
  return { settings, selectedQuality };
}

export type MenuAction =
  "previous" | "next" | "activate" | "back" | "pause" | "map" | "less" | "more";

export class MenuGamepad {
  private held = new Set<MenuAction>();

  read(
    buttons: readonly { readonly pressed: boolean }[],
    axes: readonly number[],
  ): readonly MenuAction[] {
    const now = new Set<MenuAction>();
    if (buttons[0]?.pressed) now.add("activate");
    if (buttons[1]?.pressed) now.add("back");
    if (buttons[3]?.pressed) now.add("map");
    if (buttons[9]?.pressed) now.add("pause");
    if (buttons[12]?.pressed || (axes[1] ?? 0) < -0.55) now.add("previous");
    if (buttons[13]?.pressed || (axes[1] ?? 0) > 0.55) now.add("next");
    if (buttons[14]?.pressed || (axes[0] ?? 0) < -0.55) now.add("less");
    if (buttons[15]?.pressed || (axes[0] ?? 0) > 0.55) now.add("more");
    const fresh = [...now].filter((action) => !this.held.has(action));
    this.held = now;
    return fresh;
  }
}
