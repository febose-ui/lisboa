/**
 * Free photo mode: pauses the simulation, hands over a free camera, applies a
 * simple filter, lets the player pick time of day and weather without changing
 * their saved preferences, and saves a clean PNG of the canvas. Everything it
 * changes is restored when the mode closes.
 */
import type { WeatherKind, WeatherState } from "../contracts";
import { applyStaticLocale, currentLocale, t } from "./i18n";
import { trapFocusIndex } from "./menu";
import { browserStorage, subscribePreferences, type StorageLike } from "./preferences";
import type { Locale, UiStringKey } from "./strings";

export type PhotoFilterId = "none" | "vivid" | "sepia" | "noir";

export interface PhotoFilterOption {
  readonly id: PhotoFilterId;
  readonly labelKey: UiStringKey;
  readonly css: string;
}

export const PHOTO_FILTERS: readonly PhotoFilterOption[] = [
  { id: "none", labelKey: "photoFilterNone", css: "none" },
  { id: "vivid", labelKey: "photoFilterVivid", css: "saturate(1.45) contrast(1.08)" },
  { id: "sepia", labelKey: "photoFilterSepia", css: "sepia(0.85) contrast(1.05) brightness(1.02)" },
  { id: "noir", labelKey: "photoFilterNoir", css: "grayscale(1) contrast(1.22) brightness(1.02)" },
];

export function isPhotoFilter(value: string | undefined): value is PhotoFilterId {
  return PHOTO_FILTERS.some((filter) => filter.id === value);
}

export function photoFilterCss(id: PhotoFilterId): string {
  return PHOTO_FILTERS.find((filter) => filter.id === id)?.css ?? "none";
}

export function nextPhotoFilter(current: PhotoFilterId, step = 1): PhotoFilterId {
  const index = PHOTO_FILTERS.findIndex((filter) => filter.id === current);
  if (index < 0) return PHOTO_FILTERS[0]!.id;
  const length = PHOTO_FILTERS.length;
  return PHOTO_FILTERS[(((index + step) % length) + length) % length]!.id;
}

export interface PhotoTimePreset {
  readonly id: string;
  readonly hours: number;
  readonly labelKey: UiStringKey;
}

export const PHOTO_TIME_PRESETS: readonly PhotoTimePreset[] = [
  { id: "morning", hours: 8, labelKey: "timeMorning" },
  { id: "afternoon", hours: 15, labelKey: "timeAfternoon" },
  { id: "sunset", hours: 20.5, labelKey: "timeSunset" },
  { id: "night", hours: 23, labelKey: "timeNight" },
];

export interface PhotoWeatherPreset {
  readonly id: WeatherKind;
  readonly labelKey: UiStringKey;
}

export const PHOTO_WEATHER_PRESETS: readonly PhotoWeatherPreset[] = [
  { id: "clear", labelKey: "weatherClear" },
  { id: "cloudy", labelKey: "weatherCloudy" },
  { id: "rain", labelKey: "weatherRain" },
  { id: "fog", labelKey: "weatherFog" },
];

const WEATHER_KINDS: readonly WeatherKind[] = PHOTO_WEATHER_PRESETS.map((preset) => preset.id);

export function nearestPhotoTimePreset(hours: number): string {
  const wrapped = ((hours % 24) + 24) % 24;
  let best = PHOTO_TIME_PRESETS[0]!;
  let bestDistance = Infinity;
  for (const preset of PHOTO_TIME_PRESETS) {
    const raw = Math.abs(preset.hours - wrapped);
    const distance = Math.min(raw, 24 - raw);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = preset;
    }
  }
  return best.id;
}

export function cycleValue<T>(options: readonly T[], current: T, step = 1): T {
  const index = options.indexOf(current);
  if (index < 0) return options[0]!;
  const length = options.length;
  return options[(((index + step) % length) + length) % length]!;
}

export function photoWeatherState(kind: WeatherKind): WeatherState {
  return { kind, cloudCover: 0, precipitation: 0, fog: 0 };
}

export interface PhotoCameraState {
  readonly focus: readonly [number, number, number];
  readonly yaw: number;
  readonly pitch: number;
  readonly distance: number;
  readonly fov: number;
}

export interface PhotoCameraPose {
  readonly position: readonly [number, number, number];
  readonly forward: readonly [number, number, number];
  readonly fov: number;
}

export interface PhotoMoveInput {
  readonly forward: number;
  readonly right: number;
  readonly up: number;
  readonly fast: boolean;
}

export const PHOTO_CAMERA_LIMITS = {
  pitch: 1.45,
  minDistance: 1.2,
  maxDistance: 90,
  defaultDistance: 5,
  minFov: 20,
  maxFov: 95,
  moveSpeed: 9,
  fastMultiplier: 2.6,
  orbitSensitivity: 0.0045,
} as const;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function photoCameraDirection(yaw: number, pitch: number): [number, number, number] {
  const horizontal = Math.cos(pitch);
  return [-Math.sin(yaw) * horizontal, Math.sin(pitch), -Math.cos(yaw) * horizontal];
}

