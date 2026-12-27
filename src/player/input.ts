import { browserShortcut, gameplayCode } from "./controls";
import type { PlayerInput } from "../contracts";

export interface GamepadButtonSnapshot {
  readonly pressed: boolean;
  readonly value: number;
}

export interface GamepadSnapshot {
  readonly axes: readonly number[];
  readonly buttons: readonly GamepadButtonSnapshot[];
}

export interface InputMapping {
  /** Radians of look per pixel of mouse movement. */
  readonly sensitivity: number;
  /** Radians per second at full right-stick deflection. */
  readonly gamepadLookRate: number;
  readonly deadzone: number;
  readonly invertLookY: boolean;
}

export const DEFAULT_INPUT_MAPPING: InputMapping = {
  sensitivity: 0.0022,
  gamepadLookRate: 2.6,
  deadzone: 0.18,
  invertLookY: false,
};

export interface PlayerInputSourceOptions {
  /** Element that receives pointer lock and drag-look. */
  readonly element: HTMLElement;
  readonly sensitivity?: number;
  readonly gamepadIndex?: number;
  readonly deadzone?: number;
  readonly gamepadLookRate?: number;
  readonly invertLookY?: boolean;
  readonly pointerLock?: boolean;
  readonly managesPause?: () => boolean;
  readonly onPauseToggle?: (paused: boolean) => void;
}

const FORWARD_KEYS = ["KeyW", "ArrowUp"] as const;
const BACK_KEYS = ["KeyS", "ArrowDown"] as const;
const LEFT_KEYS = ["KeyA", "ArrowLeft"] as const;
const RIGHT_KEYS = ["KeyD", "ArrowRight"] as const;
const SPRINT_KEYS = ["ShiftLeft", "ShiftRight"] as const;
const JUMP_KEYS = ["Space"] as const;
const INTERACT_KEYS = ["KeyE"] as const;

const GAMEPAD_JUMP = 0;
const GAMEPAD_INTERACT = 2;
const GAMEPAD_SPRINT = [5, 7] as const;
const GAMEPAD_PAUSE = 9;
const GAMEPAD_DPAD = { up: 12, down: 13, left: 14, right: 15 } as const;

function clampAxis(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return value < -1 ? -1 : value > 1 ? 1 : value;
}

function radialDeadzone(x: number, y: number, deadzone: number): { x: number; y: number } {
  const length = Math.hypot(x, y);
  if (length <= deadzone || length < 1e-6) return { x: 0, y: 0 };
  const scaled = Math.min(1, (length - deadzone) / (1 - deadzone));
  return { x: (x / length) * scaled, y: (y / length) * scaled };
}

function anyPressed(keys: ReadonlySet<string>, codes: readonly string[]): boolean {
  return codes.some((code) => keys.has(code));
}

/**
 * Device-agnostic input mapping. Pure enough to unit test without a DOM:
 * keyboard events, mouse look and a gamepad snapshot go in, `PlayerInput` comes
 * out. Pausing drops all held keys and accumulated look so resuming never
 * produces a stuck key or a jump from a stale press.
 */
export class PlayerInputMapper {
  private mappingValue: InputMapping;

  private readonly keys = new Set<string>();
  private lookX = 0;
  private lookY = 0;
  private gamepad: GamepadSnapshot | null = null;
  private previousPause = false;
  private pauseEdge = false;
  private paused = false;

  constructor(mapping: Partial<InputMapping> = {}) {
    this.mappingValue = DEFAULT_INPUT_MAPPING;
    this.configure(mapping);
  }

  get mapping(): InputMapping {
    return this.mappingValue;
  }

  configure(mapping: Partial<InputMapping>): void {
    this.mappingValue = {
      sensitivity: mapping.sensitivity ?? this.mapping.sensitivity,
      gamepadLookRate: mapping.gamepadLookRate ?? this.mapping.gamepadLookRate,
      deadzone: mapping.deadzone ?? this.mapping.deadzone,
      invertLookY: mapping.invertLookY ?? this.mapping.invertLookY,
    };
    this.clearHeld();
  }

