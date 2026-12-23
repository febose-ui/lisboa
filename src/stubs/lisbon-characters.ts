import { Group, type Scene } from "three";
import type {
  EventBus,
  PlayerController,
  PlayerInput,
  PlayerState,
  TerrainSampler,
  Vec3,
} from "../contracts";
import {
  LocomotionAnimator,
  applyPlayerPose,
  createCharacterRig,
  type CharacterPhysics,
  type PlayerControllerHandle,
  type PlayerRig,
  type PlayerRigParts,
} from "../player";
import {
  CHARACTERS,
  CHARACTER_IDS,
  characterById,
  nextCharacterId,
  type CharacterId,
} from "../player/roster";
import {
  createCharacterRoster,
  type CharacterRoster,
  type CharacterState,
  type SwitchResult,
} from "../gameplay/characters";
import type { CharactersSave } from "../gameplay/save";
import { currentLocale, t } from "../ui/i18n";
import { subscribePreferences } from "../ui/preferences";
import { createPlayer } from "./actors";

export interface CharacterSystemOptions {
  readonly scene: Scene;
  readonly game: HTMLElement;
  readonly controls: HTMLElement;
  readonly events: EventBus;
  readonly terrain: TerrainSampler;
  readonly physics?: CharacterPhysics;
  readonly walkers?: typeof import("../player");
  readonly spawn: Vec3;
  readonly heading: number;
  readonly castShadow: boolean;
  readonly place?: (
    x: number,
    z: number,
    heading: number,
  ) => { readonly position: Vec3; readonly heading: number };
  readonly movementYaw: () => number;
  readonly getWantedLevel: () => number;
  readonly isBusy: () => boolean;
  readonly isUiOpen: () => boolean;
  readonly activePose: () => {
    readonly position: Vec3;
    readonly heading: number;
    readonly driving: boolean;
    readonly vehicleId: string | null;
  };
  readonly leaveVehicle: (characterId: string) => {
    readonly inVehicle: boolean;
    readonly position: Vec3;
    readonly heading: number;
  };
  readonly takeVehicle: (characterId: string, vehicleId: string | null) => boolean;
  readonly parkVehicle: (characterId: string, vehicleId: string) => boolean;
  /** Moves the player's current car to a restored pose (the saved vehicle position). */
  readonly resetVehicle?: (position: Vec3, heading: number) => void;
  readonly releaseActiveVehicle: () => void;
  readonly onSwitched: (info: {
    readonly from: CharacterId;
    readonly to: CharacterId;
    readonly driving: boolean;
    readonly position: Vec3;
    readonly heading: number;
  }) => void;
  readonly setPaused: (paused: boolean) => void;
  readonly isPaused: () => boolean;
  readonly flash: (text: string) => void;
}

export interface CharacterSystem {
  readonly player: PlayerController;
  readonly walker: PlayerControllerHandle | undefined;
  readonly rig: PlayerRig | undefined;
  readonly activeId: CharacterId;
  readonly states: readonly CharacterState[];
  readonly wheelOpen: boolean;
  update(
    deltaSeconds: number,
    options: { readonly walking: boolean; readonly activeAnimatedExternally: boolean },
  ): void;
  switchTo(id: CharacterId): boolean;
  cycle(direction?: 1 | -1): boolean;
  openWheel(): boolean;
  closeWheel(apply?: boolean): void;
  /** Routes weapon attachment to the stable anchor while the weapon system is built. */
  setWeaponAttach(active: boolean): void;
  save(): CharactersSave;
  load(value: unknown): {
    readonly ok: boolean;
    readonly errors: readonly string[];
    readonly warnings: readonly string[];
  };
  dispose(): void;
}

const IDLE_SNAPSHOT = {
  speed: 0,
  sprinting: false,
  grounded: true,
  verticalSpeed: 0,
  sliding: false,
  climbing: false,
  landed: false,
} as const;

