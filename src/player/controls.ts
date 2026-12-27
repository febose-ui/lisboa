/** Canonical action codes stay stable in gameplay and the save format. A null
 * controller assignment is available for actions beyond the standard 16 buttons. */
export const ACTIONS = {
  KeyW: ["Forward / accelerate", "Avançar / acelerar", 7],
  KeyS: ["Back / reverse", "Recuar / marcha atrás", 6],
  KeyA: ["Left", "Esquerda", null],
  KeyD: ["Right", "Direita", null],
  Space: ["Jump / brake", "Saltar / travar", 0],
  ShiftLeft: ["Sprint / handbrake", "Correr / travão de mão", 5],
  KeyE: ["Enter / exit vehicle", "Entrar / sair do veículo", 2],
  KeyF: ["Interact / board", "Interagir / embarcar", 1],
  KeyM: ["City map", "Mapa da cidade", 3],
  KeyP: ["Phone", "Telefone", null],
  KeyT: ["Travel", "Viajar", null],
  KeyJ: ["Job board", "Quadro de anúncios", null],
  Tab: ["Switch character (hold for the wheel)", "Trocar de personagem (manter para a roda)", null],
  KeyC: ["Take photo", "Tirar fotografia", null],
  KeyO: ["Photo mode", "Modo fotografia", null],
  F2: ["Clean view", "Vista sem interface", null],
  KeyH: ["Horn", "Buzina", 10],
  KeyG: ["Practice ball / tram controls", "Bola de treino / comandos do elétrico", null],
  KeyL: ["Headlights", "Faróis", null],
  KeyR: ["Reload weapon / next station", "Recarregar a arma / próxima estação", null],
  KeyU: ["Fire weapon", "Disparar", null],
  KeyY: ["Aim weapon", "Apontar", null],
  KeyV: ["City / street view", "Vista da cidade / de rua", 8],
  KeyB: ["Reset car", "Endireitar o carro", null],
  KeyX: ["Cover / look back", "Abrigo / olhar atrás", 11],
  KeyQ: [
    "Punch / put weapon away / transit camera",
    "Soco / guardar a arma / câmara do transporte",
    4,
  ],
  KeyZ: ["Swap camera shoulder", "Trocar o ombro da câmara", null],
  Digit1: ["Pistol / first indoor action", "Pistola / primeira ação no interior", null],
  Digit2: ["Carbine / second indoor action", "Carabina / segunda ação no interior", null],
  Escape: ["Pause / resume", "Pausa / retomar", 9],
  Equal: ["Zoom in", "Aproximar", null],
  Minus: ["Zoom out", "Afastar", null],
  Digit0: ["Reset map", "Repor mapa", null],
  ArrowUp: ["Forward · alt.", "Avançar · alt.", 12],
  ArrowDown: ["Back · alt.", "Recuar · alt.", 13],
  ArrowLeft: ["Left · alt.", "Esquerda · alt.", 14],
  ArrowRight: ["Right · alt.", "Direita · alt.", 15],
  ShiftRight: ["Sprint · alt.", "Correr · alt.", null],
  NumpadAdd: ["Zoom in · alt.", "Aproximar · alt.", null],
  NumpadSubtract: ["Zoom out · alt.", "Afastar · alt.", null],
} as const satisfies Record<string, readonly [string, string, number | null]>;

export type Control = keyof typeof ACTIONS;
export const CONTROLS = Object.keys(ACTIONS) as Control[];
export const PAD_LABELS = [
  "A",
  "B",
  "X",
  "Y",
  "LB",
  "RB",
  "LT",
  "RT",
  "View",
  "Start",
  "LS",
  "RS",
  "↑",
  "↓",
  "←",
  "→",
] as const;
export type Bindings = {
  keyboard: Record<Control, string>;
  gamepad: Record<Control, number | null>;
};
export const DEFAULT_BINDINGS: Bindings = {
  keyboard: Object.fromEntries(CONTROLS.map((key) => [key, key])) as Bindings["keyboard"],
  gamepad: Object.fromEntries(CONTROLS.map((key) => [key, ACTIONS[key][2]])) as Bindings["gamepad"],
};

export function allowedKey(code: string) {
  return /^(F2|Key[A-Z]|Digit\d|Arrow(Up|Down|Left|Right)|Shift(Left|Right)|Control(Left|Right)|Numpad(\d|Add|Subtract|Multiply|Divide|Decimal|Enter)|Bracket(Left|Right)|Space|Enter|Escape|Backquote|Backslash|IntlBackslash|Minus|Equal|Semicolon|Quote|Comma|Period|Slash|Insert|Delete|Home|End|PageUp|PageDown|Backspace|CapsLock)$/.test(
    code,
  );
}

