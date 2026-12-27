import { migrateGraphicsQuality } from "../game/graphics-presets";
import { DEFAULT_BINDINGS, readBindings, type Bindings } from "../player/controls";
import type { ColourLookName } from "../game/colour-grade";
import type { AntiAliasingMode, FrameRateCap } from "../game/graphics-presets";
import { FIELD_OF_VIEW, type ColourVision } from "../game/accessibility";
import type { MapSettings } from "./types";
import { CITY_CHOICES } from "./play-labels";
export type GameLanguage = "en" | "pt-PT";
export type GameQuality = import("../game/graphics-presets").ResolvedPreset;

export interface GameSettings extends Omit<MapSettings, "locale"> {
  readonly language: GameLanguage;
  readonly weather?: string;
  readonly hour?: string;
  readonly quality: GameQuality;
  readonly qualityMode?: "auto" | "custom";
  readonly volume: number;
  readonly bindings: Bindings;
  readonly radioVolume: number;
  readonly engineVolume: number;
  readonly streetVolume: number;
  readonly ambienceVolume: number;
  readonly dispatchVolume: number;
  readonly textScale: number;
  readonly captions: boolean;
  readonly accessibleMarkers: boolean;
  readonly reducedMotion: boolean;
  readonly cameraShake: boolean;
  /** R13.3: a gentle on-foot head-bob; off by default and under reduced motion. */
  readonly headBob: boolean;
  readonly swapSticks: boolean;
  readonly renderScale: number;
  readonly filmGrain: boolean;
  readonly vignette: boolean;
  /** R12.5: low-strength blur while driving on presets that allow it. */
  readonly motionBlur: boolean;
  /** R12.4: a very subtle far-field depth of field in play; off by default. */
  readonly distantBlur: boolean;
  readonly brightness: number;
  readonly colourLook: ColourLookName;
  readonly frameRateCap: FrameRateCap | "auto";
  readonly antiAliasing: "auto" | AntiAliasingMode;
  readonly sensitivity: number;
  readonly deadzone: number;
  readonly invertY: boolean;
  readonly captionSize: number;
  readonly captionBackground: number;
  readonly colourVision: ColourVision;
  readonly highContrast: boolean;
  readonly fieldOfView: number;
  readonly toggleSprint: boolean;
  readonly reduceFlashing: boolean;
}

export const GAME_SETTINGS_KEY = "lisboa:settings";

/** The language for a first visit, before the player has chosen one. */
export function browserLanguage(languages: readonly string[]): GameLanguage {
  const first = languages.find((tag) => /^(pt|en)\b/i.test(tag));
  return first && /^pt\b/i.test(first) ? "pt-PT" : "en";
}

export function firstVisitSettings(languages: readonly string[]): GameSettings {
  return { ...DEFAULT_GAME_SETTINGS, language: browserLanguage(languages) };
}

