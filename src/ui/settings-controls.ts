import {
  ACTIONS,
  CONTROLS,
  DEFAULT_BINDINGS,
  allowedKey,
  assignBinding,
  keyName,
  weaponPadName,
  type Bindings,
  type Control,
} from "../player/controls";
import type { GameLanguage } from "./game-settings";
import { STRINGS, type UiStringKey } from "./strings";
import { FIELD_OF_VIEW } from "../game/accessibility";

const both = (key: UiStringKey) => [STRINGS.en[key], STRINGS["pt-PT"][key]] as const;

export const SETTINGS_COPY = {
  general: both("graphicsTab"),
  display: ["Display and camera", "Ecrã e câmara"],
  languageAndSaves: ["Language and saves", "Idioma e gravações"],
  map: ["Map and radar", "Mapa e radar"],
  progress: ["Progress", "Progresso"],
  resetSave: ["Erase all progress", "Apagar todo o progresso"],
  eraseHelp: [
    "Delete your manual save, autosave and discovered viewpoints on this device. Your settings and tutorial preferences will be kept.",
    "Apague a gravação manual, a gravação automática e os miradouros descobertos neste dispositivo. As definições e as preferências do tutorial serão mantidas.",
  ],
  minimap: ["Radar orientation", "Orientação do radar"],
  northUp: both("northUp"),
  headingUp: ["Rotate with player", "Rodar com a personagem"],
  units: ["Speed and distance", "Velocidade e distância"],
  metric: ["Kilometres · km/h", "Quilómetros · km/h"],
  imperial: ["Miles · mph", "Milhas · mph"],
  theme: both("mapStyle"),
  styleLight: both("styleLight"),
  styleDark: both("styleDark"),
  oneWayArrows: both("showArrows"),
  labels: both("showLabels"),
  camera: both("cameraTab"),
  graphicsHelp: both("graphicsHelp"),
  accessibility: ["Accessibility", "Acessibilidade"],
  bindingTitle: both("controlsTab"),
  mixer: ["Audio", "Áudio"],
  radioVolume: ["Radio", "Rádio"],
  engineVolume: ["Engine", "Motor"],
  streetVolume: ["Street sounds", "Sons da rua"],
  ambienceVolume: ["District ambience", "Ambiente do bairro"],
  dispatchVolume: ["Police radio", "Rádio da polícia"],
  swapSticks: ["Swap controller sticks", "Trocar analógicos"],
  textScale: ["Interface and text scale", "Escala da interface e do texto"],
  captions: ["Sound captions", "Legendas de sons"],
  accessibleMarkers: ["Colour-blind friendly radar", "Radar para daltónicos"],
  reducedMotion: ["Reduce motion", "Reduzir movimento"],
  cameraShake: ["Camera shake", "Vibração da câmara"],
  headBob: ["Head-bob on foot", "Balanço da cabeça a pé"],
  resetBindings: ["Restore defaults", "Repor predefinições"],
  keyboard: ["Keyboard", "Teclado"],
  gamepad: ["Controller", "Comando"],
  command: ["Action", "Ação"],
  captureKey: ["Press a key", "Prima uma tecla"],
  captureButton: ["Press a button", "Prima um botão"],
  remapInfo: [
    "Choose a key or button, then press its replacement. Used controls swap. Esc cancels.",
    "Escolha uma tecla ou um botão e prima o novo comando. As atribuições trocam de lugar. Esc cancela.",
  ],
  markerHelp: [
    "Distinct symbols and high contrast on the radar. Motion reduction also stabilises the camera.",
    "Símbolos distintos e alto contraste no radar. A redução de movimento também estabiliza a câmara.",
  ],
  captionSize: both("captionSize"),
  captionBackground: both("captionBackground"),
  colourVision: both("colourVision"),
  visionStandard: both("visionStandard"),
  visionDeuteranopia: both("visionDeuteranopia"),
  visionProtanopia: both("visionProtanopia"),
  visionTritanopia: both("visionTritanopia"),
  highContrast: both("highContrast"),
  fieldOfView: both("fieldOfView"),
  toggleSprint: both("toggleSprint"),
  reduceFlashing: both("reduceFlashing"),
  visionHelp: both("visionHelp"),
  padHelp: [
    "Left stick moves. Drag or use the right stick to look. Menu controls stay standard.",
    "Mova-se com o analógico esquerdo. Arraste ou use o direito para olhar. Os menus mantêm os controlos padrão.",
  ],
} as const satisfies Record<string, readonly [string, string]>;