/** Free keys offered to a new action whose default is already taken. */
const SPARE_KEYS = ["KeyK", "KeyN", "KeyU", "KeyY", "KeyI", "Digit3", "Digit4", "Digit5"];

/**
 * A table saved before an action existed lacks it. Give the new action its
 * default key or button when that is still free (otherwise none), so adding a
 * control never throws away the player's remapping.
 */
function withNewActions(value?: Partial<Bindings>): Partial<Bindings> | undefined {
  if (!value) return value;
  const fill = <T extends string | number | null>(
    table: Record<string, T> | undefined,
    defaults: Record<Control, T>,
    spare: () => readonly T[],
  ) => {
    if (!table) return table;
    const missing = CONTROLS.filter((key) => !Object.hasOwn(table, key));
    if (missing.length === 0 || missing.length === CONTROLS.length) return table;
    const used = new Set<unknown>(Object.values(table));
    const next: Record<string, T> = { ...table };
    for (const key of missing) {
      const choice = [defaults[key], ...spare()].find(
        (input) => input === null || !used.has(input),
      );
      if (choice === undefined) continue;
      next[key] = choice;
      if (choice !== null) used.add(choice);
    }
    return next as Record<Control, T>;
  };
  return {
    keyboard: fill(value.keyboard, DEFAULT_BINDINGS.keyboard, () => SPARE_KEYS),
    gamepad: fill(value.gamepad, DEFAULT_BINDINGS.gamepad, () => [null]),
  } as Partial<Bindings>;
}

/** Restore only complete, unambiguous tables. A damaged device record should
 * never leave a player without a way to move or pause. */
export function readBindings(value?: Partial<Bindings>): Bindings {
  value = withNewActions(value);
  const keys = CONTROLS.map((key) => value?.keyboard?.[key]);
  const buttons = CONTROLS.map((key) => value?.gamepad?.[key]).filter((n) => n !== null);
  return {
    keyboard:
      value?.keyboard &&
      // Tab can only arrive by swapping with its own action, never by pressing it.
      keys.every((k) => typeof k === "string" && (k === "Tab" || allowedKey(k))) &&
      new Set(keys).size === keys.length
        ? value.keyboard
        : DEFAULT_BINDINGS.keyboard,
    gamepad:
      value?.gamepad &&
      buttons.every((b) => typeof b === "number" && Number.isInteger(b) && b >= 0 && b <= 31) &&
      new Set(buttons).size === buttons.length
        ? value.gamepad
        : DEFAULT_BINDINGS.gamepad,
  };
}

export function assignBinding(
  bindings: Bindings,
  key: Control,
  input: string | number | null,
): Bindings {
  if (typeof input === "string") {
    if (!allowedKey(input)) return bindings;
    const keyboard = { ...bindings.keyboard };
    const other = CONTROLS.find((k) => keyboard[k] === input);
    if (other) keyboard[other] = keyboard[key];
    keyboard[key] = input;
    return { ...bindings, keyboard };
  }
  if (input !== null && (!Number.isInteger(input) || input < 0 || input > 31)) return bindings;
  const gamepad = { ...bindings.gamepad };
  const other = input === null ? undefined : CONTROLS.find((k) => gamepad[k] === input);
  if (other) gamepad[other] = gamepad[key];
  gamepad[key] = input;
  return { ...bindings, gamepad };
}

let active = DEFAULT_BINDINGS;
const physical = new Map<string, Control>();
export function useBindings(bindings: Bindings) {
  active = bindings;
  physical.clear();
  for (const key of CONTROLS) physical.set(bindings.keyboard[key], key);
}
useBindings(DEFAULT_BINDINGS);

export function boundKey(action: Control) {
  return active.keyboard[action];
}

export function gameplayCode(physicalCode: string) {
  return physical.get(physicalCode) ?? (Object.hasOwn(ACTIONS, physicalCode) ? "" : physicalCode);
}

/** Cmd+S is not a move, and macOS never reports the release of a key pressed
 * with Cmd. Ctrl is a shortcut too, unless the player bound an action to it. */
export function browserShortcut({
  metaKey,
  ctrlKey,
}: Pick<KeyboardEvent, "metaKey" | "ctrlKey">): boolean {
  return metaKey || (ctrlKey && !physical.has("ControlLeft") && !physical.has("ControlRight"));
}

