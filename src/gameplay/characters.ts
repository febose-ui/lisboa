import type { Vec3 } from "../contracts";
import { CHARACTER_IDS, isCharacterId, nextCharacterId, type CharacterId } from "../player/roster";
import { parseCharactersSave, type CharactersSave } from "./save";

export interface CharacterState {
  readonly id: CharacterId;
  readonly position: Vec3;
  readonly heading: number;
  readonly vehicleId: string | null;
  readonly inVehicle: boolean;
}

export interface CharacterSpawn {
  readonly id: CharacterId;
  readonly position: Vec3;
  readonly heading: number;
}

export type SwitchBlockReason = "same" | "wanted" | "mission" | "busy" | "unknown";

export interface SwitchContext {
  /** Any heat above zero locks the wheel until the police are lost. */
  readonly wantedLevel: number;
  /** A running mission belongs to whoever started it. */
  readonly mission?: boolean;
  /** Transit, interiors, fast travel, menus and cutscenes. */
  readonly busy?: boolean;
}

export interface SwitchResult {
  readonly ok: boolean;
  readonly reason?: SwitchBlockReason;
  readonly from: CharacterId;
  readonly to: CharacterId;
}

export interface CharacterLoadResult {
  readonly ok: boolean;
  readonly errors: readonly string[];
  readonly warnings: readonly string[];
}

export interface CharacterRoster {
  readonly activeId: CharacterId;
  readonly active: CharacterState;
  readonly states: readonly CharacterState[];
  get(id: CharacterId): CharacterState | undefined;
  /** Replaces one character's stored state (vehicle handoff, load fallback). */
  set(id: CharacterId, state: CharacterState): void;
  /** Syncs the active character's live pose and vehicle into the roster. */
  updateActive(
    position: Vec3,
    heading: number,
    vehicle?: { readonly id: string | null; readonly inVehicle: boolean },
  ): void;
  canSwitch(id: CharacterId, context: SwitchContext): SwitchResult;
  switchTo(id: CharacterId, context: SwitchContext): SwitchResult;
  cycle(context: SwitchContext, direction?: 1 | -1): SwitchResult;
  save(): CharactersSave;
  load(value: unknown): CharacterLoadResult;
  reset(initial: readonly CharacterSpawn[]): void;
}

const ORIGIN: Vec3 = { x: 0, y: 0, z: 0 };

function cloneState(state: CharacterState): CharacterState {
  return {
    id: state.id,
    position: { x: state.position.x, y: state.position.y, z: state.position.z },
    heading: state.heading,
    vehicleId: state.vehicleId,
    inVehicle: state.inVehicle,
  };
}

function finiteVec3(value: Vec3): boolean {
  return Number.isFinite(value.x) && Number.isFinite(value.y) && Number.isFinite(value.z);
}

function spawnMap(initial: readonly CharacterSpawn[]): Map<CharacterId, CharacterState> {
  const map = new Map<CharacterId, CharacterState>();
  for (const id of CHARACTER_IDS) {
    const spawn = initial.find((entry) => entry.id === id);
    map.set(id, {
      id,
      position: spawn ? { ...spawn.position } : { ...ORIGIN },
      heading: spawn?.heading ?? 0,
      vehicleId: null,
      inVehicle: false,
    });
  }
  return map;
}

/**
 * Pure state for the three playable characters: who is active, where each one
 * stands, and which vehicle they were last in. The browser integration owns
 * the controllers, rigs and vehicle handoff; this module owns the rules and
 * the save shape so they can be tested without a renderer.
 */
export function createCharacterRoster(initial: readonly CharacterSpawn[]): CharacterRoster {
  let states = spawnMap(initial);
  let activeId: CharacterId = initial[0]?.id ?? CHARACTER_IDS[0]!;

  /** A car seats one of the three: whoever drove it last gets out of the way. */
  function claimSeat(owner: CharacterId) {
    const { inVehicle, vehicleId } = states.get(owner)!;
    if (!inVehicle) return;
    for (const [id, state] of states) {
      if (id !== owner && state.inVehicle && state.vehicleId === vehicleId)
        states.set(id, { ...state, inVehicle: false });
    }
  }

  function canSwitch(id: CharacterId, context: SwitchContext): SwitchResult {
    const from = activeId;
    if (!isCharacterId(id)) return { ok: false, reason: "unknown", from, to: id };
    if (id === activeId) return { ok: false, reason: "same", from, to: id };
    if (context.wantedLevel > 0) return { ok: false, reason: "wanted", from, to: id };
    if (context.mission) return { ok: false, reason: "mission", from, to: id };
    if (context.busy) return { ok: false, reason: "busy", from, to: id };
    return { ok: true, from, to: id };
  }

  return {
    get activeId() {
      return activeId;
    },
    get active() {
      return states.get(activeId)!;
    },
    get states() {
      return CHARACTER_IDS.map((id) => states.get(id)!);
    },
    get(id) {
      return states.get(id);
    },
    set(id, state) {
      if (!isCharacterId(id)) return;
      states.set(id, cloneState({ ...state, id }));
    },
    updateActive(position, heading, vehicle) {
      if (!finiteVec3(position) || !Number.isFinite(heading)) return;
      const current = states.get(activeId)!;
      states.set(activeId, {
        ...current,
        position: { x: position.x, y: position.y, z: position.z },
        heading,
        vehicleId: vehicle ? (vehicle.id ?? current.vehicleId) : current.vehicleId,
        inVehicle: vehicle ? vehicle.inVehicle : current.inVehicle,
      });
      claimSeat(activeId);
    },
    canSwitch,
    switchTo(id, context) {
      const result = canSwitch(id, context);
      if (result.ok) activeId = id;
      return result;
    },
    cycle(context, direction = 1) {
      return this.switchTo(nextCharacterId(activeId, direction), context);
    },
    save() {
      return {
        activeId,
        characters: CHARACTER_IDS.map((id) => cloneState(states.get(id)!)),
      };
    },
    load(value) {
      const parsed = parseCharactersSave(value);
      if (!parsed.ok || !parsed.value) {
        return { ok: false, errors: parsed.errors, warnings: parsed.warnings };
      }
      const next = new Map(states);
      for (const saved of parsed.value.characters) {
        if (!isCharacterId(saved.id)) continue;
        next.set(saved.id, cloneState({ ...saved, id: saved.id as CharacterId }));
      }
      states = next;
      activeId = parsed.value.activeId as CharacterId;
      claimSeat(activeId);
      return { ok: true, errors: parsed.errors, warnings: parsed.warnings };
    },
    reset(initial) {
      states = spawnMap(initial);
      activeId = initial[0]?.id ?? CHARACTER_IDS[0]!;
    },
  };
}