const degrees = (key: keyof typeof SETTINGS_COPY, min: number, max: number) =>
  `<label><span data-copy="${key}"></span><input type="range" min="${min}" max="${max}" step="1" name="${key}"><span aria-hidden="true" data-value="${key}" data-unit="deg"></span></label>`;
const vision = `<label><span data-copy="colourVision" id="colour-vision-label"></span><select name="colourVision" aria-labelledby="colour-vision-label">${(
  [
    ["standard", "visionStandard"],
    ["deuteranopia", "visionDeuteranopia"],
    ["protanopia", "visionProtanopia"],
    ["tritanopia", "visionTritanopia"],
  ] as const
)
  .map(([value, copy]) => `<option value="${value}" data-copy="${copy}"></option>`)
  .join("")}</select></label>`;

export const settingsNav = `<nav class="settings-tabs">${(["general", "display", "map", "bindingTitle", "mixer", "accessibility", "language"] as const).map((tab) => `<button type="button" aria-pressed="${tab === "general"}" data-tab="${tab}" data-copy="${tab === "language" ? "languageAndSaves" : tab}"></button>`).join("")}</nav>`;
const slider = (key: keyof typeof SETTINGS_COPY, min = 0, max = 1, step = 0.01) =>
  `<label><span data-copy="${key}"></span><input type="range" min="${min}" max="${max}" step="${step}" name="${key}"><span aria-hidden="true" data-value="${key}"></span></label>`;
const toggle = (key: keyof typeof SETTINGS_COPY) =>
  `<label><span data-copy="${key}"></span><input type="checkbox" name="${key}"></label>`;
