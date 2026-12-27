import type { WeaponSpec, WeaponState } from "../../weapons/state";
import { padName, weaponPadName } from "../../player/controls";
import "./weapon-hud.css";

export type WeaponCommand = "draw" | "aim" | "fire" | "reload" | "switch";
type Translate = (en: string, pt: string) => string;

const COMMANDS: readonly WeaponCommand[] = ["draw", "aim", "fire", "reload", "switch"];

interface HudOptions {
  readonly tr: Translate;
  /** Key names for the hint line, read when the hint shows so remaps follow. */
  readonly keys: () => { readonly reload: string; readonly stow: string };
  /** A touch button went down or up. */
  readonly onCommand: (command: WeaponCommand, pressed: boolean) => void;
}

/** Ammunition card, reticle and touch buttons for the player's weapon. */
export function createWeaponHud(game: HTMLElement, { tr, keys, onCommand }: HudOptions) {
  const card = document.createElement("section");
  card.id = "weapon-hud";
  card.hidden = true;
  card.innerHTML = `<span class="weapon-name"></span><output class="weapon-ammo"></output>
    <span class="weapon-state" role="status"></span><i class="weapon-reload"><b></b></i>
    <p class="weapon-hint"></p>`;
  const reticle = document.createElement("div");
  reticle.id = "weapon-reticle";
  reticle.setAttribute("aria-hidden", "true");
  reticle.hidden = true;
  const dock = document.createElement("div");
  dock.id = "weapon-dock";
  dock.setAttribute("role", "group");
  dock.hidden = true;
  const buttons = new Map(
    COMMANDS.map((command) => {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.weaponAction = command;
      button.addEventListener("pointerdown", (event) => {
        event.preventDefault();
        onCommand(command, true);
      });
      for (const type of ["pointerup", "pointercancel", "pointerleave"] as const)
        button.addEventListener(type, () => onCommand(command, false));
      // Keyboard and screen-reader activation arrives as a click with no pointer.
      button.addEventListener("click", (event) => {
        if (event.detail !== 0) return;
        onCommand(command, true);
        onCommand(command, false);
      });
      dock.append(button);
      return [command, button] as const;
    }),
  );
  game.append(card, reticle, dock);
  const part = (name: string) => card.querySelector<HTMLElement>(`.weapon-${name}`)!;
  const [name, ammo, status, reload, hint] = [
    part("name"),
    part("ammo"),
    part("state"),
    part("reload"),
    part("hint"),
  ];
  const bar = reload.querySelector<HTMLElement>("b")!;
  const coarse = window.matchMedia("(hover: none) and (pointer: coarse)");
  let drawn = "";
  return {
    /** `active` is false whenever the player could not use a weapon at all. */
    render(state: WeaponState, spec: WeaponSpec, active: boolean, hintVisible: boolean) {
      const pad = game.dataset.gamepad === "true";
      const touch = !pad && (coarse.matches || document.body.classList.contains("touch"));
      const rounds = state.ammo[state.active];
      const mode = state.reloading ? "reloading" : state.drawn ? "ready" : "stowed";
      const key = [
        active,
        pad,
        touch,
        mode,
        state.active,
        rounds,
        state.aiming,
        state.reloadProgress.toFixed(2),
        hintVisible,
        document.documentElement.lang,
      ].join();
      if (key === drawn) return;
      drawn = key;
      const { dataset } = game;
      dataset.weaponControls = String(active);
      dataset.weapon = state.active;
      dataset.ammo = String(rounds);
      dataset.weaponState = mode;
      dataset.aiming = String(state.aiming);
      card.hidden = reticle.hidden = !(active && state.drawn);
      dock.hidden = !(active && touch);
      reticle.dataset.aim = String(state.aiming);
      reticle.dataset.busy = String(state.reloading);
      if (!card.hidden) {
        name.textContent = spec.name;
        ammo.textContent = `${rounds} / ∞`;
        card.setAttribute(
          "aria-label",
          tr(`${spec.name}, ${rounds} rounds`, `${spec.name}, ${rounds} munições`),
        );
        const label = state.reloading
          ? tr("Reloading", "A recarregar")
          : rounds === 0
            ? tr("Empty", "Vazia")
            : "";
        if (status.textContent !== label) status.textContent = label;
        reload.hidden = !state.reloading;
        bar.style.transform = `scaleX(${state.reloadProgress})`;
        hint.hidden = touch || !hintVisible;
        if (!hint.hidden) {
          const { reload: r, stow } = keys();
          hint.textContent = pad
            ? tr(
                `${weaponPadName("KeyU")} fire · ${weaponPadName("KeyY")} aim\n${weaponPadName("KeyR")} reload · ${padName("KeyQ")} put away`,
                `${weaponPadName("KeyU")} disparar · ${weaponPadName("KeyY")} apontar\n${weaponPadName("KeyR")} recarregar · ${padName("KeyQ")} guardar`,
              )
            : tr(
                `Left click fire · Right click aim\n${r} reload · ${stow} put away`,
                `Clique esquerdo disparar · Clique direito apontar\n${r} recarregar · ${stow} guardar`,
              );
        }
      }
      if (!dock.hidden) {
        dock.setAttribute("aria-label", tr("Weapon", "Arma"));
        const labels: Record<WeaponCommand, string> = {
          draw: state.drawn ? tr("Put away", "Guardar") : tr("Draw", "Sacar"),
          aim: tr("Aim", "Apontar"),
          fire: tr("Fire", "Disparar"),
          reload: tr("Reload", "Recarregar"),
          switch: tr("Other weapon", "Outra arma"),
        };
        for (const [command, button] of buttons) {
          button.textContent = labels[command];
          button.hidden = command !== "draw" && !state.drawn;
        }
        buttons.get("aim")!.setAttribute("aria-pressed", String(state.aiming));
      }
    },
    dispose() {
      card.remove();
      reticle.remove();
      dock.remove();
    },
  };
}