export const DEFAULT_GAME_SETTINGS: GameSettings = {
  language: "en",
  minimap: "heading",
  units: "metric",
  theme: "light",
  labels: true,
  oneWayArrows: true,
  quality: "medium",
  volume: 0.68,
  bindings: DEFAULT_BINDINGS,
  radioVolume: 0.68,
  engineVolume: 1,
  streetVolume: 1,
  ambienceVolume: 1,
  dispatchVolume: 1,
  textScale: 1,
  captions: true,
  accessibleMarkers: false,
  reducedMotion: false,
  cameraShake: true,
  headBob: false,
  swapSticks: false,
  renderScale: 1,
  brightness: 1,
  filmGrain: false,
  vignette: true,
  motionBlur: true,
  distantBlur: false,
  colourLook: "lisboa",
  frameRateCap: "auto",
  antiAliasing: "auto",
  sensitivity: 1,
  deadzone: 0.18,
  invertY: false,
  captionSize: 1,
  captionBackground: 0.92,
  colourVision: "standard",
  highContrast: false,
  fieldOfView: FIELD_OF_VIEW.standard,
  toggleSprint: false,
  reduceFlashing: false,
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
  const selectedQuality = migrateGraphicsQuality(quality);
  const settings: GameSettings = {
    language: language === "pt-PT" || language === "en" ? language : defaults.language,
    weather:
      typeof value.weather === "string" &&
      Object.hasOwn(CITY_CHOICES["weather-mode"].options, value.weather)
        ? value.weather
        : undefined,
    hour:
      typeof value.hour === "string" && Object.hasOwn(CITY_CHOICES["time-mode"].options, value.hour)
        ? value.hour
        : undefined,
    minimap:
      value.minimap === "north" || value.minimap === "heading" ? value.minimap : defaults.minimap,
    units: value.units === "imperial" || value.units === "metric" ? value.units : defaults.units,
    theme: value.theme === "dark" || value.theme === "light" ? value.theme : defaults.theme,
    labels: typeof value.labels === "boolean" ? value.labels : defaults.labels,
    oneWayArrows:
      typeof value.oneWayArrows === "boolean" ? value.oneWayArrows : defaults.oneWayArrows,
    quality: selectedQuality ?? defaults.quality,
    qualityMode:
      selectedQuality && (value.qualityMode === "auto" || value.qualityMode === "custom")
        ? value.qualityMode
        : undefined,
    volume: finiteSetting(value.volume, defaults.volume, 0, 1),
    bindings: readBindings(value.bindings),
    textScale: finiteSetting(value.textScale, defaults.textScale, 0.8, 1.5),
    radioVolume: finiteSetting(value.radioVolume, defaults.radioVolume, 0, 1),
    engineVolume: finiteSetting(value.engineVolume, defaults.engineVolume, 0, 1),
    streetVolume: finiteSetting(value.streetVolume, defaults.streetVolume, 0, 1),
    ambienceVolume: finiteSetting(value.ambienceVolume, defaults.ambienceVolume, 0, 1),
    dispatchVolume: finiteSetting(value.dispatchVolume, defaults.dispatchVolume, 0, 1),
    captions: typeof value.captions === "boolean" ? value.captions : defaults.captions,
    accessibleMarkers:
      typeof value.accessibleMarkers === "boolean"
        ? value.accessibleMarkers
        : defaults.accessibleMarkers,
    reducedMotion:
      typeof value.reducedMotion === "boolean" ? value.reducedMotion : defaults.reducedMotion,
    cameraShake: typeof value.cameraShake === "boolean" ? value.cameraShake : defaults.cameraShake,
    headBob: value.headBob === true,
    swapSticks: typeof value.swapSticks === "boolean" ? value.swapSticks : defaults.swapSticks,
    renderScale: finiteSetting(value.renderScale, defaults.renderScale, 0.5, 1),
    filmGrain: value.filmGrain === true,
    vignette: value.vignette !== false,
    motionBlur: value.motionBlur !== false,
    distantBlur: value.distantBlur === true,
    brightness: finiteSetting(value.brightness, defaults.brightness, 0.75, 1.25),
    colourLook:
      value.colourLook === "natural" ||
      value.colourLook === "golden" ||
      value.colourLook === "noir-night" ||
      value.colourLook === "lisboa"
        ? value.colourLook
        : defaults.colourLook,
    frameRateCap:
      value.frameRateCap === 30 || value.frameRateCap === 60 || value.frameRateCap === 120
        ? value.frameRateCap
        : "auto",
    antiAliasing:
      value.antiAliasing === "off" ||
      value.antiAliasing === "fxaa" ||
      value.antiAliasing === "smaa" ||
      value.antiAliasing === "msaa-smaa" ||
      value.antiAliasing === "taa" ||
      value.antiAliasing === "auto"
        ? value.antiAliasing
        : defaults.antiAliasing,
    sensitivity: finiteSetting(value.sensitivity, defaults.sensitivity, 0.25, 2.5),
    deadzone: finiteSetting(value.deadzone, defaults.deadzone, 0.05, 0.45),
    invertY: typeof value.invertY === "boolean" ? value.invertY : defaults.invertY,
    captionSize: finiteSetting(value.captionSize, defaults.captionSize, 0.8, 1.8),
    captionBackground: finiteSetting(value.captionBackground, defaults.captionBackground, 0, 1),
    colourVision:
      value.colourVision === "deuteranopia" ||
      value.colourVision === "protanopia" ||
      value.colourVision === "tritanopia" ||
      value.colourVision === "standard"
        ? value.colourVision
        : defaults.colourVision,
    highContrast: value.highContrast === true,
    fieldOfView: finiteSetting(
      value.fieldOfView,
      defaults.fieldOfView,
      FIELD_OF_VIEW.min,
      FIELD_OF_VIEW.max,
    ),
    toggleSprint: value.toggleSprint === true,
    reduceFlashing: value.reduceFlashing === true,
  };
  return { settings, selectedQuality };
}

export type MenuAction =
  "previous" | "next" | "activate" | "back" | "pause" | "resume" | "map" | "less" | "more";

export class MenuGamepad {
  private held = new Set<MenuAction>();

  read(
    buttons: readonly { readonly pressed: boolean }[],
    axes: readonly number[],
    resumeButton: number | null = null,
  ): readonly MenuAction[] {
    const now = new Set<MenuAction>();
    if (buttons[0]?.pressed) now.add("activate");
    if (buttons[1]?.pressed) now.add("back");
    if (buttons[3]?.pressed) now.add("map");
    if (buttons[9]?.pressed) now.add("pause");
    // Track the remapped button even in play. Holding it across the transition
    // must not immediately close the menu that the same press just opened.
    // Keep confirm and the D-pad available for navigating the pause menu.
    if (
      resumeButton !== null &&
      resumeButton !== 0 &&
      (resumeButton < 12 || resumeButton > 15) &&
      buttons[resumeButton]?.pressed
    )
      now.add("resume");
    if (buttons[12]?.pressed || (axes[1] ?? 0) < -0.55) now.add("previous");
    if (buttons[13]?.pressed || (axes[1] ?? 0) > 0.55) now.add("next");
    if (buttons[14]?.pressed || (axes[0] ?? 0) < -0.55) now.add("less");
    if (buttons[15]?.pressed || (axes[0] ?? 0) > 0.55) now.add("more");
    const fresh = [...now].filter((action) => !this.held.has(action));
    this.held = now;
    return fresh;
  }
}
