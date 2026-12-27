import { gameplayCode, keyName } from "../../player/controls";
import {
  CHARACTERS,
  CHARACTER_IDS,
  characterById,
  nextCharacterId,
  type CharacterId,
} from "../../player/roster";
import { keyboardFocus } from "../dialog-focus";
import "./character-wheel.css";

/** Holding the key this long opens the wheel; letting go sooner cycles. */
export const HOLD_MS = 200;
const CHIP_MS = 4500;

interface WheelOptions {
  readonly tr: (en: string, pt: string) => string;
  readonly active: () => CharacterId;
  /** True while a menu, map or phone owns the keyboard. */
  readonly covered: () => boolean;
  /** Says why switching is off and returns false, or returns true. */
  readonly allowed: () => boolean;
  readonly choose: (id: CharacterId) => void;
  readonly onOpen: (open: boolean) => void;
}

/** The switch wheel, the name shown after a switch and the touch button. */
export function createCharacterWheel(game: HTMLElement, options: WheelOptions) {
  const { tr } = options;
  const locale = () => tr("en", "pt-PT") as "en" | "pt-PT";

  const chip = document.createElement("div");
  chip.id = "character-hud";
  chip.setAttribute("role", "status");
  chip.innerHTML = "<i></i><strong></strong><span></span>";
  chip.hidden = true;
  (game.querySelector(".hud") ?? game).append(chip);

  const wheel = document.createElement("div");
  wheel.id = "character-wheel";
  wheel.hidden = true;
  wheel.innerHTML = `<section role="dialog" aria-modal="true" aria-labelledby="character-wheel-title" tabindex="-1">
    <h2 id="character-wheel-title"></h2><div class="character-slots"></div><p></p></section>`;
  const panel = wheel.querySelector("section")!;
  const slots = new Map(
    CHARACTERS.map(({ id, name, accent }) => {
      const slot = document.createElement("button");
      slot.type = "button";
      slot.dataset.character = id;
      slot.style.setProperty("--accent", accent);
      slot.innerHTML = "<strong></strong><b></b><span></span><small></small>";
      slot.querySelector("strong")!.textContent = name;
      // Only a real movement counts: the wheel may open under a resting pointer.
      slot.addEventListener("pointermove", (event) => {
        if (id !== selected && (event.movementX || event.movementY))
          slot.focus({ preventScroll: true });
      });
      slot.addEventListener("focus", () => select(id));
      slot.addEventListener("click", () => {
        close();
        options.choose(id);
      });
      panel.querySelector(".character-slots")!.append(slot);
      return [id, slot] as const;
    }),
  );
  const touch = document.createElement("button");
  touch.id = "character-switch";
  touch.type = "button";
  touch.addEventListener("click", () => (isOpen ? close() : open()));
  game.append(wheel, touch);

  let isOpen = false;
  let selected: CharacterId = "rui";
  let heldSince = 0;
  let holdTimer: number | undefined;
  let chipTimer: number | undefined;
  let priorFocus: HTMLElement | null = null;

  function select(id: CharacterId) {
    selected = id;
    for (const [other, slot] of slots) slot.dataset.selected = String(other === id);
  }
  function localize() {
    const lang = locale();
    panel.querySelector("h2")!.textContent = tr("Who are you?", "Quem é?");
    panel.querySelector("p")!.textContent = tr(
      `← → choose · 1–3 go · let go of ${keyName("Tab")} to switch`,
      `← → escolher · 1–3 ir · largue ${keyName("Tab", true)} para trocar`,
    );
    for (const character of CHARACTERS) {
      const slot = slots.get(character.id)!;
      const current = character.id === options.active();
      slot.setAttribute("aria-pressed", String(current));
      slot.querySelector("b")!.textContent = character.role[lang];
      slot.querySelector("span")!.textContent = character.bio[lang];
      slot.querySelector("small")!.textContent = current ? tr("Playing", "A jogar") : "";
    }
    touch.textContent = tr("Switch", "Trocar");
    touch.setAttribute("aria-label", tr("Switch character", "Trocar de personagem"));
  }
  /** Shows who is being played for a few seconds. */
  function announce() {
    const { name, role, accent } = characterById(options.active())!;
    chip.style.setProperty("--accent", accent);
    chip.querySelector("strong")!.textContent = name;
    chip.querySelector("span")!.textContent = role[locale()];
    chip.hidden = false;
    window.clearTimeout(chipTimer);
    chipTimer = window.setTimeout(() => (chip.hidden = true), CHIP_MS);
    localize();
  }

  function open() {
    if (isOpen || game.dataset.state !== "ready" || options.covered() || !options.allowed())
      return false;
    isOpen = true;
    priorFocus = keyboardFocus();
    localize();
    wheel.hidden = false;
    game.dataset.wheel = "open";
    options.onOpen(true);
    select(options.active());
    slots.get(selected)!.focus({ preventScroll: true });
    return true;
  }
  function close() {
    if (!isOpen) return;
    heldSince = 0;
    window.clearTimeout(holdTimer);
    isOpen = false;
    wheel.hidden = true;
    game.dataset.wheel = "closed";
    options.onOpen(false);
    if (priorFocus?.isConnected) priorFocus.focus({ preventScroll: true });
    priorFocus = null;
  }
  function step(by: 1 | -1) {
    select(nextCharacterId(selected, by));
    slots.get(selected)!.focus({ preventScroll: true });
  }

  // Registered before the menus' own listener, so Escape closes the wheel only.
  function onKeyDown(event: KeyboardEvent) {
    const code = gameplayCode(event.code);
    if (isOpen) {
      // The wheel is modal: nothing below it hears a key.
      event.stopImmediatePropagation();
      if (event.code === "Enter" || event.code === "Space") return;
      event.preventDefault();
      if (event.repeat && (code === "Tab" || event.code === "Tab")) return;
      if (event.code === "Escape" || code === "Escape") close();
      else if (event.code === "Tab") step(event.shiftKey ? -1 : 1);
      else if (code === "KeyA" || code === "ArrowLeft") step(-1);
      else if (code === "KeyD" || code === "ArrowRight") step(1);
      else if (/^Digit[123]$/.test(event.code)) {
        close();
        options.choose(CHARACTER_IDS[Number(event.code.slice(-1)) - 1]!);
      }
      return;
    }
    if (code !== "Tab" || event.altKey || event.metaKey || event.ctrlKey) return;
    if (game.dataset.state !== "ready" || game.dataset.photoMode === "true" || options.covered())
      return;
    // A HUD button reached with the keyboard keeps Tab for moving along the buttons.
    if (
      event.target instanceof Element &&
      event.target.closest("input, select, textarea, summary, button:focus-visible")
    )
      return;
    event.preventDefault();
    if (event.repeat || heldSince) return;
    heldSince = performance.now();
    holdTimer = window.setTimeout(open, HOLD_MS);
  }
  function onKeyUp(event: KeyboardEvent) {
    if (gameplayCode(event.code) !== "Tab" || !heldSince) return;
    event.preventDefault();
    heldSince = 0;
    window.clearTimeout(holdTimer);
    if (isOpen) {
      close();
      if (selected !== options.active()) options.choose(selected);
    } else if (!options.covered() && options.allowed())
      options.choose(nextCharacterId(options.active(), event.shiftKey ? -1 : 1));
  }
  function letGo() {
    heldSince = 0;
    window.clearTimeout(holdTimer);
    close();
  }
  const onHidden = () => document.hidden && letGo();
  window.addEventListener("keydown", onKeyDown, true);
  window.addEventListener("keyup", onKeyUp, true);
  window.addEventListener("blur", letGo);
  document.addEventListener("visibilitychange", onHidden);
  wheel.addEventListener("pointerdown", (event) => {
    if (event.target === wheel) close();
  });
  // Settings change the language and the key names while the wheel is closed.
  const language = new MutationObserver(localize);
  language.observe(document.documentElement, { attributeFilter: ["lang"] });
  game.dataset.wheel = "closed";
  localize();
  return {
    open,
    close,
    announce,
    get isOpen() {
      return isOpen;
    },
  };
}