  get isPaused(): boolean {
    return this.paused;
  }

  keyDown(code: string): void {
    if (this.paused) return;
    this.keys.add(code);
  }

  keyUp(code: string): void {
    this.keys.delete(code);
  }

  /** Adds look in radians. The DOM source converts mouse pixels first. */
  addLook(yawRadians: number, pitchRadians: number): void {
    if (this.paused) return;
    if (!Number.isFinite(yawRadians) || !Number.isFinite(pitchRadians)) return;
    this.lookX += yawRadians;
    this.lookY += this.mapping.invertLookY ? -pitchRadians : pitchRadians;
  }

  setGamepad(snapshot: GamepadSnapshot | null): void {
    this.gamepad = snapshot;
    const pausePressed = this.pausePressed(snapshot);
    this.pauseEdge = pausePressed && !this.previousPause;
    this.previousPause = pausePressed;
  }

  takePauseEdge(): boolean {
    const value = this.pauseEdge;
    this.pauseEdge = false;
    return value;
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) this.clearHeld();
  }

  /** Drops every held key and look delta without changing pause state. */
  clearHeld(): void {
    this.keys.clear();
    this.clearLook();
  }

  clearLook(): void {
    this.lookX = 0;
    this.lookY = 0;
  }

  reset(): void {
    this.clearHeld();
    this.gamepad = null;
    this.pauseEdge = false;
    this.previousPause = false;
  }

  /** Reads one frame of input and consumes accumulated look. */
  read(deltaSeconds: number): PlayerInput {
    if (this.paused) {
      this.lookX = 0;
      this.lookY = 0;
      return neutralInput();
    }
    const dt = Number.isFinite(deltaSeconds) && deltaSeconds > 0 ? deltaSeconds : 0;
    const pad = this.gamepad;
    const stick = pad
      ? radialDeadzone(
          clampAxis(pad.axes[0] ?? 0),
          clampAxis(pad.axes[1] ?? 0),
          this.mapping.deadzone,
        )
      : { x: 0, y: 0 };
    const look = pad
      ? radialDeadzone(
          clampAxis(pad.axes[2] ?? 0),
          clampAxis(pad.axes[3] ?? 0),
          this.mapping.deadzone,
        )
      : { x: 0, y: 0 };

    const dpadForward =
      (pad?.buttons[GAMEPAD_DPAD.up]?.pressed ? 1 : 0) -
      (pad?.buttons[GAMEPAD_DPAD.down]?.pressed ? 1 : 0);
    const dpadRight =
      (pad?.buttons[GAMEPAD_DPAD.right]?.pressed ? 1 : 0) -
      (pad?.buttons[GAMEPAD_DPAD.left]?.pressed ? 1 : 0);

    const keyboardForward =
      Number(anyPressed(this.keys, FORWARD_KEYS)) - Number(anyPressed(this.keys, BACK_KEYS));
    const keyboardRight =
      Number(anyPressed(this.keys, RIGHT_KEYS)) - Number(anyPressed(this.keys, LEFT_KEYS));

    const lookX = this.lookX + look.x * this.mapping.gamepadLookRate * dt;
    const lookY =
      this.lookY +
      (this.mapping.invertLookY ? -look.y : look.y) * this.mapping.gamepadLookRate * dt;
    this.lookX = 0;
    this.lookY = 0;

    return {
      forward: keyboardForward - stick.y + dpadForward,
      right: keyboardRight + stick.x + dpadRight,
      lookX,
      lookY,
      sprint:
        anyPressed(this.keys, SPRINT_KEYS) ||
        GAMEPAD_SPRINT.some((index) => pad?.buttons[index]?.pressed === true),
      jump: anyPressed(this.keys, JUMP_KEYS) || pad?.buttons[GAMEPAD_JUMP]?.pressed === true,
      interact:
        anyPressed(this.keys, INTERACT_KEYS) || pad?.buttons[GAMEPAD_INTERACT]?.pressed === true,
    };
  }

  private pausePressed(snapshot: GamepadSnapshot | null): boolean {
    return snapshot?.buttons[GAMEPAD_PAUSE]?.pressed === true;
  }
}

