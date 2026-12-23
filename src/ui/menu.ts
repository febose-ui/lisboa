import { CONTRACT_VERSION, type GeoSource } from "../contracts";
import { CREDIT_ENTRIES, uncreditedSources, type CreditEntry } from "./credits";
import { currentLocale, t, translateDynamic } from "./i18n";
import {
  getPreferences,
  GRAPHICS_OPTIONS,
  hoursForTimeOption,
  resetSave,
  setPreferences,
  storedPreferences,
  subscribePreferences,
  TIME_OPTIONS,
  timeOptionFor,
  WEATHER_OPTIONS,
  type GraphicsQuality,
  type UiPreferences,
  type WeatherKind,
} from "./preferences";
import type { Locale, UiStringKey } from "./strings";
import type { MapSettings } from "./types";

export interface ControlRow {
  readonly keys: string;
  readonly labelKey: UiStringKey;
}

export interface ControlGroup {
  readonly id: string;
  readonly titleKey: UiStringKey;
  readonly rows: readonly ControlRow[];
}

export const CONTROL_GROUPS: readonly ControlGroup[] = [
  {
    id: "on-foot",
    titleKey: "controlsOnFoot",
    rows: [
      { keys: "WASD", labelKey: "controlWalk" },
      { keys: "Shift", labelKey: "controlRun" },
      { keys: "Space", labelKey: "controlJump" },
      { keys: "Drag", labelKey: "controlLook" },
      { keys: "E", labelKey: "controlEnterCar" },
      { keys: "Q", labelKey: "controlWeapon" },
      { keys: "Click", labelKey: "controlFire" },
      { keys: "RMB", labelKey: "controlAim" },
      { keys: "R", labelKey: "controlReload" },
      { keys: "1/2", labelKey: "controlSwitchWeapon" },
    ],
  },
  {
    id: "driving",
    titleKey: "controlsDriving",
    rows: [
      { keys: "WASD", labelKey: "controlWalk" },
      { keys: "Space", labelKey: "controlHandbrake" },
      { keys: "H", labelKey: "controlHorn" },
      { keys: "L", labelKey: "controlLights" },
      { keys: "X", labelKey: "controlLookBack" },
      { keys: "B", labelKey: "controlResetCar" },
      { keys: "E", labelKey: "controlEnterCar" },
    ],
  },
  {
    id: "map",
    titleKey: "controlsMap",
    rows: [
      { keys: "M", labelKey: "controlMap" },
      { keys: "P", labelKey: "controlPhone" },
      { keys: "T", labelKey: "controlTravel" },
      { keys: "C", labelKey: "controlPhoto" },
    ],
  },
  {
    id: "radio",
    titleKey: "controlsRadio",
    rows: [
      { keys: "♪", labelKey: "controlSound" },
      { keys: "FM", labelKey: "controlRadio" },
      { keys: "›", labelKey: "controlStation" },
    ],
  },
  {
    id: "leash",
    titleKey: "controlsLeash",
    rows: [
      { keys: "G", labelKey: "controlLeash" },
      { keys: "K", labelKey: "controlKick" },
      { keys: "R", labelKey: "controlRecall" },
    ],
  },
  {
    id: "photo",
    titleKey: "controlsPhoto",
    rows: [
      { keys: "F9", labelKey: "controlPhotoMode" },
      { keys: "Drag", labelKey: "controlPhotoLook" },
      { keys: "WASD", labelKey: "controlPhotoMove" },
      { keys: "Q/E", labelKey: "controlPhotoHeight" },
      { keys: "Wheel", labelKey: "controlPhotoZoom" },
      { keys: "Z/X", labelKey: "controlPhotoFov" },
      { keys: "F", labelKey: "controlPhotoFilter" },
      { keys: "T", labelKey: "controlPhotoTime" },
      { keys: "R", labelKey: "controlPhotoWeather" },
      { keys: "C", labelKey: "controlPhotoCapture" },
    ],
  },
  {
    id: "other",
    titleKey: "controlsOther",
    rows: [
      { keys: "Esc", labelKey: "controlPause" },
      { keys: "J", labelKey: "controlMissions" },
      { keys: "F2", labelKey: "controlCleanView" },
      { keys: "V", labelKey: "controlCamera" },
      { keys: "F", labelKey: "controlBica" },
      { keys: "F", labelKey: "controlTransit" },
    ],
  },
];