export function keyName(key: Control, pt = false, bindings = active) {
  const code = bindings.keyboard[key];
  if (code === "Space") return pt ? "Espaço" : "Space";
  if (code === "Escape") return "Esc";
  if (code === "ShiftLeft") return "Shift";
  if (code === "ShiftRight") return pt ? "Shift dir." : "Right Shift";
  return code
    .replace(/^(Key|Digit)/, "")
    .replace(/^ArrowUp$/, "↑")
    .replace(/^ArrowDown$/, "↓")
    .replace(/^ArrowLeft$/, "←")
    .replace(/^ArrowRight$/, "→");
}
export function padName(key: Control, bindings = active) {
  const n = bindings.gamepad[key];
  return n === null ? "—" : (PAD_LABELS[n] ?? "#" + (n + 1));
}

const weaponButtons = {
  Digit1: "ArrowLeft",
  Digit2: "ArrowRight",
  KeyU: "KeyW",
  KeyY: "KeyS",
  KeyR: "KeyE",
} as const;
type WeaponControl = keyof typeof weaponButtons;
type WeaponContext = "on-foot" | "armed";
const contextualButtons = new Map<Control, WeaponControl>(
  (Object.keys(weaponButtons) as WeaponControl[]).map((key) => [weaponButtons[key], key]),
);

export function weaponPadName(key: Control, bindings = active) {
  const alternate = Object.hasOwn(weaponButtons, key)
    ? weaponButtons[key as WeaponControl]
    : undefined;
  return padName(alternate && bindings.gamepad[key] === null ? alternate : key, bindings);
}

function padAction(key: Control, bindings: Bindings, context?: WeaponContext): Control {
  if (!context) return key;
  const action = contextualButtons.get(key);
  if (!action || bindings.gamepad[action] !== null) return key;
  return context === "armed" || action === "Digit1" || action === "Digit2" ? action : key;
}

/** Hints are authored with canonical shortcuts. Restrict substitution to the
 * leading tokens of each instruction so proper names and PT articles survive. */
export function controlHints(text: string, pt: boolean) {
  if (active.keyboard === DEFAULT_BINDINGS.keyboard) return text;
  return text.replace(
    /(^| · )(WASD|[B-Z]|[12]|Tab|Shift|Space|Espaço|Esc)(?= |$)/g,
    (_, prefix: string, label: string) => {
      if (label === "WASD")
        return (
          prefix +
          (["KeyW", "KeyA", "KeyS", "KeyD"] as const).map((key) => keyName(key, pt)).join(" ")
        );
      const key = (
        label === "Shift"
          ? "ShiftLeft"
          : label === "Space" || label === "Espaço"
            ? "Space"
            : label === "Esc"
              ? "Escape"
              : label === "Tab"
                ? "Tab"
                : (label === "1" || label === "2" ? "Digit" : "Key") + label
      ) as Control;
      return prefix + (Object.hasOwn(ACTIONS, key) ? keyName(key, pt) : label);
    },
  );
}

/** Digital controls share the keyboard command path, including the phone,
 * interiors, board and vehicle toggles. Keep axes analog in PlayerInputSource.
 * Never repeat a held menu button on the first frame back in gameplay. */
export class PadCommands {
  private held = new Set<number>();
  private down = new Map<number, string>();
  read(
    buttons: readonly { pressed: boolean }[],
    enabled: boolean,
    bindings: Bindings,
    context?: WeaponContext,
  ) {
    const next = new Set<number>();
    buttons.forEach((button, id) => {
      if (button.pressed) next.add(id);
    });
    const edges: { type: "keydown" | "keyup"; code: string }[] = [];
    for (const [id, code] of this.down) {
      const key = CONTROLS.find((k) => bindings.gamepad[k] === id);
      if (
        enabled &&
        next.has(id) &&
        key &&
        bindings.keyboard[padAction(key, bindings, context)] === code
      )
        continue;
      this.down.delete(id);
      edges.push({ type: "keyup", code });
    }
    if (enabled)
      for (const key of CONTROLS) {
        const id = bindings.gamepad[key];
        if (id === null || !next.has(id) || this.held.has(id)) continue;
        const code = bindings.keyboard[padAction(key, bindings, context)];
        this.down.set(id, code);
        edges.push({ type: "keydown", code });
      }
    this.held = next;
    return edges;
  }
}