export function photoCameraPosition(state: PhotoCameraState): [number, number, number] {
  const [fx, fy, fz] = photoCameraDirection(state.yaw, state.pitch);
  return [
    state.focus[0] - fx * state.distance,
    state.focus[1] - fy * state.distance,
    state.focus[2] - fz * state.distance,
  ];
}

/** Starts from the game camera's exact position and view direction. */
export function createPhotoCamera(
  pose: PhotoCameraPose,
  distance = PHOTO_CAMERA_LIMITS.defaultDistance,
): PhotoCameraState {
  const [px, py, pz] = pose.position;
  const length = Math.hypot(pose.forward[0], pose.forward[1], pose.forward[2]) || 1;
  const fx = pose.forward[0] / length;
  const fy = clamp(pose.forward[1] / length, -1, 1);
  const fz = pose.forward[2] / length;
  const pitch = clamp(Math.asin(fy), -PHOTO_CAMERA_LIMITS.pitch, PHOTO_CAMERA_LIMITS.pitch);
  const yaw = Math.atan2(-fx, -fz);
  const [dx, dy, dz] = photoCameraDirection(yaw, pitch);
  const fov = clamp(pose.fov, PHOTO_CAMERA_LIMITS.minFov, PHOTO_CAMERA_LIMITS.maxFov);
  return {
    focus: [px + dx * distance, py + dy * distance, pz + dz * distance],
    yaw,
    pitch,
    distance,
    fov,
  };
}

export function orbitPhotoCamera(
  state: PhotoCameraState,
  dx: number,
  dy: number,
): PhotoCameraState {
  const sensitivity = PHOTO_CAMERA_LIMITS.orbitSensitivity;
  return {
    ...state,
    yaw: state.yaw - dx * sensitivity,
    pitch: clamp(
      state.pitch - dy * sensitivity,
      -PHOTO_CAMERA_LIMITS.pitch,
      PHOTO_CAMERA_LIMITS.pitch,
    ),
  };
}

export function zoomPhotoCamera(state: PhotoCameraState, wheelDelta: number): PhotoCameraState {
  const factor = Math.exp(clamp(wheelDelta, -480, 480) * 0.0011);
  return {
    ...state,
    distance: clamp(
      state.distance * factor,
      PHOTO_CAMERA_LIMITS.minDistance,
      PHOTO_CAMERA_LIMITS.maxDistance,
    ),
  };
}

export function adjustPhotoFov(state: PhotoCameraState, delta: number): PhotoCameraState {
  return {
    ...state,
    fov: clamp(state.fov + delta, PHOTO_CAMERA_LIMITS.minFov, PHOTO_CAMERA_LIMITS.maxFov),
  };
}

export function movePhotoCamera(
  state: PhotoCameraState,
  input: PhotoMoveInput,
  seconds: number,
): PhotoCameraState {
  const forward = clamp(input.forward, -1, 1);
  const right = clamp(input.right, -1, 1);
  const up = clamp(input.up, -1, 1);
  if (forward === 0 && right === 0 && up === 0) return state;
  const yaw = state.yaw;
  let dx = -Math.sin(yaw) * forward + Math.cos(yaw) * right;
  let dz = -Math.cos(yaw) * forward - Math.sin(yaw) * right;
  const horizontal = Math.hypot(dx, dz);
  if (horizontal > 1) {
    dx /= horizontal;
    dz /= horizontal;
  }
  let dy = up;
  const magnitude = Math.hypot(dx, dy, dz);
  if (magnitude > 1) {
    dx /= magnitude;
    dy /= magnitude;
    dz /= magnitude;
  }
  const speed =
    PHOTO_CAMERA_LIMITS.moveSpeed *
    (input.fast ? PHOTO_CAMERA_LIMITS.fastMultiplier : 1) *
    Math.max(0, seconds);
  return {
    ...state,
    focus: [state.focus[0] + dx * speed, state.focus[1] + dy * speed, state.focus[2] + dz * speed],
  };
}

export function photoFileName(date: Date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `lisboa-photo-${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}.png`;
}

function channel(value: number): number {
  return value <= 0 ? 0 : value >= 255 ? 255 : Math.round(value);
}