const STYLES = `
#character-hud {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-left: 4px;
  padding-left: 14px;
  border-left: 1px solid var(--line);
  font-size: 11px;
  color: #e5e5dc;
}
#character-hud .character-dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  box-shadow: 0 0 0 2px #ffffff22;
  flex: none;
}
#character-hud .character-name {
  font-weight: 700;
  color: var(--paper);
  font-size: 12px;
}
#character-hud .character-role {
  color: #c9d3d8;
}
#character-hud kbd {
  font: 600 10px ui-monospace, monospace;
  padding: 2px 5px;
  border: 1px solid var(--line);
  border-radius: 5px;
  background: #ffffff0d;
  color: var(--gold);
}
#character-wheel {
  position: fixed;
  inset: 0;
  z-index: 70;
  display: grid;
  place-items: center;
  padding: 20px;
  background: radial-gradient(circle at center, #0b1a22cc, #050c0be6);
  backdrop-filter: blur(4px);
}
#character-wheel[hidden] {
  display: none;
}
.character-wheel-panel {
  width: min(760px, 94vw);
  padding: 22px;
  border: 1px solid var(--line);
  border-radius: 20px;
  background: #102633fa;
  color: var(--paper);
  box-shadow: 0 30px 90px #00000080;
  text-align: center;
}
.character-wheel-panel h2 {
  margin: 0 0 4px;
  font: 500 clamp(22px, 3vw, 30px) / 1.1 Georgia, serif;
}
.character-wheel-hint {
  margin: 0 0 16px;
  font-size: 12px;
  color: #c9d3d8;
}
.character-slots {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
}
.character-slot {
  appearance: none;
  display: flex;
  flex-direction: column;
  gap: 6px;
  align-items: flex-start;
  text-align: left;
  padding: 14px;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: #ffffff0a;
  color: inherit;
  cursor: pointer;
  font: inherit;
  transition: transform 0.12s ease, border-color 0.12s ease, background 0.12s ease;
}
.character-slot:hover,
.character-slot.selected {
  border-color: var(--gold);
  background: #ffbf7c1a;
  transform: translateY(-2px);
}
.character-slot.active {
  box-shadow: inset 0 0 0 1px #ffbf7c66;
}
.character-slot .character-dot {
  width: 14px;
  height: 14px;
  border-radius: 50%;
}
.character-slot .character-name {
  font: 600 18px/1.1 Georgia, serif;
}
.character-slot .character-role {
  font-size: 11px;
  color: var(--gold);
}
.character-slot .character-bio {
  font-size: 11px;
  line-height: 1.35;
  color: #d7dee1;
}
.character-slot .character-badge {
  margin-top: auto;
  font-size: 10px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: #9fb0b7;
}
.character-slot.active .character-badge {
  color: var(--gold);
}
#character-fade {
  position: fixed;
  inset: 0;
  z-index: 65;
  pointer-events: none;
  background: #050c0b;
  opacity: 0;
}
#character-fade.flash {
  animation: character-fade 0.38s ease-out;
}
@keyframes character-fade {
  0% {
    opacity: 0;
  }
  35% {
    opacity: 0.72;
  }
  100% {
    opacity: 0;
  }
}
#character-switch {
  display: none;
  position: fixed;
  right: calc(14px + env(safe-area-inset-right));
  bottom: calc(300px + env(safe-area-inset-bottom));
  z-index: 4;
  align-items: center;
  gap: 6px;
  padding: 10px 14px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--ink);
  color: var(--paper);
  font: 600 12px system-ui, sans-serif;
  touch-action: manipulation;
}
body.touch #character-switch {
  display: flex;
}
body.touch #character-hud kbd {
  display: none;
}
@media (max-width: 720px) {
  .character-slots {
    grid-template-columns: 1fr;
  }
  #character-hud .character-role {
    display: none;
  }
}
`;

