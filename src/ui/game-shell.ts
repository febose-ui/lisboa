import {
  GAME_SETTINGS_KEY,
  MenuGamepad,
  type GameLanguage,
  type GameQuality,
  type GameSettings,
} from "./game-settings";
import type { GeoSource } from "../contracts";

type Screen = "title" | "pause" | "settings" | "credits" | "missions";
type Copy = readonly [en: string, pt: string];

const WORDS: Readonly<Record<string, Copy>> = {
  newGame: ["New game", "Novo jogo"],
  continue: ["Continue", "Continuar"],
  settings: ["Settings", "Definições"],
  paused: ["Paused", "Em pausa"],
  resume: ["Resume", "Retomar"],
  back: ["Back", "Voltar"],
  language: ["Language", "Idioma"],
  quality: ["Graphics", "Gráficos"],
  cinematic: ["Cinematic", "Cinemático"],
  balanced: ["Balanced", "Equilibrado"],
  fast: ["Fast", "Rápido"],
  volume: ["Volume", "Volume"],
  sensitivity: ["Look sensitivity", "Sensibilidade da câmara"],
  deadzone: ["Controller dead zone", "Zona morta do comando"],
  invert: ["Invert vertical look", "Inverter eixo vertical"],
  controls: ["Controls", "Controlos"],
  move: ["Move / steer", "Mover / virar"],
  look: ["Look", "Olhar"],
  enter: ["Enter / exit", "Entrar / sair"],
  action: ["Jump / brake", "Saltar / travar"],
  sprint: ["Sprint / handbrake", "Correr / travão de mão"],
  menu: ["Pause / map", "Pausa / mapa"],
  tune: ["Next radio station", "Próxima estação de rádio"],
  drag: ["Drag", "Arrastar"],
  leftStick: ["Left stick", "Analógico esquerdo"],
  rightStick: ["Right stick", "Analógico direito"],
  space: ["Space", "Espaço"],
  startMap: ["Start / Y", "Start / Y"],
  city: ["City", "Cidade"],
  credits: ["Credits", "Créditos"],
  missions: ["Missions", "Missões"],
  sound: ["Sound and radio", "Som e rádio"],
  artwork: [
    "Original LISBOA game, models, environments and music.",
    "Jogo, modelos, ambientes e música originais de LISBOA.",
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
  readonly onSettings: (settings: GameSettings, field: string) => void;
  readonly toggleMap: () => void;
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
        <div class="game-menu-actions">
          <button type="button" data-action="continue" data-copy="continue"></button>
          <button type="button" data-action="new" data-copy="newGame"></button>
          <button type="button" data-action="settings" data-copy="settings"></button>
          <button type="button" data-action="credits" data-copy="credits"></button>
        </div>
      </section>
      <section data-view="pause" hidden>
        <h2 data-copy="paused"></h2>
        <div class="game-menu-actions">
          <button type="button" data-action="resume" data-copy="resume"></button>
          <button type="button" data-action="missions" data-copy="missions" hidden></button>
          <button type="button" data-action="settings" data-copy="settings"></button>
          <button type="button" data-action="credits" data-copy="credits"></button>
        </div>
        <div class="game-menu-sound" hidden><h3 data-copy="sound"></h3></div>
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
        <div class="game-settings-list">
          <label><span data-copy="language" id="game-language-label"></span>
            <select name="language" aria-labelledby="game-language-label"><option value="en">English</option><option value="pt-PT">Português</option></select>
          </label>
          <label><span data-copy="quality" id="game-quality-label"></span>
            <select name="quality" aria-labelledby="game-quality-label"><option value="cinematic" data-copy="cinematic"></option><option value="balanced" data-copy="balanced"></option><option value="fast" data-copy="fast"></option></select>
          </label>
          <label><span data-copy="volume"></span><input name="volume" type="range" min="0" max="1" step="0.01"></label>
          <label><span data-copy="sensitivity"></span><input name="sensitivity" type="range" min="0.25" max="2.5" step="0.05"></label>
          <label><span data-copy="deadzone"></span><input name="deadzone" type="range" min="0.05" max="0.45" step="0.01"></label>
          <label><span data-copy="invert"></span><input name="invertY" type="checkbox"></label>
        </div>
        <h3 data-copy="controls"></h3>
        <dl class="game-bindings">
          <div><dt data-copy="move"></dt><dd>WASD · <span data-copy="leftStick"></span></dd></div>
          <div><dt data-copy="look"></dt><dd><span data-copy="drag"></span> · <span data-copy="rightStick"></span></dd></div>
          <div><dt data-copy="enter"></dt><dd>E · X</dd></div>
          <div><dt data-copy="action"></dt><dd><span data-copy="space"></span> · A</dd></div>
          <div><dt data-copy="sprint"></dt><dd>Shift · RB / RT</dd></div>
          <div><dt data-copy="menu"></dt><dd>Esc / M · <span data-copy="startMap"></span></dd></div>
          <div><dt data-copy="tune"></dt><dd>R</dd></div>
        </dl>
        <div class="game-city-settings" hidden><h3 data-copy="city"></h3></div>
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
    for (const id of ["view-mode", "time-mode", "weather-mode"]) {
      const control = document.getElementById(id);
      if (control) city.append(control);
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

  function localize() {
    document.documentElement.lang = settings.language;
    for (const element of copy) {
      const phrase = WORDS[element.dataset.copy ?? ""];
      if (phrase) element.textContent = translate(settings.language, ...phrase);
    }
    for (const field of fields) {
      const value = settings[field.name as keyof GameSettings];
      if (field instanceof HTMLInputElement && field.type === "checkbox")
        field.checked = Boolean(value);
      else field.value = String(value);
    }
  }

  function focusable() {
    const view = views.find(({ dataset }) => dataset.view === screen);
    return [
      ...(view?.querySelectorAll<HTMLElement>("button, input, select, a[href]") ?? []),
    ].filter((element) => !element.hasAttribute("hidden") && !element.hasAttribute("disabled"));
  }

  function show(next?: Screen) {
    if (!screen && next && document.activeElement instanceof HTMLElement)
      priorFocus = document.activeElement;
    screen = next;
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
    else priorFocus?.focus({ preventScroll: true });
  }

  function back() {
    if (screen === "missions") show("pause");
    else if (screen === "settings" || screen === "credits") show(menuReturn);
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
      case "missions":
        show("missions");
        break;
      case "new":
      case "continue":
        options.onStart(target.getAttribute("data-action") === "continue");
        show();
        break;
      case "resume":
        show();
        break;
      case "settings":
        menuReturn = screen === "title" ? "title" : "pause";
        show("settings");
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
    settings = { ...settings, [field.name]: value };
    if (field.name === "quality") savedQuality = settings.quality;
    saveSettings();
    localize();
    options.onSettings(settings, field.name);
  };
  panel.addEventListener("input", updateSettings);
  panel.addEventListener("change", updateSettings);

  window.addEventListener(
    "keydown",
    (event) => {
      if (event.code === "Escape" && !event.repeat) {
        event.preventDefault();
        event.stopImmediatePropagation();
        back();
      } else if (
        screen &&
        (event.code === "KeyM" || event.code === "KeyT" || event.code === "KeyP")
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
    displayQuality(quality: GameQuality, manual: boolean) {
      settings = { ...settings, quality };
      if (manual) {
        savedQuality = quality;
        saveSettings();
      }
      localize();
    },
    onFirstFrame() {
      if (options.startOnTitle) show("title");
    },
    pollGamepad() {
      const gamepad = Array.from(navigator.getGamepads?.() ?? []).find(
        (candidate) => candidate?.connected,
      );
      for (const action of pad.read(gamepad?.buttons ?? [], gamepad?.axes ?? [])) {
        if (action === "pause") {
          back();
          continue;
        }
        if (!screen) {
          if (action === "map") options.toggleMap();
          if (action === "back") options.closeMap();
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
