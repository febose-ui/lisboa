import { translate } from "../ui/strings";
import { cycleFocus, keyboardFocus } from "../ui/dialog-focus";
import { Mesh, MeshBasicMaterial, Vector3, type Object3D } from "three";
import { gameplayCode } from "../player/controls";
import type { Vec3 } from "../contracts";
import type { GameRuntime } from "./runtime";

export const PHOTO_FILTERS = {
  none: "none",
  vivid: "saturate(1.45) contrast(1.08)",
  sepia: "sepia(0.85) contrast(1.05) brightness(1.02)",
  noir: "grayscale(1) contrast(1.22) brightness(1.02)",
} as const;

export const PHOTO_PRESETS = { morning: 8, afternoon: 15, sunset: 20.5, night: 23 } as const;

/** Job signs and the arrow over the current objective, which stay out of photos. */
export function isMissionGuide(object: Object3D) {
  return (
    object.name === "job-markers" ||
    (object instanceof Mesh &&
      object.geometry.type === "ConeGeometry" &&
      object.material instanceof MeshBasicMaterial)
  );
}

type PhotoFilter = keyof typeof PHOTO_FILTERS;

function filteredPhoto(source: HTMLCanvasElement, filter: PhotoFilter) {
  if (filter === "none") return source;
  const canvas = document.createElement("canvas");
  canvas.width = source.width;
  canvas.height = source.height;
  const ctx = canvas.getContext("2d");
  if (!ctx || !("filter" in ctx)) return;
  ctx.filter = PHOTO_FILTERS[filter];
  ctx.drawImage(source, 0, 0);
  return canvas;
}

export const PHOTO_CAMERA_LIMITS = {
  minPitch: -1.35,
  maxPitch: 1.35,
  minFov: 28,
  maxFov: 70,
  minFocus: 2,
  maxFocus: 160,
  walkSpeed: 7.5,
  sprintSpeed: 28,
  maxAperture: 0.00018,
  maxBlur: 0.012,
} as const;

export interface PhotoMovementInput {
  readonly forward: number;
  readonly right: number;
  readonly up: number;
  readonly lookX: number;
  readonly lookY: number;
  readonly sprint: boolean;
}

export interface PhotoDepthOfFieldSettings {
  readonly enabled: boolean;
  readonly focus: number;
  readonly aperture: number;
  readonly maxblur: number;
}

interface WeatherControl {
  readonly mode: string;
  setMode(mode: string): void;
}

interface PhotoPost {
  setExposureLock(value: boolean): void;
  setDepthOfField(settings: PhotoDepthOfFieldSettings): void;
}