export { CREDIT_ENTRIES, type CreditEntry };

export function trapFocusIndex(current: number, total: number, backwards: boolean): number {
  if (total <= 0) return -1;
  if (backwards) return current <= 0 ? total - 1 : current - 1;
  return current >= total - 1 ? 0 : current + 1;
}

type MenuView = "pause" | "settings" | "controls" | "credits";

export interface GameMenuOptions {
  readonly host?: HTMLElement;
  readonly locale?: () => Locale;
  readonly onPauseChange?: (paused: boolean) => void;
  readonly onOpenOnboarding?: () => void;
  readonly onResetSave?: () => void;
  readonly onTimeChange?: (hours: number) => void;
  readonly onWeatherChange?: (kind: WeatherKind) => void;
  readonly onMapSettingsChange?: (settings: Partial<MapSettings>) => void;
  readonly getSources?: () => readonly GeoSource[];
  readonly isFixture?: () => boolean;
}

export interface GameMenuHandle {
  readonly element: HTMLElement;
  openPause(): void;
  openSettings(): void;
  openControls(): void;
  openCredits(): void;
  close(): void;
  toggle(): void;
  isOpen(): boolean;
  dispose(): void;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(text: string, action: string, className = "menu-btn"): HTMLButtonElement {
  const node = el("button", className, text);
  node.type = "button";
  node.dataset.action = action;
  return node;
}

function segmented(
  label: string,
  entries: readonly {
    readonly value: string;
    readonly text: string;
    readonly selected: boolean;
    readonly action: string;
  }[],
): HTMLElement {
  const field = el("div", "menu-field");
  field.append(el("span", "menu-field-label", label));
  const row = el("div", "menu-seg");
  for (const entry of entries) {
    const node = button(entry.text, entry.action, "menu-seg-btn");
    node.dataset.value = entry.value;
    node.setAttribute("aria-pressed", String(entry.selected));
    row.append(node);
  }
  field.append(row);
  return field;
}

export function createGameMenu(options: GameMenuOptions = {}): GameMenuHandle {
  const host = options.host ?? document.body;
  const locale = options.locale ?? currentLocale;
  const root = el("div", "game-menu");
  root.hidden = true;
  const overlay = el("div", "game-menu-overlay");
  const panel = el("section", "game-menu-panel");
  panel.tabIndex = -1;
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-modal", "true");
  panel.setAttribute("aria-labelledby", "game-menu-title");
  overlay.append(panel);
  root.append(overlay);
  host.append(root);

  let open = false;
  let view: MenuView = "pause";
  let confirmReset = false;
  let previousFocus: HTMLElement | null = null;
  let previousFocusKeyboard = false;
  let soundButton: HTMLButtonElement | null = null;
  let radioButton: HTMLButtonElement | null = null;
  let stationButton: HTMLButtonElement | null = null;
  let soundNote: HTMLElement | null = null;
  let nowPlaying: HTMLElement | null = null;

  const focusables = (): HTMLElement[] =>
    [...panel.querySelectorAll<HTMLElement>("button, a[href], select, [tabindex]")].filter(
      (node) =>
        !node.hasAttribute("disabled") &&
        !node.hasAttribute("hidden") &&
        node.getAttribute("tabindex") !== "-1" &&
        !node.closest("[hidden]"),
    );

  const focusFirst = (): void => {
    const first = panel.querySelector<HTMLElement>("[data-autofocus]") ?? focusables()[0];
    (first ?? panel).focus({ preventScroll: true });
  };

  const focusAction = (action: string, value?: string): void => {
    const selector = value
      ? `[data-action="${action}"][data-value="${value}"]`
      : `[data-action="${action}"]`;
    const target = panel.querySelector<HTMLElement>(selector) ?? focusables()[0] ?? panel;
    target.focus({ preventScroll: true });
  };

  const applyGraphics = (quality: GraphicsQuality): void => {
    setPreferences({ graphics: quality });
    const select = document.querySelector<HTMLSelectElement>("#graphics-mode");
    if (select) {
      select.value = quality;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    }
  };

  const applyTime = (hours: number): void => {
    setPreferences({ timeOfDay: hours });
    const select = document.querySelector<HTMLSelectElement>("#time-mode");
    if (select) {
      select.value = String(hours);
      select.dispatchEvent(new Event("change", { bubbles: true }));
    }
    options.onTimeChange?.(hours);
  };

  const applyWeather = (kind: WeatherKind): void => {
    setPreferences({ weather: kind });
    const select = document.querySelector<HTMLSelectElement>("#weather-mode");
    if (select) {
      select.value = kind;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    }
    options.onWeatherChange?.(kind);
  };

  const applyMapSettings = (patch: Partial<MapSettings>): void => {
    const preferencePatch: { -readonly [K in keyof UiPreferences]?: UiPreferences[K] } = {};
    if (patch.locale !== undefined) preferencePatch.locale = patch.locale;
    if (patch.minimap !== undefined) preferencePatch.minimap = patch.minimap;
    if (patch.theme !== undefined) preferencePatch.mapTheme = patch.theme;
    if (patch.units !== undefined) preferencePatch.units = patch.units;
    if (patch.oneWayArrows !== undefined) preferencePatch.oneWayArrows = patch.oneWayArrows;
    if (patch.labels !== undefined) preferencePatch.showLabels = patch.labels;
    setPreferences(preferencePatch);
    window.dispatchEvent(new CustomEvent("lisboa:map-settings", { detail: patch }));
    options.onMapSettingsChange?.(patch);
  };

  const syncSound = (): void => {
    if (view !== "settings") return;
    const sound = document.querySelector<HTMLButtonElement>("#sound-toggle");
    const radio = document.querySelector<HTMLButtonElement>("#radio-toggle");
    const station = document.querySelector<HTMLButtonElement>("#radio-station");
    const program = document.querySelector<HTMLElement>("#radio-program");
    const available = Boolean(sound && !sound.hidden);
    if (soundNote) soundNote.hidden = available;
    if (soundButton) {
      soundButton.hidden = !available;
      if (sound) {
        soundButton.textContent = t(
          sound.getAttribute("aria-pressed") === "true" ? "soundMute" : "soundEnable",
        );
        soundButton.disabled = sound.disabled;
      }
    }
    if (radioButton) {
      radioButton.hidden = !available;
      if (radio) {
        radioButton.textContent = t(
          radio.getAttribute("aria-pressed") === "true" ? "radioOn" : "radioOff",
        );
        radioButton.disabled = radio.disabled;
      }
    }
    if (stationButton) {
      stationButton.hidden = !available || !station || station.hidden;
      stationButton.textContent = t("radioNext");
      stationButton.disabled = !station || station.disabled;
    }
    if (nowPlaying) {
      const text = program?.textContent?.trim() ?? "";
      nowPlaying.textContent =
        available && text
          ? t("radioNowPlaying", { station: translateDynamic(text, locale()) })
          : "";
      nowPlaying.hidden = !nowPlaying.textContent;
    }
  };

  const renderHeader = (titleKey: UiStringKey): HTMLElement => {
    const header = el("header", "game-menu-head");
    const copy = el("div");
    copy.append(el("p", "game-menu-kicker", "LISBOA"), el("h2", undefined, t(titleKey)));
    copy.querySelector("h2")!.id = "game-menu-title";
    const actions = el("div", "game-menu-head-actions");
    if (view !== "pause") {
      const back = button(`← ${t("back")}`, "back", "menu-btn ghost");
      back.setAttribute("aria-label", t("back"));
      back.dataset.autofocus = "true";
      actions.append(back);
    }
    const close = button("×", "close", "game-menu-close");
    close.setAttribute("aria-label", t("close"));
    actions.append(close);
    header.append(copy, actions);
    return header;
  };

  const renderPause = (): void => {
    panel.append(renderHeader("pause"));
    const body = el("div", "game-menu-body");
    body.append(el("p", "game-menu-subtitle", t("pauseSubtitle")));
    const menu = el("div", "game-menu-list");
    const resume = button(t("resume"), "resume", "menu-btn primary");
    resume.dataset.autofocus = "true";
    const settings = button(t("settings"), "open-settings");
    const controls = button(t("controls"), "open-controls");
    const credits = button(t("credits"), "open-credits");
    const howTo = button(t("howToPlay"), "how-to-play");
    const reset = button(t("resetSave"), "reset-save", "menu-btn danger");
    menu.append(resume, settings, controls, credits, howTo, reset);
    body.append(menu);
    if (confirmReset) {
      const warning = el("div", "game-menu-confirm");
      warning.append(
        el("p", "game-menu-warning", t("resetSaveWarning")),
        (() => {
          const row = el("div", "game-menu-confirm-actions");
          row.append(
            button(t("resetSaveConfirm"), "confirm-reset", "menu-btn danger"),
            button(t("resetSaveCancel"), "cancel-reset", "menu-btn ghost"),
          );
          return row;
        })(),
      );
      body.append(warning);
    }
    body.append(el("p", "game-menu-hint", t("pauseHint")));
    panel.append(body);
  };

  const renderSettings = (): void => {
    panel.append(renderHeader("settingsTitle"));
    const body = el("div", "game-menu-body");
    const prefs = getPreferences();
    const graphicsSelect = document.querySelector<HTMLSelectElement>("#graphics-mode");
    const timeSelect = document.querySelector<HTMLSelectElement>("#time-mode");
    const weatherSelect = document.querySelector<HTMLSelectElement>("#weather-mode");
    const currentGraphics =
      graphicsSelect && !graphicsSelect.hidden ? graphicsSelect.value : prefs.graphics;
    const currentHours =
      timeSelect && !timeSelect.hidden ? Number(timeSelect.value) : prefs.timeOfDay;
    const currentWeather =
      weatherSelect && !weatherSelect.hidden ? weatherSelect.value : prefs.weather;
    const language = segmented(t("language"), [
      { value: "pt-PT", text: "Português", selected: prefs.locale === "pt-PT", action: "locale" },
      { value: "en", text: "English", selected: prefs.locale === "en", action: "locale" },
    ]);
    body.append(language);

    const graphics = segmented(
      t("settingsGraphics"),
      GRAPHICS_OPTIONS.map((quality) => ({
        value: quality,
        text: t(
          quality === "cinematic"
            ? "graphicsCinematic"
            : quality === "balanced"
              ? "graphicsBalanced"
              : "graphicsFast",
        ),
        selected: currentGraphics === quality,
        action: "graphics",
      })),
    );
    body.append(graphics, el("p", "game-menu-note", t("graphicsNote")));

    const time = segmented(
      t("settingsTime"),
      TIME_OPTIONS.map((option) => ({
        value: option.id,
        text: t(
          option.id === "morning"
            ? "timeMorning"
            : option.id === "afternoon"
              ? "timeAfternoon"
              : option.id === "sunset"
                ? "timeSunset"
                : "timeNight",
        ),
        selected: timeOptionFor(currentHours) === option.id,
        action: "time",
      })),
    );
    body.append(time);

    const weather = segmented(
      t("settingsWeather"),
      WEATHER_OPTIONS.map((kind) => ({
        value: kind,
        text: t(
          kind === "clear"
            ? "weatherClear"
            : kind === "cloudy"
              ? "weatherCloudy"
              : kind === "rain"
                ? "weatherRain"
                : "weatherFog",
        ),
        selected: currentWeather === kind,
        action: "weather",
      })),
    );
    body.append(weather);

    const soundSection = el("section", "game-menu-section");
    soundSection.append(el("h3", "menu-field-label", t("settingsSound")));
    soundNote = el("p", "game-menu-note", t("soundUnavailable"));
    soundButton = button(t("soundEnable"), "sound-toggle");
    radioButton = button(t("radioOff"), "radio-toggle");
    stationButton = button(t("radioNext"), "radio-station");
    nowPlaying = el("p", "game-menu-note");
    const soundRow = el("div", "menu-seg");
    soundRow.append(soundButton, radioButton, stationButton);
    soundSection.append(soundNote, soundRow, nowPlaying);
    body.append(soundSection);

    const mapSection = el("section", "game-menu-section");
    mapSection.append(el("h3", "menu-field-label", t("hudMapSettings")));
    mapSection.append(
      segmented(t("minimapRotation"), [
        {
          value: "north",
          text: t("northUp"),
          selected: prefs.minimap === "north",
          action: "minimap",
        },
        {
          value: "heading",
          text: t("headingUp"),
          selected: prefs.minimap === "heading",
          action: "minimap",
        },
      ]),
      segmented(t("mapStyle"), [
        {
          value: "light",
          text: t("styleLight"),
          selected: prefs.mapTheme === "light",
          action: "map-theme",
        },
        {
          value: "dark",
          text: t("styleDark"),
          selected: prefs.mapTheme === "dark",
          action: "map-theme",
        },
      ]),
      segmented(t("units"), [
        { value: "metric", text: t("metric"), selected: prefs.units === "metric", action: "units" },
        {
          value: "imperial",
          text: t("imperial"),
          selected: prefs.units === "imperial",
          action: "units",
        },
      ]),
    );
    const toggles = el("div", "menu-seg");
    const arrows = button(t("showArrows"), "toggle-arrows", "menu-seg-btn");
    arrows.setAttribute("aria-pressed", String(prefs.oneWayArrows));
    const labels = button(t("showLabels"), "toggle-labels", "menu-seg-btn");
    labels.setAttribute("aria-pressed", String(prefs.showLabels));
    toggles.append(arrows, labels);
    mapSection.append(toggles);
    body.append(mapSection);
    panel.append(body);
    syncSound();
  };

  const renderControls = (): void => {
    panel.append(renderHeader("controlsTitle"));
    const body = el("div", "game-menu-body");
    for (const group of CONTROL_GROUPS) {
      const section = el("section", "game-menu-section");
      section.append(el("h3", "menu-field-label", t(group.titleKey)));
      const list = el("div", "menu-control-list");
      for (const row of group.rows) {
        const item = el("div", "menu-control-row");
        const keys = el("span", "menu-keys");
        keys.append(el("kbd", undefined, row.keys));
        item.append(keys, el("span", undefined, t(row.labelKey)));
        list.append(item);
      }
      section.append(list);
      body.append(section);
    }
    body.append(el("p", "game-menu-note", t("controlTouch")));
    panel.append(body);
  };

  const renderCredits = (): void => {
    panel.append(renderHeader("credits"));
    const body = el("div", "game-menu-body");
    body.append(el("p", "game-menu-note", t("creditsIntro")));
    const list = el("div", "menu-credit-list");
    for (const entry of CREDIT_ENTRIES) {
      const card = el("article", "menu-credit");
      const heading = el("h3", undefined, t(entry.nameKey));
      card.append(heading, el("p", undefined, t(entry.valueKey)));
      const meta = el("p", "game-menu-note", t("sourceLicence", { licence: t(entry.licenceKey) }));
      card.append(meta);
      if (entry.url) {
        const link = el("a", "menu-credit-link", t("openSource"));
        link.href = entry.url;
        link.target = "_blank";
        link.rel = "noreferrer noopener";
        card.append(link);
      }
      list.append(card);
    }
    body.append(list);
    const sources = uncreditedSources(options.getSources?.() ?? []);
    if (sources.length > 0) {
      body.append(el("h3", "menu-field-label", t("creditsManifestSources")));
      const sourceList = el("ul", "menu-source-list");
      for (const source of sources) {
        const item = el("li");
        if (source.url) {
          const link = el("a", undefined, source.name);
          link.href = source.url;
          link.target = "_blank";
          link.rel = "noreferrer noopener";
          item.append(link);
        } else {
          item.append(el("strong", undefined, source.name));
        }
        item.append(
          el("p", "game-menu-note", source.attribution),
          el("p", "game-menu-note", t("sourceLicence", { licence: source.license })),
        );
        sourceList.append(item);
      }
      body.append(sourceList);
    }
    body.append(
      el("p", "game-menu-note", `${t("contract")} ${CONTRACT_VERSION}`),
      el("p", "game-menu-note", t("gameAssetsValue")),
    );
    if (options.isFixture?.()) body.append(el("p", "game-menu-note", t("fixtureNotice")));
    panel.append(body);
  };

  const render = (focus?: { action?: string; value?: string; first?: boolean }): void => {
    const active = document.activeElement;
    const activeAction =
      active instanceof HTMLElement && panel.contains(active)
        ? active.dataset.action
        : focus?.action;
    const activeValue =
      active instanceof HTMLElement && panel.contains(active) ? active.dataset.value : focus?.value;
    panel.replaceChildren();
    panel.dataset.view = view;
    if (view === "pause") renderPause();
    else if (view === "settings") renderSettings();
    else if (view === "controls") renderControls();
    else renderCredits();
    if (focus?.first) focusFirst();
    else if (focus?.action) focusAction(focus.action, focus.value);
    else if (activeAction) focusAction(activeAction, activeValue);
    else focusFirst();
  };

  const setPaused = (paused: boolean): void => {
    options.onPauseChange?.(paused);
  };

  const openView = (next: MenuView): void => {
    if (!open) {
      const game = document.querySelector<HTMLElement>("#game");
      if (game && game.dataset.state !== "ready") return;
      open = true;
      previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      previousFocusKeyboard = previousFocus?.matches(":focus-visible") ?? false;
      root.hidden = false;
      document.body.classList.add("menu-open");
      setPaused(true);
    }
    view = next;
    confirmReset = false;
    render({ first: true });
  };

  const close = (): void => {
    if (!open) return;
    open = false;
    root.hidden = true;
    document.body.classList.remove("menu-open");
    confirmReset = false;
    setPaused(false);
    // Restoring a pointer-focused trigger during a keyboard Escape would make
    // it match :focus-visible and hand the next Tab to the HUD ring instead of
    // the game (the character wheel).
    if (previousFocusKeyboard && previousFocus?.isConnected) {
      previousFocus.focus({ preventScroll: true });
    }
    previousFocus = null;
    previousFocusKeyboard = false;
  };

  const handleAction = (action: string, target: HTMLElement): void => {
    const value = target.dataset.value;
    switch (action) {
      case "resume":
      case "close":
        close();
        break;
      case "back":
        view = "pause";
        confirmReset = false;
        render({ first: true });
        break;
      case "open-settings":
        view = "settings";
        render({ first: true });
        break;
      case "open-controls":
        view = "controls";
        render({ first: true });
        break;
      case "open-credits":
        view = "credits";
        render({ first: true });
        break;
      case "how-to-play":
        close();
        options.onOpenOnboarding?.();
        break;
      case "reset-save":
        confirmReset = true;
        render({ action: "confirm-reset" });
        break;
      case "cancel-reset":
        confirmReset = false;
        render({ action: "reset-save" });
        break;
      case "confirm-reset":
        resetSave();
        if (options.onResetSave) options.onResetSave();
        else location.reload();
        break;
      case "locale":
        if (value === "pt-PT" || value === "en") setPreferences({ locale: value });
        render({ action, value });
        break;
      case "graphics":
        if (value === "cinematic" || value === "balanced" || value === "fast") applyGraphics(value);
        render({ action, value });
        break;
      case "time":
        if (
          value === "morning" ||
          value === "afternoon" ||
          value === "sunset" ||
          value === "night"
        ) {
          applyTime(hoursForTimeOption(value));
        }
        render({ action, value });
        break;
      case "weather":
        if (value === "clear" || value === "cloudy" || value === "rain" || value === "fog") {
          applyWeather(value);
        }
        render({ action, value });
        break;
      case "sound-toggle":
        document.querySelector<HTMLButtonElement>("#sound-toggle")?.click();
        syncSound();
        break;
      case "radio-toggle":
        document.querySelector<HTMLButtonElement>("#radio-toggle")?.click();
        syncSound();
        break;
      case "radio-station":
        document.querySelector<HTMLButtonElement>("#radio-station")?.click();
        syncSound();
        break;
      case "minimap":
        if (value === "north" || value === "heading") applyMapSettings({ minimap: value });
        render({ action, value });
        break;
      case "map-theme":
        if (value === "light" || value === "dark") applyMapSettings({ theme: value });
        render({ action, value });
        break;
      case "units":
        if (value === "metric" || value === "imperial") applyMapSettings({ units: value });
        render({ action, value });
        break;
      case "toggle-arrows":
        applyMapSettings({ oneWayArrows: !getPreferences().oneWayArrows });
        render({ action });
        break;
      case "toggle-labels":
        applyMapSettings({ labels: !getPreferences().showLabels });
        render({ action });
        break;
      default:
        break;
    }
  };

  const onClick = (event: MouseEvent): void => {
    const target =
      event.target instanceof Element ? event.target.closest<HTMLElement>("[data-action]") : null;
    if (!target || !panel.contains(target)) return;
    handleAction(target.dataset.action ?? "", target);
  };
  root.addEventListener("click", onClick);

  const onOverlayClick = (event: MouseEvent): void => {
    if (event.target === overlay) close();
  };
  overlay.addEventListener("click", onOverlayClick);

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!open) return;
    if (event.key === "Escape") {
      if (event.repeat) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (confirmReset) {
        confirmReset = false;
        render({ action: "reset-save" });
      } else if (view !== "pause") {
        view = "pause";
        render({ first: true });
      } else {
        close();
      }
      return;
    }
    if (event.key === "Tab") {
      const items = focusables();
      if (items.length === 0) {
        event.preventDefault();
        return;
      }
      const current = items.indexOf(document.activeElement as HTMLElement);
      const next = trapFocusIndex(current, items.length, event.shiftKey);
      const target = items[next];
      if (target) target.focus({ preventScroll: true });
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  };
  window.addEventListener("keydown", onKeyDown, true);

