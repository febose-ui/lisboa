import { boundKey, type Control } from "../player/controls";
import "./touch-controls.css";

interface TouchControlsOptions {
  readonly surface: HTMLElement;
  readonly onLook: (dx: number, dy: number) => void;
  readonly host: HTMLElement;
  readonly blocked: () => boolean;
}

/** Keys held for a stick offset, in units of its radius. */
export function stickKeys(x: number, y: number, driving = false): readonly string[] {
  const reach = Math.hypot(x, y);
  if (reach < 0.28) return [];
  const keys: string[] = [];
  // 22.5° sectors: pure directions stay pure, diagonals press two keys.
  const share = Math.sin(Math.PI / 8) * reach;
  if (y < -share) keys.push("KeyW");
  if (y > share) keys.push("KeyS");
  if (x < -share) keys.push("KeyA");
  if (x > share) keys.push("KeyD");
  if (!driving && reach > 0.92 && y < -share) keys.push("ShiftLeft");
  return keys;
}

/** `KeyboardEvent.code` for the label on a hint key cap. */
export function codeForCap(cap: string): string | undefined {
  if (cap === "Space") return "Space";
  if (cap === "Esc") return "Escape";
  return /^[A-Z]$/.test(cap) ? `Key${cap}` : undefined;
}

export interface KeyEventSink {
  press(code: string, repeat: boolean): void;
  release(code: string): void;
}

/**
 * Reference-counted key holds across every touch source. A key stays down
 * while any stick, button, cap or pointer still holds it, and `reassert`
 * restores the game's cleared key state without releasing anything.
 */
export class TouchKeyHolds {
  private readonly sources = new Map<string, readonly string[]>();
  private active = new Set<string>();

  constructor(private readonly sink: KeyEventSink) {}

  get size(): number {
    return this.sources.size;
  }

  get codes(): readonly string[] {
    return [...this.active];
  }

  set(source: string, codes: readonly string[]): void {
    if (codes.length === 0) {
      this.release(source);
      return;
    }
    this.sources.set(source, [...codes]);
    this.sync();
  }

  release(source: string): void {
    if (!this.sources.delete(source)) return;
    this.sync();
  }

  clear(): void {
    if (this.sources.size === 0 && this.active.size === 0) return;
    this.sources.clear();
    this.sync();
  }

  reassert(): void {
    for (const code of this.active) this.sink.press(code, true);
  }

  private sync(): void {
    const next = new Set<string>();
    for (const codes of this.sources.values()) for (const code of codes) next.add(code);
    for (const code of this.active) if (!next.has(code)) this.sink.release(code);
    for (const code of next) if (!this.active.has(code)) this.sink.press(code, false);
    this.active = next;
  }
}

function press(code: string, down: boolean, repeat = false) {
  window.dispatchEvent(
    new KeyboardEvent(down ? "keydown" : "keyup", {
      code,
      bubbles: true,
      cancelable: true,
      repeat,
    }),
  );
}