/** Applies the selected look to RGBA pixels so the saved PNG matches the preview. */
export function applyPhotoFilter(data: Uint8ClampedArray, filter: PhotoFilterId): void {
  if (filter === "none") return;
  for (let index = 0; index + 3 < data.length; index += 4) {
    const r = data[index]!;
    const g = data[index + 1]!;
    const b = data[index + 2]!;
    if (filter === "vivid") {
      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      data[index] = channel((luma + (r - luma) * 1.45 - 128) * 1.08 + 128);
      data[index + 1] = channel((luma + (g - luma) * 1.45 - 128) * 1.08 + 128);
      data[index + 2] = channel((luma + (b - luma) * 1.45 - 128) * 1.08 + 128);
    } else if (filter === "sepia") {
      data[index] = channel(0.393 * r + 0.769 * g + 0.189 * b);
      data[index + 1] = channel(0.349 * r + 0.686 * g + 0.168 * b);
      data[index + 2] = channel(0.272 * r + 0.534 * g + 0.131 * b);
    } else {
      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const value = channel((luma - 128) * 1.22 + 128);
      data[index] = value;
      data[index + 1] = value;
      data[index + 2] = value;
    }
  }
}

export const PHOTO_ALBUM_KEY = "lisboa:photo-album";

export function readPhotoAlbum(storage: StorageLike | null): number {
  try {
    const raw = storage?.getItem(PHOTO_ALBUM_KEY) ?? null;
    if (!raw) return 0;
    const value = Number.parseInt(raw, 10);
    return Number.isFinite(value) && value > 0 ? value : 0;
  } catch {
    return 0;
  }
}

export function bumpPhotoAlbum(storage: StorageLike | null): number {
  const next = readPhotoAlbum(storage) + 1;
  try {
    storage?.setItem(PHOTO_ALBUM_KEY, String(next));
  } catch {
    // Private windows can refuse storage; the count still advances this session.
  }
  return next;
}

export interface PhotoCameraAdapter {
  readonly pose: () => PhotoCameraPose;
  readonly apply: (
    position: readonly [number, number, number],
    lookAt: readonly [number, number, number],
    fov: number,
  ) => void;
  readonly snapshot: () => unknown;
  readonly restore: (snapshot: unknown) => void;
}

export interface PhotoModeOptions {
  readonly camera: PhotoCameraAdapter;
  readonly canvas: HTMLCanvasElement;
  readonly render: () => void;
  readonly getTime: () => number;
  readonly setTime: (hours: number) => void;
  readonly getWeather: () => WeatherState;
  readonly setWeather: (weather: WeatherState) => void;
  readonly isPaused: () => boolean;
  readonly setPaused: (paused: boolean) => void;
  readonly canOpen?: () => boolean;
  readonly storage?: StorageLike | null;
  readonly locale?: () => Locale;
  readonly download?: (blob: Blob, filename: string) => void;
  readonly now?: () => Date;
  readonly host?: HTMLElement;
}

export interface PhotoModeHandle {
  readonly active: boolean;
  open(): boolean;
  close(): void;
  toggle(): void;
  frame(now: number): void;
  dispose(): void;
}

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function actionButton(className: string, action: string, text?: string): HTMLButtonElement {
  const node = element("button", className, text);
  node.type = "button";
  node.dataset.action = action;
  return node;
}

function dataUrlToBlob(dataUrl: string): Blob | null {
  const [header, payload] = dataUrl.split(",");
  if (!header || !payload) return null;
  const binary = atob(payload);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return new Blob([bytes], { type: "image/png" });
}

function defaultDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  link.style.display = "none";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

type MoveKey = "forward" | "back" | "left" | "right" | "up" | "down";

const MOVE_BUTTONS: readonly {
  readonly key: MoveKey;
  readonly glyph: string;
  readonly labelKey: UiStringKey;
}[] = [
  { key: "forward", glyph: "↑", labelKey: "photoMoveForward" },
  { key: "left", glyph: "←", labelKey: "photoMoveLeft" },
  { key: "back", glyph: "↓", labelKey: "photoMoveBack" },
  { key: "right", glyph: "→", labelKey: "photoMoveRight" },
  { key: "down", glyph: "−", labelKey: "photoMoveDown" },
  { key: "up", glyph: "+", labelKey: "photoMoveUp" },
];

const MOVE_CODES = new Set([
  "KeyW",
  "KeyA",
  "KeyS",
  "KeyD",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "KeyQ",
  "KeyE",
  "ShiftLeft",
  "ShiftRight",
]);