export const settingsPanels = `
<div data-page="general">
<div class="game-settings-list settings-scales">
          <label><span data-copy="quality" id="game-quality-label"></span>
            <select name="quality" aria-labelledby="game-quality-label"><option value="auto" data-copy="auto"></option><option value="custom" data-copy="custom" disabled></option><option value="ultra" data-copy="ultra"></option><option value="high" data-copy="high"></option><option value="medium" data-copy="medium"></option><option value="low" data-copy="low"></option></select>
          </label>
          <button type="button" data-action="benchmark" data-copy="benchmark"></button>
          <label><span data-copy="renderScale"></span><input name="renderScale" type="range" min="0.5" max="1" step="0.01"><span aria-hidden="true" data-value="renderScale"></span></label>
          <label><span data-copy="antiAliasing" id="aa-label"></span><select name="antiAliasing" aria-labelledby="aa-label"><option value="auto" data-copy="aaAuto"></option><option value="off" data-copy="aaOff"></option><option value="fxaa">FXAA</option><option value="smaa">SMAA</option><option value="msaa-smaa">MSAA + SMAA</option><option value="taa">TAA</option></select></label>
          <label><span data-copy="frameRateCap"></span><select name="frameRateCap"><option value="auto" data-copy="auto"></option><option>30</option><option>60</option><option>120</option></select></label>
          <label><span data-copy="colourLook" id="colour-look-label"></span><select name="colourLook" aria-labelledby="colour-look-label"><option value="lisboa" data-copy="lookLisboa"></option><option value="natural" data-copy="lookNatural"></option><option value="golden" data-copy="lookGolden"></option><option value="noir-night" data-copy="lookNoir"></option></select></label>
          <label><span data-copy="filmGrain"></span><input name="filmGrain" type="checkbox"></label>
          <label><span data-copy="vignette"></span><input name="vignette" type="checkbox"></label>
          <label><span data-copy="motionBlur"></span><input name="motionBlur" type="checkbox"></label>
          <label><span data-copy="distantBlur"></span><input name="distantBlur" type="checkbox"></label>
</div>
<p data-copy="graphicsHelp"></p>
</div>
<div data-page="display" hidden>
<div class="game-settings-list settings-scales">
          <label><span data-copy="brightness"></span><input name="brightness" type="range" min="0.75" max="1.25" step="0.01"><span aria-hidden="true" data-value="brightness"></span></label>
${slider("textScale", 0.8, 1.5, 0.05)}</div>
        <div class="game-city-settings" hidden><h3 data-copy="city"></h3></div>
<h3 data-copy="camera"></h3>
<div class="game-settings-list settings-scales">
${degrees("fieldOfView", FIELD_OF_VIEW.min, FIELD_OF_VIEW.max)}
          <label><span data-copy="sensitivity"></span><input name="sensitivity" type="range" min="0.25" max="2.5" step="0.05"><span aria-hidden="true" data-value="sensitivity"></span></label>
          <label><span data-copy="invert"></span><input name="invertY" type="checkbox"></label>
${toggle("cameraShake")}
${toggle("headBob")}</div>
</div>
<div data-page="map" hidden>
  <div class="game-settings-list settings-scales">
    <label><span data-copy="minimap"></span><select name="minimap"><option value="heading" data-copy="headingUp"></option><option value="north" data-copy="northUp"></option></select></label>
    <label><span data-copy="units"></span><select name="units"><option value="metric" data-copy="metric"></option><option value="imperial" data-copy="imperial"></option></select></label>
    <label><span data-copy="theme"></span><select name="theme"><option value="light" data-copy="styleLight"></option><option value="dark" data-copy="styleDark"></option></select></label>
    ${toggle("labels")}${toggle("oneWayArrows")}
  </div>
</div>
<div data-page="language" hidden>
<div class="game-settings-list settings-scales">
          <label><span data-copy="language" id="game-language-label"></span>
            <select name="language" aria-labelledby="game-language-label"><option value="en">English</option><option value="pt-PT">Português</option></select>
          </label>
</div>
<h3 data-copy="progress"></h3>
<p data-copy="eraseHelp"></p>
<button type="button" data-action="reset-save" data-copy="resetSave"></button>
</div>

  <div data-page="accessibility" hidden>
    <div class="game-settings-list settings-scales">
      ${toggle("captions")}${slider("captionSize", 0.8, 1.8, 0.05)}${slider("captionBackground", 0, 1, 0.05)}
      ${vision}${toggle("accessibleMarkers")}${toggle("highContrast")}
      ${toggle("reducedMotion")}${toggle("reduceFlashing")}
      ${toggle("toggleSprint")}
    </div>
    <p data-copy="visionHelp"></p>
    <p data-copy="markerHelp"></p>
  </div>
  <div data-page="mixer" hidden>
    <div class="game-settings-list settings-scales">
          <label><span data-copy="volume"></span><input name="volume" type="range" min="0" max="1" step="0.01"><span aria-hidden="true" data-value="volume"></span></label>
      ${(["radioVolume", "engineVolume", "streetVolume", "ambienceVolume", "dispatchVolume"] as const).map((key) => slider(key)).join("")}
    </div>
  </div>
  <div data-page="bindingTitle" hidden>
<div class="game-settings-list settings-scales">          <label><span data-copy="deadzone"></span><input name="deadzone" type="range" min="0.05" max="0.45" step="0.01"><span aria-hidden="true" data-value="deadzone"></span></label>
${toggle("swapSticks")}</div>
    <div class="binding-summary"><p data-copy="remapInfo"></p><button type="button" data-action="reset-bindings" data-copy="resetBindings"></button></div>
    <div class="binding-table">
      <div class="binding-line binding-header"><span data-copy="command"></span><span data-copy="keyboard"></span><span data-copy="gamepad"></span></div>
    </div>
    <p data-copy="padHelp"></p>
  </div>`;