function initialSpawns(options: CharacterSystemOptions) {
  const { spawn, heading } = options;
  const rightX = Math.cos(heading);
  const rightZ = -Math.sin(heading);
  const forwardX = -Math.sin(heading);
  const forwardZ = -Math.cos(heading);
  const offsets: Record<CharacterId, { readonly right: number; readonly forward: number }> = {
    rui: { right: 0, forward: 0 },
    amelia: { right: 3.4, forward: 1.6 },
    ines: { right: -3.4, forward: 1.6 },
  };
  return CHARACTER_IDS.map((id) => {
    const offset = offsets[id];
    const x = spawn.x + rightX * offset.right + forwardX * offset.forward;
    const z = spawn.z + rightZ * offset.right + forwardZ * offset.forward;
    if (id === "rui" || !options.place) {
      return { id, position: { x, y: spawn.y, z }, heading };
    }
    const placed = options.place(x, z, heading);
    return { id, position: placed.position, heading: placed.heading };
  });
}

/**
 * Browser integration for the three playable characters: controllers, rigs,
 * the Tab wheel, the touch button, the HUD indicator and save/load. The pure
 * roster rules live in `src/gameplay/characters.ts`.
 */
export function createCharacterSystem(options: CharacterSystemOptions): CharacterSystem {
  const { scene, game } = options;
  const roster: CharacterRoster = createCharacterRoster(initialSpawns(options));

  const controllers = new Map<CharacterId, PlayerController>();
  const handles = new Map<CharacterId, PlayerControllerHandle>();
  for (const state of roster.states) {
    if (options.walkers) {
      const handle = options.walkers.createPlayerController({
        position: state.position,
        heading: state.heading,
        terrain: options.terrain,
        physics: options.physics,
        movementYaw: options.movementYaw,
        events: options.events,
      });
      handles.set(state.id, handle);
      controllers.set(state.id, handle);
    } else {
      controllers.set(state.id, createPlayer(options.events, state.position, state.heading));
    }
  }

  const rigContainer = new Group();
  rigContainer.name = "lisboa-player";
  scene.add(rigContainer);
  const rigs = new Map<CharacterId, PlayerRig>();
  const animators = new Map<CharacterId, LocomotionAnimator>();
  for (const id of CHARACTER_IDS) {
    const rig = createCharacterRig(id);
    rig.group.traverse((part) => {
      part.castShadow = options.castShadow;
    });
    rigs.set(id, rig);
    animators.set(id, new LocomotionAnimator());
    if (id === roster.activeId) rigContainer.add(rig.group);
    else {
      const state = roster.get(id)!;
      rig.group.position.set(state.position.x, state.position.y, state.position.z);
      rig.group.rotation.y = state.heading;
      scene.add(rig.group);
    }
  }

  const weaponAnchor = new Group();
  weaponAnchor.name = "weapon-anchor";
  function attachWeaponAnchor(rig: PlayerRig) {
    weaponAnchor.rotation.set(0, 0, 0);
    (rig.parts.rightForearm ?? rig.parts.rightArm).add(weaponAnchor);
  }
  attachWeaponAnchor(rigs.get(roster.activeId)!);

  const activeRig = () => rigs.get(roster.activeId)!;
  let weaponAttach = false;
  const partsFacade: PlayerRigParts = {
    get hips() {
      return activeRig().parts.hips;
    },
    get torso() {
      return activeRig().parts.torso;
    },
    get head() {
      return activeRig().parts.head;
    },
    get leftArm() {
      return activeRig().parts.leftArm;
    },
    get rightArm() {
      return activeRig().parts.rightArm;
    },
    get leftLeg() {
      return activeRig().parts.leftLeg;
    },
    get rightLeg() {
      return activeRig().parts.rightLeg;
    },
    get leftFoot() {
      return activeRig().parts.leftFoot;
    },
    get rightFoot() {
      return activeRig().parts.rightFoot;
    },
    get leftForearm() {
      return activeRig().parts.leftForearm;
    },
    get rightForearm() {
      return weaponAttach ? weaponAnchor : activeRig().parts.rightForearm;
    },
    get leftShin() {
      return activeRig().parts.leftShin;
    },
    get rightShin() {
      return activeRig().parts.rightShin;
    },
  };
  const rigFacade: PlayerRig = {
    group: rigContainer,
    get parts() {
      return partsFacade;
    },
    get height() {
      return activeRig().height;
    },
    dispose() {
      for (const rig of rigs.values()) rig.dispose();
    },
  };

  const playerFacade: PlayerController = {
    get state(): PlayerState {
      return controllers.get(roster.activeId)!.state;
    },
    setInputs(inputs: PlayerInput) {
      controllers.get(roster.activeId)!.setInputs(inputs);
    },
    teleport(position: Vec3, heading: number) {
      controllers.get(roster.activeId)!.teleport(position, heading);
    },
    step(deltaSeconds: number) {
      controllers.get(roster.activeId)!.step(deltaSeconds);
    },
  };

  const walkerFacade: PlayerControllerHandle | undefined = options.walkers
    ? {
        get state() {
          return handles.get(roster.activeId)!.state;
        },
        get motion() {
          return handles.get(roster.activeId)!.motion;
        },
        get config() {
          return handles.get(roster.activeId)!.config;
        },
        setInputs(inputs) {
          handles.get(roster.activeId)!.setInputs(inputs);
        },
        teleport(position, heading) {
          handles.get(roster.activeId)!.teleport(position, heading);
        },
        place(position, heading) {
          handles.get(roster.activeId)!.place(position, heading);
        },
        step(deltaSeconds) {
          handles.get(roster.activeId)!.step(deltaSeconds);
        },
        setMovementYaw(getYaw) {
          handles.get(roster.activeId)!.setMovementYaw(getYaw);
        },
        reset(position, heading) {
          handles.get(roster.activeId)!.reset(position, heading);
        },
      }
    : undefined;

  // Styles, HUD indicator, wheel, fade and touch button.
  const style = document.createElement("style");
  style.id = "character-styles";
  style.textContent = STYLES;
  document.head.append(style);

  const hud = document.createElement("div");
  hud.id = "character-hud";
  hud.setAttribute("role", "status");
  hud.setAttribute("aria-live", "polite");
  const hudDot = document.createElement("span");
  hudDot.className = "character-dot";
  const hudName = document.createElement("span");
  hudName.className = "character-name";
  const hudRole = document.createElement("span");
  hudRole.className = "character-role";
  const hudHint = document.createElement("kbd");
  hud.append(hudDot, hudName, hudRole, hudHint);
  (document.querySelector(".city-title") ?? document.querySelector(".hud") ?? game).append(hud);

  const fade = document.createElement("div");
  fade.id = "character-fade";
  game.append(fade);

  const wheel = document.createElement("div");
  wheel.id = "character-wheel";
  wheel.className = "lisboa-ui";
  wheel.hidden = true;
  const panel = document.createElement("div");
  panel.className = "character-wheel-panel";
  panel.hidden = true;
  panel.tabIndex = -1;
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-modal", "true");
  const wheelTitle = document.createElement("h2");
  const wheelHint = document.createElement("p");
  wheelHint.className = "character-wheel-hint";
  const slots = document.createElement("div");
  slots.className = "character-slots";
  const slotButtons = new Map<CharacterId, HTMLButtonElement>();
  for (const character of CHARACTERS) {
    const slot = document.createElement("button");
    slot.type = "button";
    slot.className = "character-slot";
    slot.dataset.character = character.id;
    const dot = document.createElement("span");
    dot.className = "character-dot";
    dot.style.background = character.accent;
    const name = document.createElement("span");
    name.className = "character-name";
    name.textContent = character.name;
    const role = document.createElement("span");
    role.className = "character-role";
    const bio = document.createElement("span");
    bio.className = "character-bio";
    const badge = document.createElement("span");
    badge.className = "character-badge";
    slot.append(dot, name, role, bio, badge);
    slot.addEventListener("pointerenter", () => {
      wheelIndex = CHARACTER_IDS.indexOf(character.id);
      renderWheel();
    });
    slot.addEventListener("focus", () => {
      wheelIndex = CHARACTER_IDS.indexOf(character.id);
      renderWheel();
    });
    slot.addEventListener("click", () => {
      closeWheel(false);
      switchTo(character.id);
    });
    slots.append(slot);
    slotButtons.set(character.id, slot);
  }
  panel.append(wheelTitle, wheelHint, slots);
  wheel.append(panel);
  game.append(wheel);
  wheel.addEventListener("pointerdown", (event) => {
    if (event.target === wheel) closeWheel(false);
  });

  const touchButton = document.createElement("button");
  touchButton.id = "character-switch";
  touchButton.type = "button";
  touchButton.addEventListener("click", (event) => {
    event.preventDefault();
    if (wheelOpen) closeWheel(false);
    else openWheel();
  });
  game.append(touchButton);

  let wheelOpen = false;
  let wheelIndex = 0;
  let pausedByWheel = false;
  let previousFocus: HTMLElement | null = null;
  let tabHeld = false;
  let tabDownAt = 0;
  let nextPublish = 0;

  function updateHud() {
    const character = characterById(roster.activeId) ?? CHARACTERS[0]!;
    const locale = currentLocale();
    hudDot.style.background = character.accent;
    hudName.textContent = character.name;
    hudRole.textContent = character.role[locale];
    hudHint.textContent = t("hudCharacterHint");
    hud.setAttribute(
      "aria-label",
      `${t("hudCharacter")}: ${character.name} — ${character.role[locale]}`,
    );
    touchButton.textContent = t("hudCharacterTouch");
    touchButton.setAttribute("aria-label", t("hudCharacterSwitch"));
    game.dataset.character = roster.activeId;
    game.dataset.characterCount = String(CHARACTER_IDS.length);
  }

  function renderWheel() {
    const locale = currentLocale();
    panel.setAttribute("aria-label", t("hudCharacterWheelLabel"));
    wheelTitle.textContent = t("hudCharacterWheel");
    wheelHint.textContent = t("hudCharacterWheelHint");
    for (const character of CHARACTERS) {
      const slot = slotButtons.get(character.id)!;
      const index = CHARACTER_IDS.indexOf(character.id);
      slot.classList.toggle("selected", index === wheelIndex);
      slot.classList.toggle("active", character.id === roster.activeId);
      slot.setAttribute("aria-pressed", String(character.id === roster.activeId));
      slot.querySelector<HTMLElement>(".character-role")!.textContent = character.role[locale];
      slot.querySelector<HTMLElement>(".character-bio")!.textContent = character.bio[locale];
      slot.querySelector<HTMLElement>(".character-badge")!.textContent =
        character.id === roster.activeId ? t("hudCharacterActive") : "";
    }
  }

  function publishState() {
    game.dataset.character = roster.activeId;
    game.dataset.characterStates = JSON.stringify({
      activeId: roster.activeId,
      characters: roster.states.map((state) => ({
        id: state.id,
        x: +state.position.x.toFixed(2),
        y: +state.position.y.toFixed(2),
        z: +state.position.z.toFixed(2),
        heading: +state.heading.toFixed(3),
        vehicleId: state.vehicleId,
        inVehicle: state.inVehicle,
      })),
    });
  }

  function syncActive() {
    const pose = options.activePose();
    roster.updateActive(pose.position, pose.heading, {
      id: pose.vehicleId,
      inVehicle: pose.driving,
    });
  }

  function triggerFade() {
    fade.classList.remove("flash");
    void fade.offsetWidth;
    fade.classList.add("flash");
  }

  function blockedMessage(result: SwitchResult): string | undefined {
    if (result.reason === "wanted") return t("hudCharacterBlockedWanted");
    if (result.reason === "busy") return t("hudCharacterBlockedBusy");
    return undefined;
  }

  function focusWheelSlot(index: number): void {
    const id = CHARACTER_IDS[index];
    const slot = id ? slotButtons.get(id) : undefined;
    (slot ?? panel).focus({ preventScroll: true });
  }

  function openWheel(): boolean {
    if (wheelOpen) return true;
    if (game.dataset.state !== "ready") return false;
    if (options.isPaused() || options.isUiOpen()) return false;
    const wanted = options.getWantedLevel();
    if (wanted > 0) {
      options.flash(t("hudCharacterBlockedWanted"));
      return false;
    }
    if (options.isBusy()) {
      options.flash(t("hudCharacterBlockedBusy"));
      return false;
    }
    wheelOpen = true;
    previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    wheelIndex = CHARACTER_IDS.indexOf(roster.activeId);
    wheel.hidden = false;
    panel.hidden = false;
    game.dataset.wheel = "open";
    pausedByWheel = !options.isPaused();
    if (pausedByWheel) options.setPaused(true);
    renderWheel();
    focusWheelSlot(wheelIndex);
    return true;
  }

  function closeWheel(apply = false) {
    if (!wheelOpen) return;
    wheelOpen = false;
    wheel.hidden = true;
    panel.hidden = true;
    game.dataset.wheel = "closed";
    if (pausedByWheel) {
      options.setPaused(false);
      pausedByWheel = false;
    }
    const focus = previousFocus;
    previousFocus = null;
    if (focus?.isConnected) focus.focus({ preventScroll: true });
    if (apply) {
      const target = CHARACTER_IDS[wheelIndex]!;
      if (target !== roster.activeId) switchTo(target);
    }
  }

  function switchTo(id: CharacterId): boolean {
    syncActive();
    const context = { wantedLevel: options.getWantedLevel(), busy: options.isBusy() };
    const pose = options.activePose();
    const result = roster.switchTo(id, context);
    if (!result.ok) {
      const message = blockedMessage(result);
      if (message) options.flash(message);
      return false;
    }
    const from = result.from;
    const to = result.to;
    const fromState = roster.get(from)!;
    const toState = roster.get(to)!;

    if (pose.driving) {
      const left = options.leaveVehicle(from);
      if (left.inVehicle) {
        roster.set(from, {
          ...fromState,
          position: left.position,
          heading: left.heading,
          vehicleId: pose.vehicleId ?? fromState.vehicleId,
          inVehicle: true,
        });
      } else {
        controllers.get(from)!.teleport(left.position, left.heading);
        roster.set(from, {
          ...fromState,
          position: left.position,
          heading: left.heading,
          vehicleId: pose.vehicleId ?? fromState.vehicleId,
          inVehicle: false,
        });
      }
    }

    let driving = false;
    if (toState.inVehicle && toState.vehicleId) {
      if (options.takeVehicle(to, toState.vehicleId)) {
        driving = true;
        roster.set(to, { ...toState, inVehicle: true });
      } else {
        controllers.get(to)!.teleport(toState.position, toState.heading);
        roster.set(to, { ...toState, inVehicle: false });
      }
    } else {
      controllers.get(to)!.teleport(toState.position, toState.heading);
      roster.set(to, { ...toState, inVehicle: false });
    }

    const oldRig = rigs.get(from)!;
    const newRig = rigs.get(to)!;
    rigContainer.remove(oldRig.group);
    scene.add(oldRig.group);
    const leftState = roster.get(from)!;
    oldRig.group.position.set(leftState.position.x, leftState.position.y, leftState.position.z);
    oldRig.group.rotation.y = leftState.heading;
    oldRig.group.visible = !leftState.inVehicle;
    scene.remove(newRig.group);
    rigContainer.add(newRig.group);
    newRig.group.position.set(0, 0, 0);
    newRig.group.rotation.set(0, 0, 0);
    newRig.group.visible = true;
    attachWeaponAnchor(newRig);

    const active = roster.active;
    const nextPose = options.activePose();
    const position = driving ? nextPose.position : active.position;
    const heading = driving ? nextPose.heading : active.heading;
    rigContainer.position.set(position.x, position.y, position.z);
    rigContainer.rotation.y = heading;
    options.onSwitched({ from, to, driving, position, heading });
    options.flash(t("hudCharacterSwitched", { name: characterById(to)!.name }));
    triggerFade();
    updateHud();
    publishState();
    return true;
  }

  function cycle(direction: 1 | -1 = 1): boolean {
    return switchTo(nextCharacterId(roster.activeId, direction));
  }

  function save(): CharactersSave {
    syncActive();
    return roster.save();
  }

  function load(value: unknown) {
    if (wheelOpen) closeWheel(false);
    const result = roster.load(value);
    if (!result.ok) return result;
    options.releaseActiveVehicle();
    for (const state of roster.states) {
      controllers.get(state.id)!.teleport(state.position, state.heading);
    }
    const active = roster.active;
    let driving = false;
    if (active.inVehicle && active.vehicleId) {
      if (options.takeVehicle(active.id, active.vehicleId)) {
        driving = true;
        options.resetVehicle?.(active.position, active.heading);
      } else roster.set(active.id, { ...active, inVehicle: false });
    } else if (active.inVehicle) {
      roster.set(active.id, { ...active, inVehicle: false });
    }
    for (const state of roster.states) {
      if (state.id === active.id) continue;
      if (state.inVehicle && state.vehicleId) {
        if (options.parkVehicle(state.id, state.vehicleId)) {
          // The active driver's saved pose wins for the shared car.
          if (!driving) options.resetVehicle?.(state.position, state.heading);
        } else {
          roster.set(state.id, { ...state, inVehicle: false });
        }
      } else if (state.inVehicle) {
        roster.set(state.id, { ...state, inVehicle: false });
      }
    }
    for (const id of CHARACTER_IDS) {
      const rig = rigs.get(id)!;
      const state = roster.get(id)!;
      if (id === roster.activeId) {
        scene.remove(rig.group);
        rigContainer.add(rig.group);
        rig.group.position.set(0, 0, 0);
        rig.group.rotation.set(0, 0, 0);
        rig.group.visible = true;
      } else {
        rigContainer.remove(rig.group);
        scene.add(rig.group);
        rig.group.position.set(state.position.x, state.position.y, state.position.z);
        rig.group.rotation.y = state.heading;
        rig.group.visible = !state.inVehicle;
      }
    }
    attachWeaponAnchor(rigs.get(roster.activeId)!);
    const pose = options.activePose();
    const position = driving ? pose.position : roster.active.position;
    const heading = driving ? pose.heading : roster.active.heading;
    rigContainer.position.set(position.x, position.y, position.z);
    rigContainer.rotation.y = heading;
    options.onSwitched({
      from: roster.activeId,
      to: roster.activeId,
      driving,
      position,
      heading,
    });
    updateHud();
    publishState();
    return result;
  }

  function update(
    deltaSeconds: number,
    updateOptions: { readonly walking: boolean; readonly activeAnimatedExternally: boolean },
  ) {
    syncActive();
    const active = roster.active;
    const activeRig = rigs.get(active.id)!;
    rigContainer.position.set(active.position.x, active.position.y, active.position.z);
    rigContainer.rotation.y = active.heading;
    rigContainer.visible = updateOptions.walking && !active.inVehicle;
    if (!updateOptions.activeAnimatedExternally) {
      const controller = controllers.get(active.id)!;
      const velocity = controller.state.velocity;
      const animator = animators.get(active.id)!;
      animator.update(deltaSeconds, {
        speed: Math.hypot(velocity.x, velocity.z),
        sprinting: false,
        grounded: controller.state.grounded,
        verticalSpeed: velocity.y,
        sliding: false,
        climbing: false,
        landed: false,
      });
      applyPlayerPose(activeRig, animator.state);
    }
    for (const id of CHARACTER_IDS) {
      if (id === active.id) continue;
      const state = roster.get(id)!;
      const rig = rigs.get(id)!;
      if (state.inVehicle) {
        rig.group.visible = false;
        continue;
      }
      rig.group.visible = true;
      rig.group.position.set(state.position.x, state.position.y, state.position.z);
      rig.group.rotation.y = state.heading;
      const animator = animators.get(id)!;
      animator.update(deltaSeconds, IDLE_SNAPSHOT);
      applyPlayerPose(rig, animator.state);
    }
    const now = performance.now();
    if (now >= nextPublish) {
      nextPublish = now + 250;
      publishState();
    }
  }

  function onKeyDown(event: KeyboardEvent) {
    if (game.dataset.state !== "ready") return;
    if (event.target instanceof Element && event.target.closest("input, select, textarea")) return;
    if (event.code === "Tab") {
      event.preventDefault();
      if (event.repeat) return;
      if (wheelOpen) {
        const items = CHARACTER_IDS.map((id) => slotButtons.get(id)).filter(
          (slot): slot is HTMLButtonElement => Boolean(slot),
        );
        if (items.length === 0) {
          panel.focus({ preventScroll: true });
          return;
        }
        const current = items.indexOf(document.activeElement as HTMLButtonElement);
        const next = event.shiftKey
          ? current <= 0
            ? items.length - 1
            : current - 1
          : current === -1 || current >= items.length - 1
            ? 0
            : current + 1;
        items[next]!.focus({ preventScroll: true });
        return;
      }
      if (options.isPaused() || options.isUiOpen()) return;
      if (openWheel()) {
        tabDownAt = performance.now();
        tabHeld = true;
      }
      return;
    }
    if (!wheelOpen) return;
    if (event.code === "Escape") {
      event.preventDefault();
      event.stopImmediatePropagation();
      closeWheel(false);
      return;
    }
    if (event.code === "ArrowLeft" || event.code === "KeyA") {
      event.preventDefault();
      wheelIndex = (wheelIndex - 1 + CHARACTER_IDS.length) % CHARACTER_IDS.length;
      renderWheel();
      focusWheelSlot(wheelIndex);
      return;
    }
    if (event.code === "ArrowRight" || event.code === "KeyD") {
      event.preventDefault();
      wheelIndex = (wheelIndex + 1) % CHARACTER_IDS.length;
      renderWheel();
      focusWheelSlot(wheelIndex);
      return;
    }
    if (event.code === "Digit1" || event.code === "Digit2" || event.code === "Digit3") {
      event.preventDefault();
      const index = Number(event.code.slice(-1)) - 1;
      const id = CHARACTER_IDS[index];
      if (id) {
        closeWheel(false);
        switchTo(id);
      }
    }
  }

  function onKeyUp(event: KeyboardEvent) {
    if (event.code !== "Tab" || !tabHeld) return;
    event.preventDefault();
    tabHeld = false;
    if (!wheelOpen) return;
    const elapsed = performance.now() - tabDownAt;
    const activeIndex = CHARACTER_IDS.indexOf(roster.activeId);
    let target = CHARACTER_IDS[wheelIndex]!;
    if (elapsed < 220 && wheelIndex === activeIndex) target = nextCharacterId(roster.activeId, 1);
    closeWheel(false);
    if (target !== roster.activeId) switchTo(target);
  }

  const onBlur = () => {
    tabHeld = false;
    tabDownAt = 0;
    if (wheelOpen) closeWheel(false);
  };
  const onVisibility = () => {
    if (document.visibilityState === "hidden") onBlur();
  };
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", onBlur);
  document.addEventListener("visibilitychange", onVisibility);
  const unsubscribe = subscribePreferences(() => {
    updateHud();
    renderWheel();
  });

  game.dataset.wheel = "closed";
  updateHud();
  renderWheel();
  publishState();

  return {
    player: playerFacade,
    walker: walkerFacade,
    rig: rigFacade,
    get activeId() {
      return roster.activeId;
    },
    get states() {
      return roster.states;
    },
    get wheelOpen() {
      return wheelOpen;
    },
    update,
    switchTo,
    cycle,
    openWheel,
    closeWheel,
    setWeaponAttach(active) {
      weaponAttach = active;
    },
    save,
    load,
    dispose() {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("visibilitychange", onVisibility);
      unsubscribe();
      for (const rig of rigs.values()) {
        rigContainer.remove(rig.group);
        scene.remove(rig.group);
        rig.dispose();
      }
      scene.remove(rigContainer);
      hud.remove();
      wheel.remove();
      fade.remove();
      touchButton.remove();
      style.remove();
    },
  };
}