export function createPhotoMode(options: PhotoModeOptions): PhotoModeHandle {
  const storage = options.storage === undefined ? browserStorage() : options.storage;
  const locale = options.locale ?? currentLocale;
  const gameEl = document.querySelector<HTMLElement>("#game");
  const toggleButton = document.querySelector<HTMLButtonElement>("#photo-mode-toggle");

  const root = element("div", "photo-mode-ui lisboa-ui");
  root.hidden = true;
  const flashEl = element("div", "photo-flash");
  flashEl.setAttribute("aria-hidden", "true");
  const panel = element("section", "photo-panel");
  panel.hidden = true;
  panel.tabIndex = -1;
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-modal", "true");
  panel.setAttribute("aria-labelledby", "photo-mode-title");

  const head = element("header", "photo-head");
  const heading = element("div");
  const kicker = element("p", "photo-kicker", "LISBOA");
  const title = element("h2", "photo-title");
  title.id = "photo-mode-title";
  title.dataset.i18n = "photoTitle";
  heading.append(kicker, title);
  const closeButton = actionButton("photo-close", "exit", "×");
  closeButton.dataset.i18nAria = "photoExit";
  head.append(heading, closeButton);

  const hint = element("p", "photo-hint");
  hint.dataset.i18n = "photoHint";

  const grouped = (
    labelKey: UiStringKey,
    entries: readonly { readonly id: string; readonly labelKey: UiStringKey }[],
    action: string,
  ): { readonly section: HTMLElement; readonly buttons: Map<string, HTMLButtonElement> } => {
    const section = element("div", "photo-group");
    const label = element("span", "photo-group-label");
    label.id = `photo-${action}-label`;
    label.dataset.i18n = labelKey;
    const row = element("div", "photo-seg");
    row.setAttribute("role", "group");
    row.setAttribute("aria-labelledby", label.id);
    const buttons = new Map<string, HTMLButtonElement>();
    for (const entry of entries) {
      const node = actionButton("photo-seg-btn", action);
      node.dataset.value = entry.id;
      node.dataset.i18n = entry.labelKey;
      node.setAttribute("aria-pressed", "false");
      row.append(node);
      buttons.set(entry.id, node);
    }
    section.append(label, row);
    return { section, buttons };
  };

  const filterGroup = grouped("photoFilterLabel", PHOTO_FILTERS, "filter");
  const timeGroup = grouped("settingsTime", PHOTO_TIME_PRESETS, "time");
  const weatherGroup = grouped("settingsWeather", PHOTO_WEATHER_PRESETS, "weather");
  const presetsRow = element("div", "photo-row");
  presetsRow.append(filterGroup.section, timeGroup.section, weatherGroup.section);

  const lensGroup = element("div", "photo-group");
  const lensLabel = element("span", "photo-group-label");
  lensLabel.id = "photo-lens-label";
  lensLabel.dataset.i18n = "photoLensLabel";
  const lensRow = element("div", "photo-seg");
  lensRow.setAttribute("role", "group");
  lensRow.setAttribute("aria-labelledby", lensLabel.id);
  for (const [action, key] of [
    ["zoom-out", "photoZoomOut"],
    ["zoom-in", "photoZoomIn"],
    ["fov-out", "photoFovOut"],
    ["fov-in", "photoFovIn"],
    ["reset", "photoResetCamera"],
  ] as const) {
    const node = actionButton("photo-tool", action);
    node.dataset.i18n = key;
    lensRow.append(node);
  }
  lensGroup.append(lensLabel, lensRow);

  const moveGroup = element("div", "photo-group");
  const moveLabel = element("span", "photo-group-label");
  moveLabel.id = "photo-move-label";
  moveLabel.dataset.i18n = "photoMoveLabel";
  const pad = element("div", "photo-pad");
  pad.setAttribute("role", "group");
  pad.setAttribute("aria-labelledby", moveLabel.id);
  const touchMove: Record<MoveKey, boolean> = {
    forward: false,
    back: false,
    left: false,
    right: false,
    up: false,
    down: false,
  };
  const resetTouchMove = (): void => {
    for (const key of Object.keys(touchMove) as MoveKey[]) touchMove[key] = false;
  };
  for (const entry of MOVE_BUTTONS) {
    const node = element("button", "photo-pad-btn", entry.glyph);
    node.type = "button";
    node.dataset.move = entry.key;
    node.dataset.i18nAria = entry.labelKey;
    let pointerId: number | undefined;
    const release = (): void => {
      if (pointerId === undefined) return;
      pointerId = undefined;
      touchMove[entry.key] = false;
    };
    node.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      pointerId = event.pointerId;
      try {
        node.setPointerCapture(event.pointerId);
      } catch {
        // Synthetic pointers cannot be captured; holding still works.
      }
      touchMove[entry.key] = true;
    });
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"] as const) {
      node.addEventListener(type, release);
    }
    node.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      touchMove[entry.key] = true;
    });
    node.addEventListener("keyup", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      touchMove[entry.key] = false;
    });
    node.addEventListener("blur", () => {
      touchMove[entry.key] = false;
    });
    pad.append(node);
  }
  moveGroup.append(moveLabel, pad);

  const toolsRow = element("div", "photo-row");
  toolsRow.append(lensGroup, moveGroup);

  const foot = element("footer", "photo-foot");
  const captureButton = actionButton("photo-capture", "capture");
  const captureKey = element("kbd", undefined, "C");
  const captureLabel = element("span");
  captureLabel.dataset.i18n = "photoCapture";
  captureButton.append(captureKey, captureLabel);
  const status = element("output", "photo-status");
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  const album = element("span", "photo-album");
  foot.append(captureButton, status, album);

  panel.append(head, hint, presetsRow, toolsRow, foot);
  // Attach the panel only while the mode is open so hidden controls never
  // shadow the HUD's own labels and dialogs.
  root.append(flashEl);
  (options.host ?? document.body).append(root);

  let active = false;
  let cameraState: PhotoCameraState | null = null;
  let initialCamera: PhotoCameraState | null = null;
  let filter: PhotoFilterId = "none";
  let currentTimeId = PHOTO_TIME_PRESETS[1]!.id;
  let currentWeatherId: WeatherKind = "clear";
  let albumCount = readPhotoAlbum(storage);
  let statusState:
    { readonly kind: "saved"; readonly count: number } | { readonly kind: "failed" } | null = null;
  let snapshot: {
    readonly camera: unknown;
    readonly time: number;
    readonly weather: WeatherState;
    readonly paused: boolean;
    readonly canvasFilter: string;
    readonly focus: HTMLElement | null;
  } | null = null;
  let lastFrame = 0;
  let captureQueued = false;
  let photoFrameCount = 0;
  const held = new Set<string>();
  const pointers = new Map<number, { x: number; y: number }>();
  let pinchSpan = 0;

  const setPressed = (buttons: Map<string, HTMLButtonElement>, value: string): void => {
    for (const [id, node] of buttons) node.setAttribute("aria-pressed", String(id === value));
  };

  const syncToggle = (): void => {
    if (!toggleButton) return;
    toggleButton.title = t("photoModeTitle");
    toggleButton.setAttribute("aria-label", t("photoTitle"));
    toggleButton.setAttribute("aria-expanded", String(active));
  };

  const renderStatus = (): void => {
    if (statusState === null) {
      status.textContent = "";
      status.classList.remove("is-error");
      return;
    }
    if (statusState.kind === "saved") {
      status.textContent = t("photoSaved", { count: statusState.count });
      status.classList.remove("is-error");
    } else {
      status.textContent = t("photoSaveFailed");
      status.classList.add("is-error");
    }
  };

  const syncPanel = (): void => {
    setPressed(filterGroup.buttons, filter);
    setPressed(timeGroup.buttons, currentTimeId);
    setPressed(weatherGroup.buttons, currentWeatherId);
    album.textContent = t("photoAlbum", { count: albumCount });
    renderStatus();
    syncToggle();
  };

  const applyLocale = (): void => {
    applyStaticLocale(root, locale());
    syncPanel();
  };

  const publish = (): void => {
    if (!gameEl) return;
    gameEl.dataset.photo = active ? "on" : "off";
    if (!active) {
      delete gameEl.dataset.photoFilter;
      delete gameEl.dataset.photoPose;
      delete gameEl.dataset.photoTime;
      delete gameEl.dataset.photoWeather;
      delete gameEl.dataset.photoFrame;
      return;
    }
    gameEl.dataset.photoFilter = filter;
    gameEl.dataset.photoTime = currentTimeId;
    gameEl.dataset.photoWeather = currentWeatherId;
    gameEl.dataset.photoFrame = String(photoFrameCount);
    publishPose();
  };

  const publishPose = (): void => {
    if (!gameEl || !cameraState || !active) return;
    const [x, y, z] = photoCameraPosition(cameraState);
    const pose = `${x.toFixed(2)},${y.toFixed(2)},${z.toFixed(2)},${cameraState.yaw.toFixed(3)},${cameraState.pitch.toFixed(3)},${cameraState.distance.toFixed(2)},${cameraState.fov.toFixed(1)}`;
    if (gameEl.dataset.photoPose !== pose) gameEl.dataset.photoPose = pose;
    const frame = String(photoFrameCount);
    if (gameEl.dataset.photoFrame !== frame) gameEl.dataset.photoFrame = frame;
  };

  const applyCamera = (): void => {
    if (!cameraState) return;
    options.camera.apply(photoCameraPosition(cameraState), cameraState.focus, cameraState.fov);
  };

  const canOpen = (): boolean => {
    if (options.canOpen && !options.canOpen()) return false;
    if (gameEl?.dataset.state !== "ready") return false;
    if (document.querySelector(".lisboa-ui [role=dialog]:not([hidden])")) return false;
    if (document.querySelector(".game-menu:not([hidden]), .onboarding:not([hidden])")) return false;
    return true;
  };

  const focusables = (): HTMLElement[] =>
    [
      ...panel.querySelectorAll<HTMLElement>(
        "button, a[href], select, input, textarea, [tabindex]",
      ),
    ].filter(
      (node) =>
        !node.hasAttribute("disabled") &&
        node.getAttribute("tabindex") !== "-1" &&
        !node.closest("[hidden]"),
    );

  const triggerFlash = (): void => {
    flashEl.classList.remove("flash-on");
    // Restart the CSS animation even for rapid captures.
    void flashEl.offsetWidth;
    flashEl.classList.add("flash-on");
  };

  const failCapture = (): void => {
    statusState = { kind: "failed" };
    renderStatus();
  };

  const performCapture = (): void => {
    const source = options.canvas;
    const width = Math.max(1, source.width);
    const height = Math.max(1, source.height);
    const copy = document.createElement("canvas");
    copy.width = width;
    copy.height = height;
    const context = copy.getContext("2d", { willReadFrequently: true });
    if (!context) {
      failCapture();
      return;
    }
    try {
      context.drawImage(source, 0, 0, width, height);
      if (filter !== "none") {
        const image = context.getImageData(0, 0, width, height);
        applyPhotoFilter(image.data, filter);
        context.putImageData(image, 0, 0);
      }
    } catch {
      failCapture();
      return;
    }
    const date = options.now ? options.now() : new Date();
    const filename = photoFileName(date);
    const download = options.download ?? defaultDownload;
    const finish = (blob: Blob | null): void => {
      if (!blob) {
        failCapture();
        return;
      }
      try {
        download(blob, filename);
      } catch {
        failCapture();
        return;
      }
      albumCount = bumpPhotoAlbum(storage);
      statusState = { kind: "saved", count: albumCount };
      syncPanel();
      publish();
      triggerFlash();
    };
    try {
      if (typeof copy.toBlob === "function") copy.toBlob((blob) => finish(blob), "image/png");
      else finish(dataUrlToBlob(copy.toDataURL("image/png")));
    } catch {
      failCapture();
    }
  };

  const chooseFilter = (next: PhotoFilterId): void => {
    filter = next;
    options.canvas.style.filter = photoFilterCss(filter);
    setPressed(filterGroup.buttons, filter);
    publish();
  };

  const chooseTime = (id: string): void => {
    const preset = PHOTO_TIME_PRESETS.find((item) => item.id === id);
    if (!preset) return;
    currentTimeId = preset.id;
    options.setTime(preset.hours);
    setPressed(timeGroup.buttons, currentTimeId);
    publish();
  };

  const chooseWeather = (id: WeatherKind): void => {
    if (!WEATHER_KINDS.includes(id)) return;
    currentWeatherId = id;
    options.setWeather(photoWeatherState(id));
    setPressed(weatherGroup.buttons, currentWeatherId);
    publish();
  };

  const stepTime = (step: number): void => {
    const ids = PHOTO_TIME_PRESETS.map((preset) => preset.id);
    chooseTime(cycleValue(ids, currentTimeId, step));
  };

  const stepWeather = (step: number): void => {
    chooseWeather(cycleValue(WEATHER_KINDS, currentWeatherId, step));
  };

  const adjustFovBy = (delta: number): void => {
    if (!cameraState) return;
    cameraState = adjustPhotoFov(cameraState, delta);
    applyCamera();
    publishPose();
  };

  const zoomBy = (delta: number): void => {
    if (!cameraState) return;
    cameraState = zoomPhotoCamera(cameraState, delta);
    applyCamera();
    publishPose();
  };

  const resetCamera = (): void => {
    if (!initialCamera) return;
    cameraState = initialCamera;
    applyCamera();
    publishPose();
  };

  const queueCapture = (): void => {
    if (!active) return;
    captureQueued = true;
  };

  const open = (): boolean => {
    if (active || !canOpen()) return false;
    let pose: PhotoCameraPose;
    try {
      pose = options.camera.pose();
    } catch {
      return false;
    }
    const weather: WeatherState = { ...options.getWeather() };
    snapshot = {
      camera: options.camera.snapshot(),
      time: options.getTime(),
      weather,
      paused: options.isPaused(),
      canvasFilter: options.canvas.style.filter,
      focus: document.activeElement instanceof HTMLElement ? document.activeElement : null,
    };
    initialCamera = createPhotoCamera(pose);
    cameraState = initialCamera;
    filter = "none";
    held.clear();
    resetTouchMove();
    pointers.clear();
    pinchSpan = 0;
    lastFrame = 0;
    captureQueued = false;
    photoFrameCount = 0;
    albumCount = readPhotoAlbum(storage);
    statusState = null;
    currentTimeId = nearestPhotoTimePreset(snapshot.time);
    currentWeatherId = snapshot.weather.kind;
    active = true;
    document.body.classList.add("photo-mode");
    root.hidden = false;
    panel.hidden = false;
    root.append(flashEl, panel);
    options.setPaused(true);
    options.canvas.style.filter = photoFilterCss(filter);
    applyLocale();
    applyCamera();
    publish();
    panel.focus({ preventScroll: true });
    return true;
  };

  const close = (): void => {
    if (!active || !snapshot) return;
    const saved = snapshot;
    active = false;
    snapshot = null;
    cameraState = null;
    initialCamera = null;
    held.clear();
    resetTouchMove();
    pointers.clear();
    pinchSpan = 0;
    captureQueued = false;
    options.canvas.classList.remove("photo-dragging");
    document.body.classList.remove("photo-mode");
    root.hidden = true;
    panel.hidden = true;
    panel.remove();
    options.canvas.style.filter = saved.canvasFilter;
    options.camera.restore(saved.camera);
    options.setTime(saved.time);
    options.setWeather(saved.weather);
    options.setPaused(saved.paused);
    publish();
    if (saved.focus && saved.focus.isConnected && saved.focus !== document.body) {
      saved.focus.focus({ preventScroll: true });
    } else if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  };

  const toggle = (): void => {
    if (active) close();
    else open();
  };

  const onToggleClick = (): void => {
    toggle();
  };

  const onPanelClick = (event: MouseEvent): void => {
    const target =
      event.target instanceof Element ? event.target.closest<HTMLElement>("[data-action]") : null;
    if (!target || !panel.contains(target)) return;
    const action = target.dataset.action;
    const value = target.dataset.value;
    if (action === "exit") {
      close();
      return;
    }
    if (action === "capture") queueCapture();
    else if (action === "filter" && isPhotoFilter(value)) chooseFilter(value);
    else if (action === "time" && value) chooseTime(value);
    else if (action === "weather" && value) chooseWeather(value as WeatherKind);
    else if (action === "zoom-in") zoomBy(-190);
    else if (action === "zoom-out") zoomBy(190);
    else if (action === "fov-in") adjustFovBy(-6);
    else if (action === "fov-out") adjustFovBy(6);
    else if (action === "reset") resetCamera();
    if (event.detail > 0 && active) panel.focus({ preventScroll: true });
  };

  const flashEnd = (): void => {
    flashEl.classList.remove("flash-on");
  };

  const onPointerDown = (event: PointerEvent): void => {
    if (!active) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.preventDefault();
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    try {
      options.canvas.setPointerCapture(event.pointerId);
    } catch {
      // Capture is optional; a synthetic pointer still drags while over the canvas.
    }
    if (pointers.size === 2) {
      const [first, second] = [...pointers.values()];
      pinchSpan = first && second ? Math.hypot(first.x - second.x, first.y - second.y) : 0;
    }
    options.canvas.classList.add("photo-dragging");
  };

  const onPointerMove = (event: PointerEvent): void => {
    if (!active) return;
    const previous = pointers.get(event.pointerId);
    if (!previous) return;
    const dx = event.clientX - previous.x;
    const dy = event.clientY - previous.y;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (!cameraState) return;
    if (pointers.size === 1) {
      cameraState = orbitPhotoCamera(cameraState, dx, dy);
      applyCamera();
      publishPose();
    } else if (pointers.size === 2) {
      const [first, second] = [...pointers.values()];
      const span = first && second ? Math.hypot(first.x - second.x, first.y - second.y) : 0;
      if (pinchSpan > 0 && span > 0) {
        cameraState = {
          ...cameraState,
          distance: clamp(
            cameraState.distance * (pinchSpan / span),
            PHOTO_CAMERA_LIMITS.minDistance,
            PHOTO_CAMERA_LIMITS.maxDistance,
          ),
        };
        applyCamera();
        publishPose();
      }
      pinchSpan = span;
    }
  };

  const onPointerUp = (event: PointerEvent): void => {
    if (!pointers.has(event.pointerId)) return;
    pointers.delete(event.pointerId);
    if (pointers.size < 2) pinchSpan = 0;
    if (pointers.size === 0) options.canvas.classList.remove("photo-dragging");
    try {
      options.canvas.releasePointerCapture(event.pointerId);
    } catch {
      // Already released.
    }
  };

  const onWheel = (event: WheelEvent): void => {
    if (!active || !cameraState) return;
    event.preventDefault();
    const delta =
      event.deltaMode === 1
        ? event.deltaY * 16
        : event.deltaMode === 2
          ? event.deltaY * 120
          : event.deltaY;
    cameraState = zoomPhotoCamera(cameraState, delta);
    applyCamera();
    publishPose();
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!active) {
      if (
        event.code === "F9" &&
        !event.repeat &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey
      ) {
        if (open()) event.preventDefault();
      }
      return;
    }
    if (event.code === "Tab") {
      const items = focusables();
      if (items.length > 0) {
        const current = items.indexOf(document.activeElement as HTMLElement);
        const next = trapFocusIndex(current, items.length, event.shiftKey);
        items[next]?.focus({ preventScroll: true });
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    if (event.code === "F9" || event.code === "Escape") {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!event.repeat) close();
      return;
    }
    const target = event.target instanceof Element ? event.target : null;
    const onControl = Boolean(target?.closest("button, a, select, input, textarea, summary"));
    if (
      onControl &&
      (event.code === "Enter" || event.code === "Space" || event.code === "NumpadEnter")
    ) {
      // Focused controls keep their native keyboard activation.
      return;
    }
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (MOVE_CODES.has(event.code)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      held.add(event.code);
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.repeat) return;
    if (event.code === "KeyF") chooseFilter(nextPhotoFilter(filter, event.shiftKey ? -1 : 1));
    else if (event.code === "KeyT") stepTime(event.shiftKey ? -1 : 1);
    else if (event.code === "KeyR") stepWeather(event.shiftKey ? -1 : 1);
    else if (
      event.code === "KeyC" ||
      event.code === "Enter" ||
      event.code === "NumpadEnter" ||
      event.code === "Space"
    )
      queueCapture();
    else if (event.code === "KeyZ" || event.code === "BracketLeft") adjustFovBy(6);
    else if (event.code === "KeyX" || event.code === "BracketRight") adjustFovBy(-6);
    else if (event.code === "Equal" || event.code === "NumpadAdd") zoomBy(-190);
    else if (event.code === "Minus" || event.code === "NumpadSubtract") zoomBy(190);
    else if (event.code === "Home") resetCamera();
  };

  const onKeyUp = (event: KeyboardEvent): void => {
    held.delete(event.code);
  };

  const onBlur = (): void => {
    held.clear();
    resetTouchMove();
    pointers.clear();
    pinchSpan = 0;
    options.canvas.classList.remove("photo-dragging");
  };

  const frame = (now: number): void => {
    if (!active || !cameraState) return;
    const dt = lastFrame > 0 ? Math.min(Math.max(0, (now - lastFrame) / 1000), 0.1) : 0;
    lastFrame = now;
    const forward =
      (held.has("KeyW") || held.has("ArrowUp") ? 1 : 0) +
      (touchMove.forward ? 1 : 0) -
      (held.has("KeyS") || held.has("ArrowDown") ? 1 : 0) -
      (touchMove.back ? 1 : 0);
    const right =
      (held.has("KeyD") || held.has("ArrowRight") ? 1 : 0) +
      (touchMove.right ? 1 : 0) -
      (held.has("KeyA") || held.has("ArrowLeft") ? 1 : 0) -
      (touchMove.left ? 1 : 0);
    const up =
      (held.has("KeyE") ? 1 : 0) +
      (touchMove.up ? 1 : 0) -
      (held.has("KeyQ") ? 1 : 0) -
      (touchMove.down ? 1 : 0);
    if (forward !== 0 || right !== 0 || up !== 0) {
      cameraState = movePhotoCamera(
        cameraState,
        { forward, right, up, fast: held.has("ShiftLeft") || held.has("ShiftRight") },
        dt,
      );
    }
    applyCamera();
    options.render();
    photoFrameCount += 1;
    if (captureQueued) {
      captureQueued = false;
      performCapture();
    }
    publishPose();
  };

  panel.addEventListener("click", onPanelClick);
  flashEl.addEventListener("animationend", flashEnd);
  options.canvas.addEventListener("pointerdown", onPointerDown);
  options.canvas.addEventListener("pointermove", onPointerMove);
  options.canvas.addEventListener("pointerup", onPointerUp);
  options.canvas.addEventListener("pointercancel", onPointerUp);
  options.canvas.addEventListener("wheel", onWheel, { passive: false });
  window.addEventListener("keydown", onKeyDown, true);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", onBlur);
  toggleButton?.addEventListener("click", onToggleClick);
  if (toggleButton) toggleButton.hidden = false;
  const unsubscribe = subscribePreferences(() => {
    applyLocale();
  });
  applyLocale();
  if (gameEl) gameEl.dataset.photo = "off";

  return {
    get active() {
      return active;
    },
    open,
    close,
    toggle,
    frame,
    dispose() {
      if (active) close();
      unsubscribe();
      panel.removeEventListener("click", onPanelClick);
      flashEl.removeEventListener("animationend", flashEnd);
      options.canvas.removeEventListener("pointerdown", onPointerDown);
      options.canvas.removeEventListener("pointermove", onPointerMove);
      options.canvas.removeEventListener("pointerup", onPointerUp);
      options.canvas.removeEventListener("pointercancel", onPointerUp);
      options.canvas.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      toggleButton?.removeEventListener("click", onToggleClick);
      root.remove();
    },
  };
}