export function settingsControls(panel: HTMLElement, save: (bindings: Bindings) => void) {
  const tabs = [...panel.querySelectorAll<HTMLButtonElement>("[data-tab]")];
  const pages = [...panel.querySelectorAll<HTMLElement>("[data-page]")];
  const table = panel.querySelector<HTMLElement>(".binding-table")!;
  const rows = CONTROLS.map((key) => {
    const row = document.createElement("div");
    row.className = "binding-line";
    row.innerHTML = `<span></span><button type="button" data-key="${key}"></button><button type="button" data-pad="${key}"></button>`;
    table.append(row);
    return {
      key,
      label: row.querySelector("span")!,
      keyboard: row.querySelector<HTMLButtonElement>("[data-key]")!,
      gamepad: row.querySelector<HTMLButtonElement>("[data-pad]")!,
    };
  });
  let bindings = DEFAULT_BINDINGS;
  let pt = false;
  let waiting: { device: keyof Bindings; key: Control } | undefined;
  let released = false;
  function paint() {
    const index = pt ? 1 : 0;
    for (const { key, label, keyboard, gamepad } of rows) {
      label.textContent = ACTIONS[key][index];
      for (const device of ["keyboard", "gamepad"] as const) {
        const button = device === "keyboard" ? keyboard : gamepad;
        const armed = waiting?.device === device && waiting.key === key;
        button.setAttribute("aria-pressed", String(armed));
        button.textContent = armed
          ? SETTINGS_COPY[device === "keyboard" ? "captureKey" : "captureButton"][index]
          : device === "keyboard"
            ? keyName(key, pt, bindings)
            : weaponPadName(key, bindings);
        button.setAttribute(
          "aria-label",
          `${label.textContent} · ${SETTINGS_COPY[device][index]} · ${button.textContent}`,
        );
      }
    }
  }
  function cancel() {
    if (!waiting) return;
    waiting = undefined;
    paint();
  }
  function submit(input: number | string) {
    if (!waiting) return;
    const updated = assignBinding(bindings, waiting.key, input);
    waiting = undefined;
    save(updated);
  }
  panel.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof HTMLButtonElement)) return;
    const { tab, key, pad, action } = target.dataset;
    if (tab) {
      cancel();
      for (const button of tabs) button.setAttribute("aria-pressed", String(button === target));
      for (const page of pages) page.hidden = page.dataset.page !== tab;
    } else if (action === "reset-bindings") {
      cancel();
      save(DEFAULT_BINDINGS);
    } else if (key || pad) {
      const row = (key || pad) as Control;
      const device = key ? "keyboard" : "gamepad";
      if (waiting?.key === row && waiting.device === device) return cancel();
      waiting = { key: row, device };
      released = false;
      paint();
    } else cancel();
  });
  return {
    cancel,
    sync(value: Bindings, language: GameLanguage) {
      bindings = value;
      pt = language === "pt-PT";
      paint();
      for (const output of panel.querySelectorAll<HTMLElement>("[data-value]")) {
        const input = panel.querySelector<HTMLInputElement>(`[name="${output.dataset.value}"]`)!;
        output.textContent =
          output.dataset.unit === "deg"
            ? Math.round(input.valueAsNumber) + "°"
            : Math.round(input.valueAsNumber * 100) + "%";
      }
    },
    key(event: KeyboardEvent) {
      if (!waiting) return false;
      if (event.code === "Escape") cancel();
      else if (waiting.device === "keyboard" && !event.repeat && allowedKey(event.code))
        submit(event.code);
      return true;
    },
    pad(buttons: readonly { pressed: boolean }[]) {
      if (!waiting) return false;
      const id = buttons.findIndex((b) => b.pressed);
      if (id === -1) released = true;
      else if (released && waiting.device === "gamepad") submit(id);
      else if (released && id === 1) cancel();
      return true;
    },
  };
}