export function createTouchControls({ host, surface, onLook, blocked }: TouchControlsOptions) {
  document.body.classList.add("touch");
  const codes = new Map<string, string>();
  const holds = new TouchKeyHolds({
    press(code, repeat) {
      const physical = boundKey(code as Control);
      codes.set(code, physical);
      press(physical, true, repeat);
    },
    release(code) {
      press(codes.get(code) ?? code, false);
      codes.delete(code);
    },
  });
  const stick = document.createElement("div");
  stick.id = "touch-stick";
  const knob = document.createElement("i");
  stick.append(knob);
  const actions = document.createElement("div");
  actions.id = "touch-actions";
  const menu = document.createElement("details");
  menu.id = "touch-tools";
  const more = document.createElement("summary");
  more.textContent = "•••";
  const tools = document.createElement("div");
  menu.append(more, tools);
  host.append(stick, actions, menu);
  const secondary = host.querySelector(".hud-secondary");
  const dev = host.querySelectorAll(".hud select, .hud #view-mode");
  if (host.dataset.developer === "true") {
    for (const option of dev) tools.append(option);
    if (secondary) tools.append(secondary);
  }
  const labels = new Map<HTMLElement, readonly [string, string]>();
  function button(parent: HTMLElement, code: Control, en: string, pt: string) {
    const el = document.createElement("button");
    el.type = "button";
    el.dataset.code = code;
    labels.set(el, [en, pt]);
    parent.append(el);
    const release = (e: PointerEvent) => holds.release("button:" + e.pointerId);
    el.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || unavailable()) return;
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      holds.set("button:" + e.pointerId, [code]);
      menu.open = false;
    });
    for (const type of ["pointerup", "lostpointercapture", "pointercancel"] as const)
      el.addEventListener(type, release);
    el.addEventListener("click", (e) => {
      if (e.detail || unavailable()) return;
      const physical = boundKey(code);
      press(physical, true);
      press(physical, false);
      menu.open = false;
    });
    return el;
  }
  const jump = button(actions, "Space", "Jump", "Saltar");
  const car = button(actions, "KeyE", "Car", "Carro");
  const use = button(actions, "KeyF", "Use", "Usar");
  const camera = button(actions, "KeyQ", "View", "Vista");
  const cab = button(actions, "KeyG", "Cab", "Cabina");
  const horn = button(actions, "KeyH", "Horn", "Buzina");
  const lights = button(tools, "KeyL", "Lights", "Luzes");
  const handbrake = button(tools, "ShiftLeft", "Handbrake", "Travão de mão");
  button(tools, "KeyP", "Phone", "Telemóvel");
  button(tools, "KeyO", "Photo mode", "Fotografia");
  button(tools, "F2", "Clean view · tap to return", "Sem interface · toque para voltar");
  button(tools, "KeyC", "Take photo", "Fotografar");
  button(tools, "KeyV", "Camera", "Câmara");
  button(tools, "KeyT", "Travel", "Viajar");
  const practice = button(tools, "KeyG", "Practice ball", "Bola de treino");
  const cover = button(tools, "KeyX", "Cover / look back", "Abrigo / olhar atrás");
  button(tools, "KeyR", "Reload / tune", "Recarregar / rádio");
  button(tools, "KeyB", "Right car", "Endireitar");
  const prompt = host.querySelector<HTMLElement>(".chapter-prompt");
  if (prompt) {
    prompt.tabIndex = 0;
    prompt.setAttribute("role", "button");
    const open = () => {
      if (unavailable()) return;
      const physical = boundKey("KeyJ");
      press(physical, true);
      press(physical, false);
      if (host.dataset.developer === "true" && host.querySelector("#mission-panel[open]"))
        menu.open = true;
    };
    prompt.addEventListener("click", open);
    prompt.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        e.stopPropagation();
        open();
      }
    });
  }
  const unavailable = () =>
    blocked() ||
    host.dataset.screen !== "play" ||
    host.dataset.wheel === "open" ||
    host.dataset.state !== "ready" ||
    document.hidden;
  const setHold = (key: string, keys: readonly string[]) => holds.set(key, keys);
  const releaseHold = (key: string) => holds.release(key);
  let stickPointer: number | undefined;
  let stickAt = { clientX: 0, clientY: 0 };
  const moveStick = (event: { clientX: number; clientY: number }) => {
    stickAt = { clientX: event.clientX, clientY: event.clientY };
    if (unavailable()) return;
    const box = stick.getBoundingClientRect();
    const radius = box.width / 2;
    let x = (event.clientX - box.left - radius) / radius;
    let y = (event.clientY - box.top - radius) / radius;
    const reach = Math.max(1, Math.hypot(x, y));
    x /= reach;
    y /= reach;
    knob.style.transform = `translate(${x * radius * 0.62}px, ${y * radius * 0.62}px)`;
    setHold(
      "stick",
      stickKeys(x, y, host.dataset.mode === "vehicle" && host.dataset.photoMode !== "true"),
    );
  };
  const releaseStick = (event: PointerEvent) => {
    if (event.pointerId !== stickPointer) return;
    stickPointer = undefined;
    knob.style.transform = "";
    releaseHold("stick");
  };
  stick.addEventListener("pointerdown", (event) => {
    if (unavailable() || stickPointer !== undefined) return;
    event.preventDefault();
    stickPointer = event.pointerId;
    try {
      stick.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic pointers cannot be captured; holding still works.
    }
    moveStick(event);
  });
  stick.addEventListener("pointermove", (event) => {
    if (event.pointerId === stickPointer) moveStick(event);
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"] as const)
    stick.addEventListener(type, releaseStick);

  // Look: any finger that starts on the scene itself.
  let look: { id: number; x: number; y: number } | undefined;
  surface.addEventListener("pointerdown", (event) => {
    if (event.pointerType !== "touch" || look || unavailable()) return;
    event.preventDefault();
    menu.open = false;
    look = { id: event.pointerId, x: event.clientX, y: event.clientY };
    try {
      surface.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic pointers cannot be captured; dragging still works.
    }
  });
  surface.addEventListener("pointermove", (event) => {
    if (event.pointerId !== look?.id) return;
    onLook(event.clientX - look.x, event.clientY - look.y);
    look = { id: event.pointerId, x: event.clientX, y: event.clientY };
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"] as const)
    surface.addEventListener(type, (event) => {
      if (event.pointerId === look?.id) look = undefined;
    });

  function clear() {
    holds.clear();
    stickPointer = undefined;
    look = undefined;
    knob.style.transform = "";
    menu.open = false;
  }
  let previous = "";
  let context = "";
  let blockedBefore = false;
  function sync() {
    const { mode, photoMode, photoInterface, visit, weaponState, cleanView } = host.dataset;
    const playing = Boolean(host.dataset.ball && host.dataset.ball !== "off");
    const disabled = unavailable();
    const language = document.documentElement.lang === "pt-PT" ? 1 : 0;
    const armed = weaponState === "ready" || weaponState === "reloading";
    const key = [
      mode,
      photoMode,
      photoInterface,
      visit,
      language,
      disabled,
      playing,
      armed,
      cleanView,
    ].join(":");
    if (key === previous) return;
    previous = key;
    const nextContext = [mode, photoMode, visit, cleanView].join(":");
    const resume = blockedBefore && !disabled;
    if (context !== nextContext || document.hidden) clear();
    else if (disabled) {
      holds.clear();
      look = undefined;
      menu.open = false;
    }
    context = nextContext;
    blockedBefore = disabled;
    host.toggleAttribute("data-touch-blocked", disabled && host.dataset.wheel !== "open");
    const riding = mode === "transit";
    const driving = mode === "vehicle";
    const photo = photoMode === "true";
    const visiting = Boolean(visit && visit !== "outside");
    menu.hidden = disabled || photo;
    actions.hidden = disabled;
    stick.hidden = disabled || (riding && !photo);
    if (resume && stickPointer !== undefined) moveStick(stickAt);
    jump.hidden = riding || photo;
    car.hidden = !photo && (riding || visiting);
    use.hidden = driving || photo;
    camera.hidden = !riding && !photo && !playing;
    practice.hidden = riding || driving || visiting || armed;
    cab.hidden = !riding || photo;
    handbrake.hidden = lights.hidden = !driving;
    horn.hidden = !driving && !riding && !photo;
    labels.set(jump, driving ? ["Brake", "Travar"] : ["Jump", "Saltar"]);
    labels.set(car, photo ? ["Rise", "Subir"] : driving ? ["Exit", "Sair"] : ["Car", "Carro"]);
    labels.set(
      camera,
      photo ? ["Lower", "Descer"] : playing ? ["Kick", "Chutar"] : ["View", "Vista"],
    );
    labels.set(
      cover,
      playing ? ["Recall", "Recolher"] : ["Cover / look back", "Abrigo / olhar atrás"],
    );
    labels.set(
      practice,
      playing ? ["Stow ball", "Guardar bola"] : ["Practice ball", "Bola de treino"],
    );
    labels.set(horn, photo ? ["Panel", "Painel"] : riding ? ["Bell", "Sino"] : ["Horn", "Buzina"]);
    labels.set(use, riding ? ["Exit", "Sair"] : ["Use", "Usar"]);
    for (const [el, names] of labels) el.textContent = names[language];
    more.setAttribute("aria-label", language ? "Mais controlos" : "More controls");
  }
  const observer = new MutationObserver(sync);
  observer.observe(host, {
    attributes: true,
    attributeFilter: [
      "data-state",
      "data-mode",
      "data-screen",
      "data-clean-view",
      "data-wheel",
      "data-ball",
      "data-weapon-state",
      "data-visit",
      "data-photo-mode",
      "data-photo-interface",
    ],
  });
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
  observer.observe(document.body, {
    subtree: true,
    attributes: true,
    attributeFilter: ["hidden", "data-map", "aria-modal"],
  });
  window.addEventListener("blur", clear);
  document.addEventListener("visibilitychange", sync);
  window.addEventListener("pagehide", clear);
  document.addEventListener(
    "pointerdown",
    (e) => {
      if (menu.open && !menu.contains(e.target as Node)) menu.open = false;
    },
    true,
  );
  sync();
}