function neutralInput(): PlayerInput {
  return {
    forward: 0,
    right: 0,
    lookX: 0,
    lookY: 0,
    sprint: false,
    jump: false,
    interact: false,
  };
}

function snapshotGamepad(gamepad: Gamepad | null | undefined): GamepadSnapshot | null {
  if (!gamepad) return null;
  return {
    axes: gamepad.axes,
    buttons: gamepad.buttons.map((button) => ({
      pressed: button.pressed,
      value: button.value,
    })),
  };
}

/**
 * DOM binding for `PlayerInputMapper`: WASD/arrows, Shift, Space, E, pointer-lock
 * or drag look, and a standard-mapping gamepad. Escape toggles pause. Add
 * `dispose()` to any scene teardown path.
 */
export class PlayerInputSource {
  readonly mapper: PlayerInputMapper;

  private readonly element: HTMLElement;
  private readonly document: Document;
  private readonly window: Window;
  private readonly gamepadIndex: number;
  private readonly pointerLockEnabled: boolean;
  private readonly onPauseToggle: ((paused: boolean) => void) | undefined;
  private readonly managesPause: (() => boolean) | undefined;
  private dragging = false;
  private disposed = false;
  private pausedValue = false;
  private gamepadReleaseRequired = false;
  /** When the game shell routes the buttons through remappable commands the
   * mapper only consumes the sticks. Standalone scenes keep their defaults. */
  gamepadCommands = false;
  swapSticks = false;

  constructor(options: PlayerInputSourceOptions) {
    this.element = options.element;
    this.document = options.element.ownerDocument;
    this.window = this.document.defaultView ?? window;
    this.gamepadIndex = options.gamepadIndex ?? 0;
    this.pointerLockEnabled = options.pointerLock ?? true;
    this.onPauseToggle = options.onPauseToggle;
    this.managesPause = options.managesPause;
    this.mapper = new PlayerInputMapper({
      sensitivity: options.sensitivity,
      gamepadLookRate: options.gamepadLookRate,
      deadzone: options.deadzone,
      invertLookY: options.invertLookY,
    });

    this.window.addEventListener("keydown", this.handleKeyDown, { passive: false });
    this.window.addEventListener("keyup", this.handleKeyUp);
    this.window.addEventListener("blur", this.handleBlur);
    this.window.addEventListener("mousemove", this.handleMouseMove);
    this.window.addEventListener("mousedown", this.handleMouseDown);
    this.window.addEventListener("mouseup", this.handleMouseUp);
    this.document.addEventListener("visibilitychange", this.handleVisibility);
    this.document.addEventListener("pointerlockchange", this.handlePointerLockChange);
  }

  get paused(): boolean {
    return this.pausedValue;
  }

  get isPointerLocked(): boolean {
    return this.document.pointerLockElement === this.element;
  }

  setPaused(paused: boolean): void {
    this.pausedValue = paused;
    this.mapper.setPaused(paused);
    if (paused) this.gamepadReleaseRequired = true;
    if (paused && this.isPointerLocked) this.document.exitPointerLock();
  }

  requestPointerLock(): void {
    if (!this.pointerLockEnabled || this.pausedValue) return;
    const request = this.element.requestPointerLock;
    if (typeof request === "function") {
      const result = request.call(this.element) as unknown;
      if (result instanceof Promise) result.catch(() => undefined);
    }
  }