interface PhotoModeOptions {
  readonly post?: PhotoPost;
  readonly weather?: WeatherControl;
  readonly captureFrame?: () => void;
  /** Raises the render target for one capture and returns the restore callback. */
  readonly prepareCapture?: (scale: number) => () => void;
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function wrapAngle(angle: number) {
  const wrapped = angle % (Math.PI * 2);
  if (wrapped > Math.PI) return wrapped - Math.PI * 2;
  if (wrapped < -Math.PI) return wrapped + Math.PI * 2;
  return wrapped;
}

export function photoDirection(yaw: number, pitch: number): Vec3 {
  const horizontal = Math.cos(pitch);
  return {
    x: -Math.sin(yaw) * horizontal,
    y: Math.sin(pitch),
    z: -Math.cos(yaw) * horizontal,
  };
}

export function yawPitchFromLook(eye: Vec3, look: Vec3) {
  const x = look.x - eye.x;
  const y = look.y - eye.y;
  const z = look.z - eye.z;
  const horizontal = Math.hypot(x, z);
  return {
    yaw: Math.atan2(-x, -z),
    pitch: Math.atan2(y, horizontal),
  };
}

export function photoApertureValue(normalized: number) {
  return clamp(normalized, 0, 1) * PHOTO_CAMERA_LIMITS.maxAperture;
}

export function photoCaptureScale(value: number) {
  if (!Number.isFinite(value)) return 1;
  return clamp(Math.round(value * 4) / 4, 1, 1.5);
}

/** Focus on whoever is being played, seen from the camera. */
export function photoSubjectFocus(eye: Vec3, subject: Vec3) {
  const metres = Math.hypot(subject.x - eye.x, subject.y + 1 - eye.y, subject.z - eye.z);
  return clamp(Math.round(metres), PHOTO_CAMERA_LIMITS.minFocus, PHOTO_CAMERA_LIMITS.maxFocus);
}

/** The lens after a turn of the mouse wheel. */
export function photoWheelFov(fov: number, deltaY: number) {
  return clamp(fov + deltaY * 0.02, PHOTO_CAMERA_LIMITS.minFov, PHOTO_CAMERA_LIMITS.maxFov);
}

export function photoMoveVector(yaw: number, pitch: number, input: PhotoMovementInput): Vec3 {
  const forwardAmount = clamp(input.forward, -1, 1);
  const rightAmount = clamp(input.right, -1, 1);
  const upAmount = clamp(input.up, -1, 1);
  const forward = photoDirection(yaw, pitch);
  const right = { x: Math.cos(yaw), y: 0, z: -Math.sin(yaw) };
  return {
    x: forward.x * forwardAmount + right.x * rightAmount,
    y: forward.y * forwardAmount + upAmount,
    z: forward.z * forwardAmount + right.z * rightAmount,
  };
}

export function createPhotoMode(runtime: GameRuntime, options: PhotoModeOptions = {}) {
  const { camera, scene, play, player, game, renderer, terrain, streamer, clock, tr, flash, real } =
    runtime;
  const root = document.createElement("section");
  root.className = "photo-mode";
  root.tabIndex = -1;
  let priorFocus: HTMLElement | null = null;
  root.hidden = true;
  root.innerHTML = `
    <div class="photo-mode-panel" role="dialog" aria-labelledby="photo-title">
      <header>
        <h2 id="photo-title" data-copy="title"></h2>
        <button type="button" data-action="exit" aria-label="Exit photo mode">×</button>
      </header>
      <label><span data-copy="filter"></span><select data-control="filter">
        ${Object.keys(PHOTO_FILTERS)
          .map((key) => `<option value="${key}" data-copy="${key}"></option>`)
          .join("")}
      </select></label>
      <label><span data-copy="preset"></span><select data-control="preset">
        <option value="" data-copy="custom"></option>
        ${Object.keys(PHOTO_PRESETS)
          .map((key) => `<option value="${key}" data-copy="${key}"></option>`)
          .join("")}
      </select></label>
      <label><span data-copy="time"></span><input data-control="time" type="range" min="0" max="23.75" step="0.25"><output data-output="time"></output></label>
      <label><span data-copy="weather"></span><select data-control="weather">
        <option value="auto" data-copy="weatherAuto"></option>
        <option value="clear" data-copy="weatherClear"></option>
        <option value="haze" data-copy="weatherHaze"></option>
        <option value="cloudy" data-copy="weatherCloudy"></option>
        <option value="rain" data-copy="weatherRain"></option>
        <option value="storm" data-copy="weatherStorm"></option>
        <option value="fog" data-copy="weatherFog"></option>
      </select></label>
      <label><span data-copy="exposureLock"></span><input data-control="exposureLock" type="checkbox"></label>
      <label><span data-copy="focus"></span><input data-control="focus" type="range" min="2" max="160" step="1"><output data-output="focus"></output></label>
      <label><span data-copy="aperture"></span><input data-control="aperture" type="range" min="0" max="1" step="0.01"><output data-output="aperture"></output></label>
      <label><span data-copy="fov"></span><input data-control="fov" type="range" min="28" max="70" step="1"><output data-output="fov"></output></label>
      <label><span data-copy="captureScale"></span><input data-control="captureScale" type="range" min="1" max="1.5" step="0.25"><output data-output="captureScale"></output></label>
      <div class="photo-mode-actions">
        <button type="button" data-action="capture" data-copy="capture"></button>
        <button type="button" data-action="hide" data-copy="hide"></button>
      </div>
      <p data-copy="help"></p>
      <output class="photo-mode-status" aria-live="polite"></output>
    </div>`;
  game.append(root);

  const panel = root.querySelector<HTMLElement>(".photo-mode-panel")!;
  const status = root.querySelector<HTMLOutputElement>(".photo-mode-status")!;
  const timeInput = root.querySelector<HTMLInputElement>('[data-control="time"]')!;
  const filterInput = root.querySelector<HTMLSelectElement>('[data-control="filter"]')!;
  const presetInput = root.querySelector<HTMLSelectElement>('[data-control="preset"]')!;
  const weatherInput = root.querySelector<HTMLSelectElement>('[data-control="weather"]')!;
  const focusInput = root.querySelector<HTMLInputElement>('[data-control="focus"]')!;
  const apertureInput = root.querySelector<HTMLInputElement>('[data-control="aperture"]')!;
  const fovInput = root.querySelector<HTMLInputElement>('[data-control="fov"]')!;
  const captureScaleInput = root.querySelector<HTMLInputElement>('[data-control="captureScale"]')!;
  const timeOutput = root.querySelector<HTMLOutputElement>('[data-output="time"]')!;
  const focusOutput = root.querySelector<HTMLOutputElement>('[data-output="focus"]')!;
  const apertureOutput = root.querySelector<HTMLOutputElement>('[data-output="aperture"]')!;
  const fovOutput = root.querySelector<HTMLOutputElement>('[data-output="fov"]')!;
  const captureScaleOutput = root.querySelector<HTMLOutputElement>('[data-output="captureScale"]')!;
  const direction = new Vector3();
  const lookTarget = new Vector3();
  const position = new Vector3();
  const velocity = new Vector3();
  const desired = new Vector3();
  let yaw = 0;
  let pitch = 0;
  let focusDistance = 18;
  let apertureAmount = 0.18;
  let fov = 50;
  let captureScale = 1;
  let active = false;
  let interfaceVisible = true;
  let priorOverride: typeof play.cameraOverride;
  let filter: PhotoFilter = "none";
  let prior: { hour: number; weather?: string; wetness?: number; filter: string } | undefined;
  let capturing = false;
  let guides: Object3D[] = [];

  function setFilter(value: string) {
    if (!Object.hasOwn(PHOTO_FILTERS, value) || !active) return;
    filter = value as PhotoFilter;
    filterInput.value = filter;
    renderer.domElement.style.filter =
      filter === "none" ? (prior?.filter ?? "") : PHOTO_FILTERS[filter];
  }

  function localize() {
    const copy: Record<string, [string, string]> = {
      title: ["Photo mode", "Modo fotografia"],
      filter: ["Filter", "Filtro"],
      none: ["Original", "Original"],
      vivid: ["Vivid", "Vívido"],
      noir: ["Noir", "Preto e branco"],
      sepia: ["Sepia", "Sépia"],
      preset: ["Light", "Luz"],
      custom: ["Custom", "Manual"],
      morning: ["Morning", "Manhã"],
      afternoon: ["Afternoon", "Tarde"],
      sunset: ["Sunset", "Pôr do sol"],
      night: ["Night", "Noite"],
      time: ["Time", "Hora"],
      weather: ["Weather", "Tempo"],
      weatherAuto: ["Automatic", "Automático"],
      weatherClear: ["Clear", "Limpo"],
      weatherHaze: ["Haze", "Bruma"],
      weatherCloudy: ["Cloudy", "Nublado"],
      weatherRain: ["Rain", "Chuva"],
      weatherStorm: ["Storm", "Tempestade"],
      weatherFog: ["Fog", "Nevoeiro"],
      exposureLock: [translate("en", "exposureLock"), translate("pt-PT", "exposureLock")],
      focus: ["Focus", "Foco"],
      aperture: ["Depth of field", "Profundidade de campo"],
      fov: ["Lens", "Objetiva"],
      captureScale: ["Capture resolution", "Resolução da captura"],
      capture: ["Capture", "Capturar"],
      hide: ["Hide interface", "Ocultar interface"],
      help: document.body.classList.contains("touch")
        ? [
            "Fly with the stick. Drag the street to look around. Tap Panel to show or hide these controls.",
            "Use o manípulo para voar. Arraste a rua para olhar em redor. Toque em Painel para mostrar ou ocultar o painel.",
          ]
        : [
            "WASD fly · drag to look · wheel to zoom · E/Q rise/fall · Shift fast · C capture · H hide panel · O or Esc exit",
            "WASD voar · arrastar para olhar · roda para ampliar · E/Q subir/descer · Shift rápido · C capturar · H ocultar painel · O ou Esc sair",
          ],
    };
    for (const element of root.querySelectorAll<HTMLElement>("[data-copy]")) {
      const text = copy[element.dataset.copy ?? ""];
      if (text) element.textContent = tr(text[0], text[1]);
    }
    root.setAttribute("aria-label", tr("Photo mode", "Modo fotografia"));
    panel.setAttribute("aria-label", tr("Photo mode controls", "Controlos do modo fotografia"));
    root
      .querySelector<HTMLButtonElement>('[data-action="exit"]')
      ?.setAttribute("aria-label", tr("Exit photo mode", "Sair do modo fotografia"));
  }

  function hourText(hour: number) {
    const minutes = Math.floor(hour * 60);
    return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
  }

  function applyDepthOfField() {
    options.post?.setDepthOfField({
      enabled: active && apertureAmount > 0,
      focus: focusDistance,
      aperture: photoApertureValue(apertureAmount),
      maxblur: PHOTO_CAMERA_LIMITS.maxBlur,
    });
  }

  function syncCameraOverride() {
    const forward = photoDirection(yaw, pitch);
    direction.set(forward.x, forward.y, forward.z);
    lookTarget.copy(position).addScaledVector(direction, 80);
    play.cameraOverride = {
      eye: [position.x, position.y, position.z],
      look: [lookTarget.x, lookTarget.y, lookTarget.z],
      fov,
    };
  }

  function syncControls() {
    timeInput.value = clock.state.timeOfDay.toFixed(2);
    presetInput.value =
      Object.entries(PHOTO_PRESETS).find(([, hour]) => hour === clock.state.timeOfDay)?.[0] ?? "";
    timeOutput.value = hourText(clock.state.timeOfDay);
    weatherInput.value = options.weather?.mode ?? "auto";
    focusInput.value = String(Math.round(focusDistance));
    focusOutput.value = `${Math.round(focusDistance)} m`;
    apertureInput.value = apertureAmount.toFixed(2);
    apertureOutput.value = `${Math.round(apertureAmount * 100)}%`;
    fovInput.value = String(Math.round(fov));
    fovOutput.value = `${Math.round(fov)}°`;
    captureScaleInput.value = captureScale.toFixed(2);
    captureScaleOutput.value = `${Math.round(captureScale * 100)}%`;
  }

  function setHour(hour: number) {
    if (!Number.isFinite(hour)) return;
    clock.setTimeOfDay(hour);
    syncControls();
  }

  function setWeather(mode: string) {
    options.weather?.setMode(mode);
    if (active) {
      const targetWetness = clamp(clock.state.weather.precipitation * 1.2, 0, 1);
      runtime.world?.environment?.setWetness(targetWetness);
    }
    syncControls();
  }

  function setDepthOfField(settings: { focus?: number; aperture?: number }) {
    if (settings.focus !== undefined && Number.isFinite(settings.focus))
      focusDistance = clamp(
        settings.focus,
        PHOTO_CAMERA_LIMITS.minFocus,
        PHOTO_CAMERA_LIMITS.maxFocus,
      );
    if (settings.aperture !== undefined && Number.isFinite(settings.aperture))
      apertureAmount = clamp(settings.aperture, 0, 1);
    applyDepthOfField();
    syncControls();
  }

  function setFov(next: number) {
    if (!Number.isFinite(next)) return;
    fov = clamp(next, PHOTO_CAMERA_LIMITS.minFov, PHOTO_CAMERA_LIMITS.maxFov);
    syncCameraOverride();
    syncControls();
  }

  function setInterfaceVisible(visible: boolean) {
    interfaceVisible = visible;
    root.hidden = !active || !interfaceVisible;
    game.dataset.photoInterface = String(interfaceVisible);
  }

  function enter() {
    if (!real || active) return false;
    priorFocus = keyboardFocus();
    active = true;
    prior = {
      hour: clock.state.timeOfDay,
      weather: options.weather?.mode,
      wetness: runtime.world?.environment?.state.wetness,
      filter: renderer.domElement.style.filter,
    };
    setFilter(filter);
    priorOverride = play.cameraOverride;
    if (camera.position.lengthSq() < 0.01) {
      const actor = runtime.player.state;
      const forwardX = -Math.sin(actor.heading);
      const forwardZ = -Math.cos(actor.heading);
      position.set(
        actor.position.x - forwardX * 4.2,
        actor.position.y + 2.35,
        actor.position.z - forwardZ * 4.2,
      );
      yaw = actor.heading;
      pitch = -0.14;
    } else {
      position.copy(camera.position);
      camera.getWorldDirection(direction);
      const orientation = yawPitchFromLook(
        { x: 0, y: 0, z: 0 },
        { x: direction.x, y: direction.y, z: direction.z },
      );
      yaw = orientation.yaw;
      pitch = clamp(orientation.pitch, PHOTO_CAMERA_LIMITS.minPitch, PHOTO_CAMERA_LIMITS.maxPitch);
    }
    velocity.set(0, 0, 0);
    localize();
    const driving = play.vehicle.state.driverId === "player";
    const subject = play.ride?.position ?? (driving ? play.vehicle.state : player.state).position;
    focusDistance = photoSubjectFocus(position, subject);
    syncControls();
    applyDepthOfField();
    syncCameraOverride();
    guides = scene.children.filter(isMissionGuide);
    scene.remove(...guides);
    game.dataset.photoMode = "true";
    setInterfaceVisible(true);
    root.focus({ preventScroll: true });
    flash(tr("Photo mode · O exit", "Modo fotografia · O sair"));
    return true;
  }

  function exit() {
    if (!active) return false;
    active = false;
    if (prior) {
      renderer.domElement.style.filter = prior.filter;
      clock.setTimeOfDay(prior.hour);
      if (prior.weather) options.weather?.setMode(prior.weather);
      if (prior.wetness !== undefined) runtime.world?.environment?.setWetness(prior.wetness);
      prior = undefined;
    }
    if (guides.length) scene.add(...guides);
    guides = [];
    options.post?.setExposureLock(false);
    root.querySelector<HTMLInputElement>('[data-control="exposureLock"]')!.checked = false;
    velocity.set(0, 0, 0);
    play.cameraOverride = priorOverride;
    priorOverride = undefined;
    game.dataset.photoMode = "false";
    root.hidden = true;
    if (priorFocus?.isConnected) priorFocus.focus({ preventScroll: true });
    priorFocus = null;
    applyDepthOfField();
    return true;
  }

  function update(frameSeconds: number, input: PhotoMovementInput) {
    if (!active) return;
    yaw = wrapAngle(yaw - input.lookX);
    pitch = clamp(pitch - input.lookY, PHOTO_CAMERA_LIMITS.minPitch, PHOTO_CAMERA_LIMITS.maxPitch);
    const move = photoMoveVector(yaw, pitch, input);
    const speed = input.sprint ? PHOTO_CAMERA_LIMITS.sprintSpeed : PHOTO_CAMERA_LIMITS.walkSpeed;
    desired.set(move.x * speed, move.y * speed, move.z * speed);
    velocity.lerp(desired, 1 - Math.exp(-10 * frameSeconds));
    position.addScaledVector(velocity, frameSeconds);
    const ground = terrain.getHeightAt(position.x, position.z);
    if (ground !== undefined) position.y = Math.max(position.y, ground + 0.35);
    syncCameraOverride();
  }

  async function view(eye: [number, number, number], look: [number, number, number]) {
    if (!active) enter();
    play.travelling = true;
    try {
      await streamer.update({ x: eye[0], z: eye[2] });
    } finally {
      play.travelling = false;
    }
    play.lastStreamFocus = { x: eye[0], y: 0, z: eye[2] };
    position.set(eye[0], eye[1], eye[2]);
    velocity.set(0, 0, 0);
    const orientation = yawPitchFromLook(
      { x: eye[0], y: eye[1], z: eye[2] },
      { x: look[0], y: look[1], z: look[2] },
    );
    yaw = orientation.yaw;
    pitch = clamp(orientation.pitch, PHOTO_CAMERA_LIMITS.minPitch, PHOTO_CAMERA_LIMITS.maxPitch);
    syncCameraOverride();
    return api.state;
  }

  function capture() {
    if (!active || capturing) return false;
    syncCameraOverride();
    const restoreCaptureSize = options.prepareCapture?.(captureScale) ?? (() => {});
    capturing = true;
    const failure = () => {
      capturing = false;
      status.value = tr("Could not save photo", "Não foi possível guardar a fotografia");
    };
    try {
      options.captureFrame?.();
      const picture = filteredPhoto(renderer.domElement, filter);
      if (!picture) {
        failure();
        return false;
      }
      picture.toBlob((blob) => {
        if (!blob) return failure();
        capturing = false;
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        const stamp = new Date().toISOString().replace(/[:.]/g, "-");
        link.href = url;
        link.download = `lisboa-photo-${stamp}.png`;
        link.click();
        game.dispatchEvent(new Event("lisboa:photo"));
        setTimeout(() => URL.revokeObjectURL(url), 5000);
        status.value = tr("Photo captured", "Fotografia capturada");
      }, "image/png");
      return true;
    } catch {
      failure();
      return false;
    } finally {
      restoreCaptureSize();
    }
  }

  root.addEventListener("input", (event) => {
    const control = event.target;
    if (!(control instanceof HTMLInputElement)) return;
    if (control.dataset.control === "exposureLock") options.post?.setExposureLock(control.checked);
    else if (control.dataset.control === "time") setHour(control.valueAsNumber);
    else if (control.dataset.control === "focus") setDepthOfField({ focus: control.valueAsNumber });
    else if (control.dataset.control === "aperture")
      setDepthOfField({ aperture: control.valueAsNumber });
    else if (control.dataset.control === "fov") setFov(control.valueAsNumber);
    else if (control.dataset.control === "captureScale") {
      captureScale = photoCaptureScale(control.valueAsNumber);
      syncControls();
    }
  });
  renderer.domElement.addEventListener(
    "wheel",
    (event) => {
      if (!active) return;
      event.preventDefault();
      setFov(photoWheelFov(fov, event.deltaY));
    },
    { passive: false },
  );
  weatherInput.addEventListener("change", () => setWeather(weatherInput.value));
  filterInput.addEventListener("change", () => setFilter(filterInput.value));
  presetInput.addEventListener("change", () => {
    if (Object.hasOwn(PHOTO_PRESETS, presetInput.value))
      setHour(PHOTO_PRESETS[presetInput.value as keyof typeof PHOTO_PRESETS]);
  });
  root.addEventListener("click", (event) => {
    const action = event.target instanceof Element ? event.target.closest("[data-action]") : null;
    switch (action?.getAttribute("data-action")) {
      case "capture":
        capture();
        break;
      case "hide":
        setInterfaceVisible(false);
        break;
      case "exit":
        exit();
        break;
    }
  });
  window.addEventListener(
    "keydown",
    (event) => {
      if (!active) return;
      const code = gameplayCode(event.code);
      if (event.code === "Tab") {
        event.stopImmediatePropagation();
        if (!interfaceVisible) setInterfaceVisible(true);
        cycleFocus(root, event);
        return;
      }
      if (["KeyM", "KeyP", "KeyJ", "KeyT"].includes(code)) {
        event.stopImmediatePropagation();
        return;
      }
      if (event.repeat) return;
      if (code === "Escape" || code === "KeyO") {
        exit();
        event.preventDefault();
        event.stopImmediatePropagation();
      } else if (code === "KeyH") {
        setInterfaceVisible(!interfaceVisible);
        event.preventDefault();
        event.stopImmediatePropagation();
      } else if (code === "KeyC") {
        capture();
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    },
    true,
  );

  const api = {
    enter,
    exit,
    update,
    view,
    capture,
    setHour,
    setFilter,
    setWeather,
    setDepthOfField,
    setFov,
    setInterfaceVisible,
    get active() {
      return active;
    },
    get interfaceVisible() {
      return interfaceVisible;
    },
    get state() {
      return {
        active,
        interfaceVisible,
        filter,
        position: {
          x: +position.x.toFixed(3),
          y: +position.y.toFixed(3),
          z: +position.z.toFixed(3),
        },
        yaw: +yaw.toFixed(4),
        pitch: +pitch.toFixed(4),
        fov,
        focus: focusDistance,
        aperture: apertureAmount,
        hour: clock.state.timeOfDay,
        weather: options.weather?.mode ?? "auto",
      };
    },
  };
  return api;
}

export type PhotoMode = ReturnType<typeof createPhotoMode>;
