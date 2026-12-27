import { STRINGS } from "./strings";
import { PROGRESS_KEYS } from "../game/progress";
import { keyboardFocus } from "./dialog-focus";
import { boundKey, browserShortcut, gameplayCode, PadCommands } from "../player/controls";
import { fillHowToPlay } from "./how-to-play";
import { CITY_CHOICES } from "./play-labels";
import { settingsControls, settingsNav, settingsPanels, SETTINGS_COPY } from "./settings-controls";
import "./settings-controls.css";
import {
  GAME_SETTINGS_KEY,
  MenuGamepad,
  type GameLanguage,
  type GameQuality,
  type GameSettings,
} from "./game-settings";
import type { GeoSource } from "../contracts";

type Screen =
  "title" | "pause" | "settings" | "credits" | "missions" | "help" | "restart" | "erase";
type Copy = readonly [en: string, pt: string];

export const WORDS: Readonly<Record<string, Copy>> = {
  ...SETTINGS_COPY,
  frameRateCap: [STRINGS.en.frameRateCap, STRINGS["pt-PT"].frameRateCap],
  filmGrain: [STRINGS.en.filmGrain, STRINGS["pt-PT"].filmGrain],
  vignette: [STRINGS.en.vignette, STRINGS["pt-PT"].vignette],
  motionBlur: [STRINGS.en.motionBlur, STRINGS["pt-PT"].motionBlur],
  distantBlur: [STRINGS.en.distantBlur, STRINGS["pt-PT"].distantBlur],
  benchmark: [STRINGS.en.rerunBenchmark, STRINGS["pt-PT"].rerunBenchmark],
  auto: [STRINGS.en.graphicsAuto, STRINGS["pt-PT"].graphicsAuto],
  custom: [STRINGS.en.graphicsCustom, STRINGS["pt-PT"].graphicsCustom],
  tagline: [
    "An original adventure through the streets of Lisbon.",
    "Uma aventura original pelas ruas de Lisboa.",
  ],
  newGame: ["New game", "Novo jogo"],
  help: ["How to play", "Como jogar"],
  photo: ["Photo mode", "Modo fotografia"],
  restart: ["Start again?", "Começar de novo?"],
  restartHelp: [
    "A new game replaces your automatic save. A save made in Missions is kept.",
    "Um novo jogo substitui a gravação automática. Uma gravação feita em Missões é mantida.",
  ],
  restartConfirm: ["Start again", "Começar de novo"],
  erase: ["Erase all progress?", "Apagar todo o progresso?"],
  eraseWarning: [
    "You will lose all mission, character and collection progress. The game will restart. This cannot be undone.",
    "Perderá todo o progresso das missões, das personagens e das coleções. O jogo será reiniciado. Esta ação é irreversível.",
  ],
  eraseError: [
    "Could not erase progress. Check browser storage permissions.",
    "Não foi possível apagar o progresso. Verifique as permissões de armazenamento do navegador.",
  ],
  cancel: ["Cancel", "Cancelar"],
  timeOfDay: CITY_CHOICES["time-mode"].label,
  weather: CITY_CHOICES["weather-mode"].label,
  viewpoint: ["Camera view", "Vista"],
  continue: ["Continue", "Continuar"],
  settings: ["Settings", "Definições"],
  paused: ["Paused", "Em pausa"],
  resume: ["Resume", "Retomar"],
  back: ["Back", "Voltar"],
  language: ["Language", "Idioma"],
  quality: ["Graphics", "Gráficos"],
  recommended: ["Recommended graphics", "Gráficos recomendados"],
  ultra: ["Ultra", "Ultra"],
  high: ["High", "Alto"],
  medium: ["Medium", "Médio"],
  low: ["Low", "Baixo"],
  volume: ["Volume", "Volume"],
  renderScale: ["Render scale", "Escala de renderização"],
  brightness: ["Brightness", "Brilho"],
  colourLook: ["Colour look", "Cor cinematográfica"],
  antiAliasing: ["Anti-aliasing", "Anti-aliasing"],
  aaAuto: ["Automatic", "Automático"],
  aaOff: ["Off", "Desligado"],
  lookLisboa: ["Lisboa", "Lisboa"],
  lookNatural: ["Natural", "Natural"],
  lookGolden: ["Golden", "Dourado"],
  lookNoir: ["Noir night", "Noite noir"],
  sensitivity: ["Look sensitivity", "Sensibilidade da câmara"],
  deadzone: ["Controller dead zone", "Zona morta do comando"],
  invert: ["Invert vertical look", "Inverter eixo vertical"],
  city: ["City", "Cidade"],
  credits: ["Credits", "Créditos"],
  missions: ["Missions", "Missões"],
  sound: ["Sound and radio", "Som e rádio"],
  artwork: [
    "Original LISBOA models, scenery, music and synthesized voices. Rádio Vaga, Rádio Mirante, Linha Noite, Costa Lenta and Pátio.",
    "Modelos, cenários, música e vozes sintetizadas originais de LISBOA. Rádio Vaga, Rádio Mirante, Linha Noite, Costa Lenta e Pátio.",
  ],
  sources: ["Map and elevation sources", "Fontes cartográficas e de altitude"],
};

