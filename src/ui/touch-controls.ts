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

const MOVE_BUTTONS = [
  { code: "KeyW", labelKey: "touchMoveForward", glyph: "↑" },
  { code: "KeyA", labelKey: "touchMoveLeft", glyph: "←" },
  { code: "KeyS", labelKey: "touchMoveBack", glyph: "↓" },
  { code: "KeyD", labelKey: "touchMoveRight", glyph: "→" },
] as const;

function press(code: string, down: boolean) {
  window.dispatchEvent(
    new KeyboardEvent(down ? "keydown" : "keyup", { code, bubbles: true, cancelable: true }),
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

  // Screen-reader and switch users get real buttons for movement; the visual
  // stick above stays a pointer-only surface.
  const move = document.createElement("div");
  move.id = "touch-move";
  move.className = "touch-move";
  move.setAttribute("role", "group");
  move.dataset.i18nAria = "touchMove";
  const heldMove = new Map<string, number>();
  for (const entry of MOVE_BUTTONS) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.code = entry.code;
    button.dataset.i18nAria = entry.labelKey;
    button.textContent = entry.glyph;
    const release = () => {
      if (!heldMove.has(entry.code)) return;
      heldMove.delete(entry.code);
      press(entry.code, false);
    };
    button.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      button.setPointerCapture(event.pointerId);
      heldMove.set(entry.code, event.pointerId);
      press(entry.code, true);
    });
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"] as const)
      button.addEventListener(type, release);
    button.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      if (event.repeat || heldMove.has(entry.code)) return;
      heldMove.set(entry.code, -1);
      press(entry.code, true);
    });
    button.addEventListener("keyup", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      release();
    });
    button.addEventListener("blur", release);
    move.append(button);
  }
  host.append(move);
  const localizeMove = () => {
    move.setAttribute("aria-label", t("touchMove"));
    applyStaticLocale(move, currentLocale());
  };
  localizeMove();
  const unsubscribe = subscribePreferences(localizeMove);

  let held: readonly string[] = [];
  const hold = (next: readonly string[]) => {
    for (const code of held) if (!next.includes(code)) press(code, false);
    for (const code of next) if (!held.includes(code)) press(code, true);
    held = next;
  };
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
    hold(stickKeys(x, y));
  };
  const releaseStick = (event: PointerEvent) => {
    if (event.pointerId !== stickPointer) return;
    stickPointer = undefined;
    knob.style.transform = "";
    hold([]);
  };
  stick.addEventListener("pointerdown", (event) => {
    if (stickPointer !== undefined) return;
    event.preventDefault();
    stickPointer = event.pointerId;
    stick.setPointerCapture(event.pointerId);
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
    surface.setPointerCapture(event.pointerId);
  });
  surface.addEventListener("pointermove", (event) => {
    if (event.pointerId !== look?.id) return;
    onLook(event.clientX - look.x, event.clientY - look.y);
    look = { id: event.pointerId, x: event.clientX, y: event.clientY };
  });
  for (const type of ["pointerup", "pointercancel"] as const)
    surface.addEventListener(type, (event) => {
      if (event.pointerId === look?.id) look = undefined;
    });

  // Hint key caps double as buttons, so the actions always fit the moment.
  const controls = document.querySelector<HTMLElement>("#controls");
  const pressedCaps = new Map<number, string>();
  const capCode = (target: EventTarget | null): string | undefined => {
    if (!(target instanceof Element)) return undefined;
    const cap = target.closest("button.hint-cap, span")?.querySelector("kbd")?.textContent;
    return cap ? codeForCap(cap) : undefined;
  };
  controls?.addEventListener("pointerdown", (event) => {
    const code = capCode(event.target);
    if (!code) return;
    event.preventDefault();
    pressedCaps.set(event.pointerId, code);
    press(code, true);
  });
  for (const type of ["pointerup", "pointercancel"] as const)
    window.addEventListener(type, (event) => {
      const code = pressedCaps.get(event.pointerId);
      if (!code) return;
      pressedCaps.delete(event.pointerId);
      press(code, false);
    });
  const heldKeys = new Map<Element, string>();
  controls?.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    const target = event.target instanceof Element ? event.target.closest("button.hint-cap") : null;
    if (!target) return;
    const code = capCode(target);
    if (!code) return;
    event.preventDefault();
    if (event.repeat || heldKeys.has(target)) return;
    heldKeys.set(target, code);
    press(code, true);
  });
  controls?.addEventListener("keyup", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    const target = event.target instanceof Element ? event.target.closest("button.hint-cap") : null;
    if (!target) return;
    const code = heldKeys.get(target);
    if (!code) return;
    event.preventDefault();
    heldKeys.delete(target);
    press(code, false);
  });
  controls?.addEventListener("focusout", (event) => {
    const target = event.target instanceof Element ? event.target.closest("button.hint-cap") : null;
    if (!target) return;
    const code = heldKeys.get(target);
    if (!code) return;
    heldKeys.delete(target);
    press(code, false);
  });
  window.addEventListener("blur", () => {
    hold([]);
    for (const code of pressedCaps.values()) press(code, false);
    pressedCaps.clear();
    for (const code of heldKeys.values()) press(code, false);
    heldKeys.clear();
    for (const code of heldMove.keys()) press(code, false);
    heldMove.clear();
  });
  window.addEventListener("pagehide", unsubscribe, { once: true });
}
