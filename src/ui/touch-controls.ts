import { applyStaticLocale, currentLocale, t } from "./i18n";
import { subscribePreferences } from "./preferences";

/**
 * On-screen controls for touch devices. They press the same keys the keyboard
 * does, so walking, driving, the leash ball and missions need no second input
 * path and stay in step with the hints.
 */
export interface TouchControlsOptions {
  /** Canvas that turns drags into camera movement. */
  readonly surface: HTMLElement;
  /** Camera drag in CSS pixels. */
  readonly onLook: (dx: number, dy: number) => void;
  readonly host?: HTMLElement;
}

/** Keys held for a stick offset, in units of its radius. */
export function stickKeys(x: number, y: number): readonly string[] {
  const reach = Math.hypot(x, y);
  if (reach < 0.28) return [];
  const keys: string[] = [];
  // 22.5° sectors: pure directions stay pure, diagonals press two keys.
  const share = Math.sin(Math.PI / 8) * reach;
  if (y < -share) keys.push("KeyW");
  if (y > share) keys.push("KeyS");
  if (x < -share) keys.push("KeyA");
  if (x > share) keys.push("KeyD");
  if (reach > 0.92 && y < -share) keys.push("ShiftLeft");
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

const MOVE_BUTTONS = [
  { code: "KeyW", labelKey: "touchMoveForward", glyph: "↑" },
  { code: "KeyA", labelKey: "touchMoveLeft", glyph: "←" },
  { code: "KeyS", labelKey: "touchMoveBack", glyph: "↓" },
  { code: "KeyD", labelKey: "touchMoveRight", glyph: "→" },
] as const;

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

export function createTouchControls({
  surface,
  onLook,
  host = document.body,
}: TouchControlsOptions): void {
  const stick = document.createElement("div");
  stick.id = "touch-stick";
  stick.setAttribute("aria-hidden", "true");
  const knob = document.createElement("i");
  stick.append(knob);
  host.append(stick);
  document.body.classList.add("touch");

  const holds = new TouchKeyHolds({
    press: (code, repeat) => press(code, true, repeat),
    release: (code) => press(code, false),
  });
  let sourceSeq = 0;
  const nextSource = (prefix: string) => `${prefix}:${++sourceSeq}`;

  let watchdog = 0;
  function stopWatchdog(): void {
    if (watchdog === 0) return;
    window.clearInterval(watchdog);
    watchdog = 0;
  }
  function ensureWatchdog(): void {
    if (watchdog !== 0) return;
    watchdog = window.setInterval(tick, 250);
  }
  function setHold(source: string, codes: readonly string[]): void {
    holds.set(source, codes);
    if (holds.size > 0) ensureWatchdog();
    else stopWatchdog();
  }
  function releaseHold(source: string): void {
    holds.release(source);
    if (holds.size === 0) stopWatchdog();
  }

  function controlsBlocked(): boolean {
    if (
      document.body.classList.contains("menu-open") ||
      document.body.classList.contains("photo-mode") ||
      document.body.classList.contains("onboarding-open")
    ) {
      return true;
    }
    const game = document.querySelector<HTMLElement>("#game");
    if (game) {
      if (game.dataset.state !== "ready") return true;
      if (game.dataset.photo === "on" || game.dataset.wheel === "open") return true;
    }
    if (document.querySelector(".game-menu:not([hidden]), .onboarding:not([hidden])")) return true;
    if (document.querySelector('.lisboa-ui [role="dialog"]:not([hidden], [hidden] *)')) return true;
    return false;
  }

  function syncBlocked(): void {
    if (!controlsBlocked() && holds.size > 0) holds.reassert();
  }
  function tick(): void {
    if (holds.size === 0) {
      stopWatchdog();
      return;
    }
    if (controlsBlocked()) return;
    holds.reassert();
  }

  const observer = new MutationObserver(syncBlocked);
  observer.observe(document.body, { attributes: true, attributeFilter: ["class"] });
  observer.observe(document.body, {
    attributes: true,
    attributeFilter: ["hidden", "data-map", "data-paused"],
    subtree: true,
  });
  const gameElement = document.querySelector<HTMLElement>("#game");
  if (gameElement) {
    observer.observe(gameElement, {
      attributes: true,
      attributeFilter: ["data-state", "data-photo", "data-travel", "data-wheel"],
    });
  }

  // Screen-reader and switch users get real buttons for movement; the visual
  // stick above stays a pointer-only surface.
  const move = document.createElement("div");
  move.id = "touch-move";
  move.className = "touch-move";
  move.setAttribute("role", "group");
  move.dataset.i18nAria = "touchMove";
  const movePointers = new Map<number, string>();
  const moveKeySources = new Map<HTMLButtonElement, string>();
  for (const entry of MOVE_BUTTONS) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.code = entry.code;
    button.dataset.i18nAria = entry.labelKey;
    button.textContent = entry.glyph;
    const releasePointer = (pointerId: number) => {
      const source = movePointers.get(pointerId);
      if (!source) return;
      movePointers.delete(pointerId);
      releaseHold(source);
    };
    button.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      try {
        button.setPointerCapture(event.pointerId);
      } catch {
        // Synthetic pointers cannot be captured; holding still works.
      }
      const previous = movePointers.get(event.pointerId);
      if (previous) releaseHold(previous);
      const source = `move:${entry.code}:${event.pointerId}`;
      movePointers.set(event.pointerId, source);
      setHold(source, [entry.code]);
    });
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"] as const)
      button.addEventListener(type, (event) => releasePointer(event.pointerId));
    const releaseKey = () => {
      const source = moveKeySources.get(button);
      if (!source) return;
      moveKeySources.delete(button);
      releaseHold(source);
    };
    button.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      if (event.repeat || moveKeySources.has(button)) return;
      const source = nextSource("move-key");
      moveKeySources.set(button, source);
      setHold(source, [entry.code]);
    });
    button.addEventListener("keyup", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      releaseKey();
    });
    button.addEventListener("blur", releaseKey);
    move.append(button);
  }
  host.append(move);
  const localizeMove = () => {
    move.setAttribute("aria-label", t("touchMove"));
    applyStaticLocale(move, currentLocale());
  };
  localizeMove();
  const unsubscribe = subscribePreferences(localizeMove);

  let stickPointer: number | undefined;
  const moveStick = (event: PointerEvent) => {
    const box = stick.getBoundingClientRect();
    const radius = box.width / 2;
    let x = (event.clientX - box.left - radius) / radius;
    let y = (event.clientY - box.top - radius) / radius;
    const reach = Math.max(1, Math.hypot(x, y));
    x /= reach;
    y /= reach;
    knob.style.transform = `translate(${x * radius * 0.62}px, ${y * radius * 0.62}px)`;
    setHold("stick", stickKeys(x, y));
  };
  const releaseStick = (event: PointerEvent) => {
    if (event.pointerId !== stickPointer) return;
    stickPointer = undefined;
    knob.style.transform = "";
    releaseHold("stick");
  };
  stick.addEventListener("pointerdown", (event) => {
    if (stickPointer !== undefined) return;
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
    if (event.pointerType !== "touch" || look) return;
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

  // Hint key caps double as buttons, so the actions always fit the moment.
  const controls = document.querySelector<HTMLElement>("#controls");
  const capPointers = new Map<number, string>();
  const heldKeys = new Map<Element, string>();
  const capCode = (target: EventTarget | null): string | undefined => {
    if (!(target instanceof Element)) return undefined;
    const cap = target.closest("button.hint-cap, span")?.querySelector("kbd")?.textContent;
    return cap ? codeForCap(cap) : undefined;
  };
  controls?.addEventListener("pointerdown", (event) => {
    const code = capCode(event.target);
    if (!code) return;
    event.preventDefault();
    const previous = capPointers.get(event.pointerId);
    if (previous) releaseHold(previous);
    const source = `cap:${event.pointerId}`;
    capPointers.set(event.pointerId, source);
    setHold(source, [code]);
  });
  const releaseCapKey = (target: Element) => {
    const source = heldKeys.get(target);
    if (!source) return;
    heldKeys.delete(target);
    releaseHold(source);
  };
  controls?.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    const target = event.target instanceof Element ? event.target.closest("button.hint-cap") : null;
    if (!target) return;
    const code = capCode(target);
    if (!code) return;
    event.preventDefault();
    if (event.repeat || heldKeys.has(target)) return;
    const source = nextSource("cap-key");
    heldKeys.set(target, source);
    setHold(source, [code]);
  });
  controls?.addEventListener("keyup", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    const target = event.target instanceof Element ? event.target.closest("button.hint-cap") : null;
    if (!target || !heldKeys.has(target)) return;
    event.preventDefault();
    releaseCapKey(target);
  });
  controls?.addEventListener("focusout", (event) => {
    const target = event.target instanceof Element ? event.target.closest("button.hint-cap") : null;
    if (target) releaseCapKey(target);
  });

  const releasePointer = (pointerId: number) => {
    const moveSource = movePointers.get(pointerId);
    if (moveSource) {
      movePointers.delete(pointerId);
      releaseHold(moveSource);
    }
    const capSource = capPointers.get(pointerId);
    if (capSource) {
      capPointers.delete(pointerId);
      releaseHold(capSource);
    }
  };
  for (const type of ["pointerup", "pointercancel"] as const)
    window.addEventListener(type, (event) => releasePointer(event.pointerId));

  const resetAll = () => {
    holds.clear();
    movePointers.clear();
    capPointers.clear();
    heldKeys.clear();
    moveKeySources.clear();
    stickPointer = undefined;
    knob.style.transform = "";
    look = undefined;
    stopWatchdog();
  };
  window.addEventListener("blur", resetAll);
  window.addEventListener("focus", syncBlocked);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") resetAll();
    else syncBlocked();
  });
  window.addEventListener(
    "pagehide",
    () => {
      resetAll();
      observer.disconnect();
      unsubscribe();
    },
    { once: true },
  );
}