  // The game loop reads the clock defaults on boot, so a saved time of day
  // and weather are applied here once the shell exists.
  const stored = storedPreferences();
  if (stored.timeOfDay !== undefined) applyTime(stored.timeOfDay);
  if (stored.weather !== undefined) applyWeather(stored.weather);

  const soundControls = document.querySelector<HTMLElement>("#sound-controls");
  const soundObserver = new MutationObserver(() => syncSound());
  if (soundControls) {
    soundObserver.observe(soundControls, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["aria-pressed", "hidden", "disabled"],
      characterData: true,
    });
  }

  let lastLocale = locale();
  const unsubscribe = subscribePreferences((preferences) => {
    if (preferences.locale !== lastLocale) {
      lastLocale = preferences.locale;
      if (open) render();
    }
  });

  return {
    element: root,
    openPause() {
      openView("pause");
    },
    openSettings() {
      openView("settings");
    },
    openControls() {
      openView("controls");
    },
    openCredits() {
      openView("credits");
    },
    close,
    toggle() {
      if (open) close();
      else openView("pause");
    },
    isOpen: () => open,
    dispose() {
      window.removeEventListener("keydown", onKeyDown, true);
      root.removeEventListener("click", onClick);
      overlay.removeEventListener("click", onOverlayClick);
      soundObserver.disconnect();
      unsubscribe();
      root.remove();
      document.body.classList.remove("menu-open");
    },
  };
}