export function translate(language: GameLanguage, en: string, pt: string): string {
  return language === "pt-PT" ? pt : en;
}

interface Options {
  readonly game: HTMLElement;
  readonly initial: GameSettings;
  readonly savedQuality: GameQuality | undefined;
  readonly startOnTitle: boolean;
  readonly sources: readonly GeoSource[];
  readonly hasSave: () => boolean;
  readonly onStart: (load: boolean) => void;
  readonly onPause: (paused: boolean) => void;
  readonly onBenchmark: () => void;
  readonly onSettings: (settings: GameSettings, field: string) => void;
  readonly closeMap: () => boolean;
}

export function createGameShell(options: Options) {
  const panel = document.createElement("section");
  panel.className = "game-menu";
  panel.hidden = true;
  panel.innerHTML = `
    <div class="game-menu-panel" role="dialog" aria-modal="true" aria-labelledby="menu-heading">
      <section data-view="title">
        <h1 class="game-menu-title" id="menu-heading">LISBOA</h1>
        <p class="game-menu-tagline" data-copy="tagline"></p>
        <div class="game-menu-actions">
          <button type="button" data-action="continue" data-copy="continue"></button>
          <button type="button" data-action="new" data-copy="newGame"></button>
          <button type="button" data-action="settings" data-copy="settings"></button>
          <button type="button" data-action="help" data-copy="help"></button>
          <button type="button" data-action="credits" data-copy="credits"></button>
        </div>
        <p class="graphics-tip" hidden><span data-copy="recommended"></span> · <strong></strong></p>
      </section>
      <section data-view="pause" hidden>
        <h2 data-copy="paused"></h2>
        <div class="game-menu-actions">
          <button type="button" data-action="resume" data-copy="resume"></button>
          <button type="button" data-action="missions" data-copy="missions" hidden></button>
          <button type="button" data-action="settings" data-copy="settings"></button>
          <button type="button" data-action="photo" data-copy="photo"></button>
          <button type="button" data-action="help" data-copy="help"></button>
          <button type="button" data-action="credits" data-copy="credits"></button>
        </div>
        <div class="game-menu-sound" hidden><h3 data-copy="sound"></h3></div>
      </section>
      <section data-view="restart" hidden>
        <h2 data-copy="restart"></h2>
        <p data-copy="restartHelp"></p>
        <div class="game-menu-actions">
          <button type="button" data-action="back" data-copy="back"></button>
          <button type="button" data-action="restart" data-copy="restartConfirm"></button>
        </div>
      </section>
      <section data-view="erase" hidden>
        <h2 data-copy="erase"></h2>
        <p data-copy="eraseWarning"></p>
        <p role="alert" data-copy="eraseError" hidden></p>
        <div class="game-menu-actions">
          <button type="button" data-action="back" data-copy="cancel"></button>
          <button type="button" data-action="confirm-reset" data-copy="resetSave"></button>
        </div>
      </section>
      <section data-view="help" hidden>
        <header class="game-settings-header">
          <h2 data-copy="help"></h2>
          <button type="button" data-action="back" data-copy="back"></button>
        </header>
        <dl class="game-help"></dl>
      </section>
      <section data-view="missions" hidden>
        <header class="game-settings-header">
          <h2 data-copy="missions"></h2>
          <button type="button" data-action="back" data-copy="back"></button>
        </header>
      </section>
      <section data-view="settings" hidden>
        <header class="game-settings-header">
          <h2 data-copy="settings"></h2>
          <button type="button" data-action="back" data-copy="back"></button>
        </header>
        ${settingsNav}
        ${settingsPanels}
      </section>
      <section data-view="credits" hidden>
        <header class="game-settings-header">
          <h2 data-copy="credits"></h2>
          <button type="button" data-action="back" data-copy="back"></button>
        </header>
        <p data-copy="artwork"></p>
        <h3 data-copy="sources"></h3>
        <ul class="game-credit-sources"></ul>
      </section>
    </div>`;
  options.game.append(panel);
  const views = [...panel.querySelectorAll<HTMLElement>("[data-view]")];
  const copy = [...panel.querySelectorAll<HTMLElement>("[data-copy]")];
  const fields = [...panel.querySelectorAll<HTMLInputElement | HTMLSelectElement>("[name]")];
  const tip = panel.querySelector<HTMLElement>(".graphics-tip")!;
  const continueButton = panel.querySelector<HTMLButtonElement>('[data-action="continue"]')!;
  const dialog = panel.querySelector<HTMLElement>('[role="dialog"]')!;
  const pad = new MenuGamepad();
  const creditList = panel.querySelector(".game-credit-sources")!;
  for (const { name, url, license, attribution } of options.sources) {
    const item = document.createElement("li");
    const link = document.createElement("a");
    link.href = url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = name;
    const detail = document.createElement("span");
    detail.textContent = `${attribution} · ${license}`;
    item.append(link, detail);
    creditList.append(item);
  }
  options.game.dataset.screen = "play";
  const city = panel.querySelector<HTMLElement>(".game-city-settings");
  if (city && options.game.dataset.developer === "false") {
    city.hidden = false;
    for (const [id, key] of [
      ["view-mode", "viewpoint"],
      ["time-mode", "timeOfDay"],
      ["weather-mode", "weather"],
    ] as const) {
      const control = document.getElementById(id);
      if (!control) continue;
      const row = document.createElement("label");
      const name = document.createElement("span");
      name.dataset.copy = key;
      copy.push(name);
      row.append(name, control);
      city.append(row);
    }
  }
  // Players get a clean HUD: missions and sound live in the pause menu (R7 C7).
  // Developer and QA sessions keep them on screen, where the smokes drive them.
  if (options.game.dataset.developer === "false") {
    const missions = document.getElementById("mission-panel");
    const missionsView = panel.querySelector<HTMLElement>('[data-view="missions"]');
    if (missions instanceof HTMLDetailsElement && missionsView) {
      missions.open = true;
      missionsView.append(missions);
      panel.querySelector<HTMLElement>('[data-action="missions"]')?.removeAttribute("hidden");
    }
    const sound = document.getElementById("sound-controls");
    const soundSlot = panel.querySelector<HTMLElement>(".game-menu-sound");
    if (sound && soundSlot) {
      soundSlot.append(sound);
      soundSlot.hidden = false;
    }
    document.getElementById("credits")?.setAttribute("data-moved", "");
  }
  let settings = options.initial;
  const padCommands = new PadCommands();
  const useKeyboard = (event: Event) => {
    if (event.isTrusted && options.game.dataset.gamepad) delete options.game.dataset.gamepad;
  };
  window.addEventListener("keydown", useKeyboard, true);
  window.addEventListener("pointerdown", useKeyboard, true);
  options.game.addEventListener("click", (event) => {
    if (!event.detail || !(event.target instanceof Element)) return;
    const button = event.target.closest<HTMLButtonElement>(".hud button, .hud-secondary button");
    if (button === document.activeElement) button?.blur();
  });
  const remap = settingsControls(panel, (bindings) => {
    settings = { ...settings, bindings };
    saveSettings();
    localize();
    options.onSettings(settings, "bindings");
  });
  let savedQuality = options.savedQuality;
  function saveSettings() {
    try {
      localStorage.setItem(
        GAME_SETTINGS_KEY,
        JSON.stringify({ ...settings, quality: savedQuality }),
      );
    } catch {
      // The settings still apply for the current browser session.
    }
  }
  let screen: Screen | undefined;
  let menuReturn: Screen = "pause";
  let priorFocus: HTMLElement | null = null;
  const { game } = options;
  let tap: PointerEvent | undefined;
  game.addEventListener("pointerdown", (event) => {
    if (
      !game.dataset.cleanView ||
      !(event.target instanceof HTMLCanvasElement) ||
      event.button !== 0
    )
      return;
    tap = event;
    if (game.dataset.weaponState === "ready") event.preventDefault();
  });
  game.addEventListener("pointermove", (event) => {
    if (
      tap?.pointerId === event.pointerId &&
      Math.hypot(event.clientX - tap.clientX, event.clientY - tap.clientY) > 6
    )
      tap = undefined;
  });
  game.addEventListener("pointercancel", () => {
    tap = undefined;
  });
  game.addEventListener("pointerup", (event) => {
    if (tap?.pointerId === event.pointerId) delete game.dataset.cleanView;
    tap = undefined;
  });

  function localize() {
    document.documentElement.lang = settings.language;
    for (const element of copy) {
      const phrase = WORDS[element.dataset.copy ?? ""];
      if (phrase) element.textContent = translate(settings.language, ...phrase);
    }
    tip.hidden = Boolean(savedQuality) || options.hasSave();
    tip.querySelector("strong")!.textContent = translate(
      settings.language,
      ...WORDS[settings.quality]!,
    );
    for (const field of fields) {
      const value =
        field.name === "quality"
          ? (settings.qualityMode ?? settings.quality)
          : settings[field.name as keyof GameSettings];
      if (field instanceof HTMLInputElement && field.type === "checkbox")
        field.checked = Boolean(value);
      else field.value = String(value);
    }
    remap.sync(settings.bindings, settings.language);
    fillHelp();
  }
  function fillHelp() {
    fillHowToPlay(panel.querySelector<HTMLElement>(".game-help")!, settings.language, {
      touch: document.body.classList.contains("touch"),
      pad: options.game.dataset.gamepad === "true",
    });
  }

  function focusable() {
    const view = views.find(({ dataset }) => dataset.view === screen);
    return [
      ...(view?.querySelectorAll<HTMLElement>("button, input, select, a[href]") ?? []),
    ].filter((element) => !element.closest("[hidden]") && !element.hasAttribute("disabled"));
  }

  function show(next?: Screen) {
    if (!screen && next) priorFocus = keyboardFocus();
    remap.cancel();
    screen = next;
    dialog.scrollTop = 0;
    if (next === "help") fillHelp();
    panel.hidden = !screen;
    panel.dataset.screen = screen ?? "";
    options.game.dataset.screen = screen ?? "play";
    for (const view of views) view.hidden = view.dataset.view !== screen;
    continueButton.hidden = !options.hasSave();
    for (const previous of panel.querySelectorAll("#menu-heading")) previous.removeAttribute("id");
    const heading = views.find(({ dataset }) => dataset.view === screen)?.querySelector("h1, h2");
    dialog.removeAttribute("aria-labelledby");
    if (heading) {
      heading.id = "menu-heading";
      dialog.setAttribute("aria-labelledby", heading.id);
    }
    options.onPause(Boolean(screen));
    if (screen) focusable()[0]?.focus({ preventScroll: true });
    else if (priorFocus?.isConnected) priorFocus.focus({ preventScroll: true });
  }

  function back() {
    if (screen === "missions") show("pause");
    else if (screen === "erase") {
      show("settings");
      panel.querySelector<HTMLButtonElement>('[data-action="reset-save"]')!.focus();
    } else if (screen === "restart") show("title");
    else if (screen === "settings" || screen === "credits" || screen === "help") show(menuReturn);
    else if (screen === "pause") show();
    else if (!screen && !options.closeMap()) show("pause");
  }

  panel.addEventListener("click", (event) => {
    // Starting, retrying or loading a mission goes straight back to the street.
    if (
      screen === "missions" &&
      event.target instanceof Element &&
      event.target.closest("#mission-start, #mission-retry, #mission-load")
    ) {
      show();
      return;
    }
    const target = event.target instanceof Element ? event.target.closest("[data-action]") : null;
    switch (target?.getAttribute("data-action")) {
      case "reset-save":
        panel.querySelector<HTMLElement>('[data-copy="eraseError"]')!.hidden = true;
        show("erase");
        break;
      case "confirm-reset":
        if (screen !== "erase") break;
        try {
          for (const key of Object.values(PROGRESS_KEYS)) localStorage.removeItem(key);
          location.reload();
        } catch {
          panel.querySelector<HTMLElement>('[data-copy="eraseError"]')!.hidden = false;
        }
        break;
      case "missions":
        show("missions");
        break;
      case "benchmark":
        options.onBenchmark();
        break;
      case "new":
        if (options.hasSave()) {
          show("restart");
          break;
        }
        options.onStart(false);
        show();
        break;
      case "restart":
      case "continue":
        options.onStart(target.getAttribute("data-action") === "continue");
        show();
        break;
      case "photo":
        show();
        window.dispatchEvent(new KeyboardEvent("keydown", { code: boundKey("KeyO") }));
        window.dispatchEvent(new KeyboardEvent("keyup", { code: boundKey("KeyO") }));
        break;
      case "resume":
        show();
        break;
      case "settings":
        menuReturn = screen === "title" ? "title" : "pause";
        show("settings");
        break;
      case "help":
        menuReturn = screen === "title" ? "title" : "pause";
        show("help");
        break;
      case "credits":
        menuReturn = screen === "title" ? "title" : "pause";
        show("credits");
        break;
      case "back":
        back();
        break;
    }
  });
  const updateSettings = (event: Event) => {
    const field = event.target;
    if (!(field instanceof HTMLInputElement || field instanceof HTMLSelectElement)) return;
    if (!fields.includes(field)) return;
    const value =
      field instanceof HTMLSelectElement
        ? field.value
        : field.type === "checkbox"
          ? field.checked
          : field.valueAsNumber;
    if (field.name === "quality" && value === "auto") {
      options.onBenchmark();
      return;
    }
    settings = {
      ...settings,
      [field.name]: field.name === "frameRateCap" && value !== "auto" ? Number(value) : value,
    };
    if (field.name === "quality") {
      settings = {
        ...settings,
        qualityMode: undefined,
        renderScale: 1,
        frameRateCap: "auto",
        antiAliasing: "auto",
        colourLook: "lisboa",
        brightness: 1,
        filmGrain: false,
        vignette: true,
        motionBlur: true,
        distantBlur: false,
      };
      savedQuality = settings.quality;
    } else if (
      [
        "renderScale",
        "antiAliasing",
        "colourLook",
        "brightness",
        "frameRateCap",
        "filmGrain",
        "vignette",
        "motionBlur",
        "distantBlur",
      ].includes(field.name)
    ) {
      settings = { ...settings, qualityMode: "custom" };
      savedQuality = settings.quality;
    }
    saveSettings();
    localize();
    options.onSettings(settings, field.name);
  };
  panel.addEventListener("input", updateSettings);
  panel.addEventListener("change", updateSettings);

  window.addEventListener(
    "keydown",
    (event) => {
      if (options.game.dataset.photoMode === "true") return;
      if (screen === "settings" && remap.key(event)) {
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      const code = gameplayCode(event.code);
      if (code === "F2" && !browserShortcut(event) && !event.altKey) {
        if (
          screen ||
          game.dataset.wheel === "open" ||
          document.querySelector('[role="dialog"]:not([hidden], [hidden] *)')
        )
          return;
        event.preventDefault();
        event.stopImmediatePropagation();
        if (event.repeat) return;
        if (game.dataset.cleanView) delete game.dataset.cleanView;
        else if (!game.dataset.outcome && !game.hasAttribute("data-danger"))
          game.dataset.cleanView = "true";
        return;
      }
      // Esc always backs out of menus. The assigned pause key must resume
      // play too, even when it is different from the menu's back key.
      const backKey = screen ? event.code === "Escape" : code === "Escape";
      const confirm =
        event.code === "Enter" || event.code === "NumpadEnter" || event.code === "Space";
      if (backKey || (screen === "pause" && !confirm && code === "Escape")) {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (!event.repeat) back();
      } else if (
        screen &&
        (code === "KeyM" || code === "KeyT" || code === "KeyP" || code === "KeyJ")
      )
        event.stopImmediatePropagation();
      else if (screen && event.code === "Tab") {
        const items = focusable();
        const last = items.at(-1);
        const first = items[0];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }
    },
    true,
  );

  const pause = document.querySelector<HTMLButtonElement>("#game-pause");
  pause?.removeAttribute("hidden");
  pause?.addEventListener("click", () => show("pause"));
  localize();
  return {
    get active() {
      return Boolean(screen);
    },
    get language() {
      return settings.language;
    },
    displayQuality(quality: GameQuality, manual: boolean, mode?: "auto") {
      settings = { ...settings, quality, qualityMode: mode };
      if (manual) {
        savedQuality = quality;
        saveSettings();
      }
      localize();
    },
    onFirstFrame() {
      const query = new URLSearchParams(location.search);
      for (const [id, key] of [
        ["weather-mode", "weather"],
        ["time-mode", "hour"],
      ] as const) {
        const field = panel.querySelector<HTMLSelectElement>(`#${id}`);
        if (!field) continue;
        const saved = settings[key];
        if (saved && !query.has(key)) {
          field.value = saved;
          field.dispatchEvent(new Event("change"));
        }
        field.addEventListener("change", () => {
          settings = { ...settings, [key]: field.value };
          saveSettings();
        });
      }
      if (options.startOnTitle) show("title");
    },
    pollGamepad() {
      const gamepad = Array.from(navigator.getGamepads?.() ?? []).find(
        (candidate) => candidate?.connected,
      );
      const buttons = gamepad?.buttons ?? [];
      const actions = pad.read(buttons, gamepad?.axes ?? [], settings.bindings.gamepad.Escape);
      const captured = screen === "settings" && remap.pad(buttons);
      const wasPlaying = !screen;
      const closing = wasPlaying && actions.includes("back") && options.closeMap();
      const { dataset } = options.game;
      if (!gamepad && dataset.gamepad) delete dataset.gamepad;
      if (
        gamepad &&
        !dataset.gamepad &&
        (buttons.some((b) => b.pressed) || gamepad.axes.some((axis) => Math.abs(axis) > 0.25))
      )
        dataset.gamepad = "true";
      const context =
        dataset.weaponControls === "true" &&
        dataset.wheel !== "open" &&
        dataset.photoMode !== "true"
          ? dataset.weaponState === "stowed"
            ? "on-foot"
            : "armed"
          : undefined;
      for (const edge of padCommands.read(
        buttons,
        wasPlaying && !closing,
        settings.bindings,
        context,
      )) {
        window.dispatchEvent(new KeyboardEvent(edge.type, { code: edge.code, cancelable: true }));
      }
      if (wasPlaying || captured) return;
      if (screen === "pause" && actions.includes("resume")) {
        back();
        return;
      }
      for (const action of actions) {
        if (action === "resume") continue;
        if (action === "pause") {
          back();
          continue;
        }
        if (action === "back") {
          back();
          continue;
        }
        const items = focusable();
        if (!items.length) continue;
        const index = Math.max(0, items.indexOf(document.activeElement as HTMLElement));
        const active = items[index]!;
        if (action === "next") items[(index + 1) % items.length]?.focus();
        if (action === "previous") items[(index + items.length - 1) % items.length]?.focus();
        if (action === "activate") active.click();
        if (action === "less" || action === "more") {
          const direction = action === "less" ? -1 : 1;
          if (active instanceof HTMLSelectElement) {
            active.selectedIndex =
              (active.selectedIndex + direction + active.options.length) % active.options.length;
            active.dispatchEvent(new Event("change", { bubbles: true }));
          } else if (active instanceof HTMLInputElement && active.type === "range") {
            if (direction > 0) active.stepUp();
            else active.stepDown();
            active.dispatchEvent(new Event("input", { bubbles: true }));
          }
        }
      }
    },
  };
}

export type GameShell = ReturnType<typeof createGameShell>;