  read(deltaSeconds: number): PlayerInput {
    if (this.disposed) return neutralInput();
    const navigatorRef = this.window.navigator;
    const pads =
      typeof navigatorRef.getGamepads === "function" ? navigatorRef.getGamepads() : undefined;
    let snapshot = snapshotGamepad(pads?.[this.gamepadIndex] ?? null);
    if (!this.pausedValue && this.gamepadReleaseRequired) {
      const held =
        snapshot?.buttons.some((button) => button.pressed) ||
        snapshot?.axes.some((axis) => Math.abs(axis) > this.mapper.mapping.deadzone);
      if (held) snapshot = null;
      else this.gamepadReleaseRequired = false;
    }
    if (snapshot && this.gamepadCommands) {
      const axes = snapshot.axes;
      snapshot = {
        axes: this.swapSticks ? [axes[2] ?? 0, axes[3] ?? 0, axes[0] ?? 0, axes[1] ?? 0] : axes,
        buttons: [],
      };
    }
    this.mapper.setGamepad(snapshot);
    if (this.mapper.takePauseEdge() && (this.managesPause?.() ?? true)) this.togglePause();
    return this.mapper.read(deltaSeconds);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.window.removeEventListener("keydown", this.handleKeyDown);
    this.window.removeEventListener("keyup", this.handleKeyUp);
    this.window.removeEventListener("blur", this.handleBlur);
    this.window.removeEventListener("mousemove", this.handleMouseMove);
    this.window.removeEventListener("mousedown", this.handleMouseDown);
    this.window.removeEventListener("mouseup", this.handleMouseUp);
    this.document.removeEventListener("visibilitychange", this.handleVisibility);
    this.document.removeEventListener("pointerlockchange", this.handlePointerLockChange);
    this.mapper.reset();
  }

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (event.target instanceof Element) {
      if (event.target.closest("input, select, textarea, [contenteditable=true]")) return;
      if (event.code === "Space" && event.target.closest("button, a, summary")) return;
    }
    if (gameplayCode(event.code) === "Escape") {
      if (!event.repeat && (this.managesPause?.() ?? true)) this.togglePause();
      return;
    }
    if (browserShortcut(event)) {
      if (event.metaKey) this.mapper.clearHeld();
      return;
    }
    if (this.pausedValue) return;
    if (event.code === "Space" || event.code.startsWith("Arrow")) {
      event.preventDefault();
    }
    this.mapper.keyDown(gameplayCode(event.code));
  };

  private readonly handleKeyUp = (event: KeyboardEvent): void => {
    this.mapper.keyUp(gameplayCode(event.code));
  };

  private readonly handleBlur = (): void => {
    this.dragging = false;
    this.mapper.clearHeld();
  };

  private readonly handleVisibility = (): void => {
    if (this.document.visibilityState === "hidden") {
      this.dragging = false;
      this.mapper.clearHeld();
    }
  };

  private readonly handleMouseMove = (event: MouseEvent): void => {
    if (this.pausedValue) return;
    const locked = this.isPointerLocked;
    if (!locked && !this.dragging) return;
    const sensitivity = this.mapper.mapping.sensitivity;
    this.mapper.addLook(event.movementX * sensitivity, event.movementY * sensitivity);
  };

  private readonly handleMouseDown = (event: MouseEvent): void => {
    if (event.button !== 0 || this.pausedValue) return;
    // Presses on HUD panels belong to the panel, not to the camera.
    if (event.target instanceof Node && !this.element.contains(event.target)) return;
    this.dragging = true;
    if (this.pointerLockEnabled && !this.isPointerLocked) this.requestPointerLock();
  };

  private readonly handleMouseUp = (): void => {
    this.dragging = false;
  };

  private readonly handlePointerLockChange = (): void => {
    this.dragging = false;
    this.mapper.clearLook();
  };

  private togglePause(): void {
    this.setPaused(!this.pausedValue);
    this.onPauseToggle?.(this.pausedValue);
  }
}
