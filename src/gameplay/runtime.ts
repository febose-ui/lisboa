import type {
  EventBus,
  LocalizedText,
  Mission,
  MissionObjective,
  MissionState,
  MissionSystem,
  Vec3,
} from "../contracts";
import type { MissionValidationError } from "./missions";
import { parseMission, validateMission } from "./missions";
import type { CrimeSeverity, WantedOptions, WantedState, WantedStepTuning } from "./wanted";
import { createWantedSystem } from "./wanted";
import type { GameplaySaveV1 } from "./save";
import {
  GAMEPLAY_SAVE_VERSION,
  parseGameplaySave,
  parseGameplaySaveFile,
  serializeGameplaySave,
} from "./save";

export const MAX_HEALTH = 100;

export type FailureReason = "manual" | "timeout" | "health";

export type MissionTransition =
  | { readonly kind: "none" }
  | {
      readonly kind: "objective-complete";
      readonly missionId: string;
      readonly objectiveId: string;
      readonly objectiveIndex: number;
    }
  | {
      readonly kind: "mission-complete";
      readonly missionId: string;
      readonly rewardEur: number;
      readonly rewardGranted: boolean;
    }
  | {
      readonly kind: "mission-failed";
      readonly missionId: string;
      readonly reason: FailureReason;
    };

export type GameplayEvent =
  | { readonly kind: "move"; readonly position: Vec3 }
  | { readonly kind: "photo"; readonly targetId?: string }
  | { readonly kind: "wait"; readonly seconds: number }
  | { readonly kind: "crime"; readonly severity: CrimeSeverity }
  | { readonly kind: "damage"; readonly amount: number }
  | { readonly kind: "objective"; readonly objectiveId: string };

export interface GameplaySnapshot {
  readonly mission: MissionState;
  readonly missionId: string | null;
  readonly objectiveIndex: number;
  readonly objective: MissionObjective | null;
  readonly objectiveRemainingSeconds: number | null;
  readonly missionTitle: LocalizedText | null;
  readonly moneyEur: number;
  readonly health: number;
  readonly wanted: WantedState;
  readonly completedMissionIds: readonly string[];
  readonly failedMissionIds: readonly string[];
  readonly collectibleIds: readonly string[];
}

export interface GameplayEventResult {
  readonly transition: MissionTransition;
  readonly snapshot: GameplaySnapshot;
}

export interface StartResult {
  readonly ok: boolean;
  readonly errors: readonly MissionValidationError[];
}

export interface GameplayLoadResult {
  readonly ok: boolean;
  readonly errors: readonly string[];
  readonly warnings: readonly string[];
}

export interface GameplaySystemOptions {
  /** Missions pre-registered by id so `startById` and `load` can resolve definitions. */
  readonly missions?: readonly Mission[];
  /** A story can resolve a route and its pay from the saved decisions. */
  readonly resolveMission?: (mission: Mission, stats: ReadonlyMap<string, number>) => Mission;
  /** Optional contract event bus; only `mission:change` is published. */
  readonly events?: EventBus;
  /** Injectable clock for deterministic saves; defaults to the system clock. */
  readonly now?: () => Date;
  readonly health?: number;
  readonly moneyEur?: number;
  readonly wanted?: WantedOptions;
}

export interface GameplaySystem extends MissionSystem {
  readonly snapshot: GameplaySnapshot;
  readonly wanted: WantedState;
  readonly activeMission: Mission | undefined;
  readonly currentObjective: MissionObjective | undefined;
  readonly missions: readonly Mission[];
  tryStart(mission: unknown): StartResult;
  startById(missionId: string): boolean;
  updatePosition(position: Vec3): MissionTransition;
  takePhoto(targetId?: string): MissionTransition;
  applyEvent(event: GameplayEvent): GameplayEventResult;
  step(deltaSeconds: number, observedByPolice?: boolean, heat?: WantedStepTuning): void;
  /** Named numeric progress saved with the game (R7 C10/C11). */
  stat(key: string): number | undefined;
  setStat(key: string, value: number | undefined): void;
  readonly stats: ReadonlyMap<string, number>;
  damage(amount: number): number;
  heal(amount: number): number;
  addMoney(amountEur: number): number;
  collect(id: string, rewardEur: number): boolean;
  reportCrime(severity: CrimeSeverity | number): WantedState;
  /** Ends the pursuit outright, as after an arrest or a hospital stay. */
  clearWanted(): WantedState;
  save(): GameplaySaveV1;
  serializeSave(): string;
  load(save: unknown): GameplayLoadResult;
  reset(): void;
}

function clampHealth(value: number): number {
  if (!Number.isFinite(value)) return MAX_HEALTH;
  return Math.min(MAX_HEALTH, Math.max(0, value));
}

function isFiniteVec3(value: Vec3): boolean {
  return Number.isFinite(value.x) && Number.isFinite(value.y) && Number.isFinite(value.z);
}

function withinRadius(objective: MissionObjective, position: Vec3): boolean {
  // Horizontal distance only. Terrain elevation is not integrated yet, so heights are ignored
  // until W03 lands and the objective `y` values stop being placeholders.
  return (
    Math.hypot(position.x - objective.position.x, position.z - objective.position.z) <=
    objective.radiusM
  );
}

export function createGameplaySystem(options: GameplaySystemOptions = {}): GameplaySystem {
  const events = options.events;
  const now = options.now ?? (() => new Date());
  const wanted = createWantedSystem(options.wanted);
  const registry = new Map<string, Mission>();

  let state: MissionState = { status: "inactive" };
  let active: Mission | undefined;
  let remainingSeconds: number | null = null;
  let lastPosition: Vec3 | undefined;
  let health = clampHealth(options.health ?? MAX_HEALTH);
  let moneyEur =
    options.moneyEur !== undefined && Number.isFinite(options.moneyEur)
      ? Math.max(0, options.moneyEur)
      : 0;
  const completed = new Set<string>();
  const failed = new Set<string>();
  const collectibles = new Set<string>();
  const stats = new Map<string, number>();

  for (const mission of options.missions ?? []) {
    registry.set(parseMission(mission).id, mission);
  }

  function emit() {
    events?.emit("mission:change", state);
  }

  function currentObjective(): MissionObjective | undefined {
    if (!active || state.status !== "active") return undefined;
    return active.objectives[state.objectiveIndex];
  }

  function snapshot(): GameplaySnapshot {
    const objective = currentObjective();
    return {
      mission: state,
      missionId: state.status === "inactive" ? null : state.missionId,
      objectiveIndex: state.status === "active" ? state.objectiveIndex : 0,
      objective: objective ?? null,
      objectiveRemainingSeconds: state.status === "active" ? remainingSeconds : null,
      missionTitle: active?.title ?? null,
      moneyEur,
      health,
      wanted: wanted.state,
      completedMissionIds: [...completed].sort(),
      failedMissionIds: [...failed].sort(),
      collectibleIds: [...collectibles].sort(),
    };
  }

  function tryStart(mission: unknown): StartResult {
    const errors = validateMission(mission);
    if (errors.length > 0) return { ok: false, errors };
    if (state.status === "active") {
      return { ok: false, errors: [{ path: "$", message: "a mission is already active" }] };
    }
    if (health <= 0) {
      return {
        ok: false,
        errors: [{ path: "$", message: "cannot start a mission with zero health" }],
      };
    }
    const base = mission as Mission;
    const parsed = options.resolveMission?.(base, stats) ?? base;
    const first = parsed.objectives[0];
    if (!first) {
      return {
        ok: false,
        errors: [{ path: "$.objectives", message: "expected at least one objective" }],
      };
    }
    registry.set(base.id, base);
    active = parsed;
    state = { status: "active", missionId: parsed.id, objectiveIndex: 0 };
    remainingSeconds = first.timeLimitSeconds ?? null;
    lastPosition = undefined;
    emit();
    return { ok: true, errors: [] };
  }

  function advanceMission(completedObjective: MissionObjective): MissionTransition {
    if (!active || state.status !== "active") return { kind: "none" };
    const mission = active;
    const objectiveIndex = state.objectiveIndex;
    const nextIndex = objectiveIndex + 1;
    const nextObjective = mission.objectives[nextIndex];

    if (nextObjective) {
      state = { status: "active", missionId: mission.id, objectiveIndex: nextIndex };
      remainingSeconds = nextObjective.timeLimitSeconds ?? null;
      lastPosition = undefined;
      emit();
      return {
        kind: "objective-complete",
        missionId: mission.id,
        objectiveId: completedObjective.id,
        objectiveIndex,
      };
    }

    const rewardGranted = !completed.has(mission.id);
    completed.add(mission.id);
    failed.delete(mission.id);
    if (rewardGranted) moneyEur = Math.max(0, moneyEur + mission.rewardEur);
    active = undefined;
    remainingSeconds = null;
    lastPosition = undefined;
    state = { status: "completed", missionId: mission.id };
    emit();
    return {
      kind: "mission-complete",
      missionId: mission.id,
      rewardEur: mission.rewardEur,
      rewardGranted,
    };
  }

  function failMission(reason: FailureReason): MissionTransition | undefined {
    if (!active || state.status !== "active") return undefined;
    const mission = active;
    failed.add(mission.id);
    active = undefined;
    remainingSeconds = null;
    lastPosition = undefined;
    state = { status: "failed", missionId: mission.id };
    emit();
    return { kind: "mission-failed", missionId: mission.id, reason };
  }

  function completeById(objectiveId: string): MissionTransition {
    if (!active || state.status !== "active") return { kind: "none" };
    const objective = active.objectives[state.objectiveIndex];
    if (!objective || objective.id !== objectiveId) return { kind: "none" };
    return advanceMission(objective);
  }

  function updatePosition(position: Vec3): MissionTransition {
    if (!isFiniteVec3(position)) return { kind: "none" };
    lastPosition = position;
    const objective = currentObjective();
    if (!objective || objective.type === "photograph") return { kind: "none" };
    if (!withinRadius(objective, position)) return { kind: "none" };
    return advanceMission(objective);
  }

  function takePhoto(targetId?: string): MissionTransition {
    const objective = currentObjective();
    if (!objective || objective.type !== "photograph") return { kind: "none" };
    if (!lastPosition || !withinRadius(objective, lastPosition)) return { kind: "none" };
    if (objective.targetId !== undefined && objective.targetId !== targetId) {
      return { kind: "none" };
    }
    return advanceMission(objective);
  }

  function applyDamage(amount: number): MissionTransition {
    if (!Number.isFinite(amount) || amount <= 0) return { kind: "none" };
    health = Math.max(0, health - amount);
    if (health > 0) return { kind: "none" };
    return failMission("health") ?? { kind: "none" };
  }

  function step(deltaSeconds: number, observedByPolice = false, heat?: WantedStepTuning) {
    if (!Number.isFinite(deltaSeconds) || deltaSeconds < 0) return;
    wanted.step(deltaSeconds, observedByPolice, heat);
    if (state.status !== "active" || remainingSeconds === null) return;
    remainingSeconds = Math.max(0, remainingSeconds - deltaSeconds);
    if (remainingSeconds === 0) failMission("timeout");
  }

  function applyEvent(event: GameplayEvent): GameplayEventResult {
    let transition: MissionTransition = { kind: "none" };
    switch (event.kind) {
      case "move":
        transition = updatePosition(event.position);
        break;
      case "photo":
        transition = takePhoto(event.targetId);
        break;
      case "wait":
        step(event.seconds);
        break;
      case "crime":
        wanted.report(event.severity);
        break;
      case "damage":
        transition = applyDamage(event.amount);
        break;
      case "objective":
        transition = completeById(event.objectiveId);
        break;
    }
    return { transition, snapshot: snapshot() };
  }

  function save(): GameplaySaveV1 {
    const date = now();
    return {
      schemaVersion: GAMEPLAY_SAVE_VERSION,
      savedAt: Number.isFinite(date.getTime()) ? date.toISOString() : new Date(0).toISOString(),
      moneyEur,
      health,
      mission: state,
      objectiveRemainingSeconds: state.status === "active" ? remainingSeconds : null,
      completedMissionIds: [...completed].sort(),
      failedMissionIds: [...failed].sort(),
      wanted: wanted.save(),
      ...(collectibles.size ? { collectibleIds: [...collectibles].sort() } : {}),
      ...(stats.size
        ? { stats: Object.fromEntries([...stats].sort(([a], [b]) => (a < b ? -1 : 1))) }
        : {}),
    };
  }

  function load(saveInput: unknown): GameplayLoadResult {
    const parsed =
      typeof saveInput === "string"
        ? parseGameplaySaveFile(saveInput)
        : parseGameplaySave(saveInput);
    if (!parsed.ok || !parsed.value) {
      return { ok: false, errors: parsed.errors, warnings: parsed.warnings };
    }

    const value = parsed.value;
    const warnings = [...parsed.warnings];
    let nextState: MissionState = value.mission;
    let nextActive: Mission | undefined;
    let nextRemaining = value.objectiveRemainingSeconds;

    if (nextState.status === "active") {
      const base = registry.get(nextState.missionId);
      const mission =
        base && options.resolveMission
          ? options.resolveMission(base, new Map(Object.entries(value.stats ?? {})))
          : base;
      const objective = mission?.objectives[nextState.objectiveIndex];
      if (!mission) {
        warnings.push(
          `unknown mission "${nextState.missionId}" in save; mission state reset to inactive`,
        );
        nextState = { status: "inactive" };
        nextRemaining = null;
      } else if (!objective) {
        warnings.push(
          `objective index ${nextState.objectiveIndex} out of range for "${mission.id}"; ` +
            "mission state reset to inactive",
        );
        nextState = { status: "inactive" };
        nextRemaining = null;
      } else {
        nextActive = mission;
        if (objective.timeLimitSeconds === undefined) {
          if (nextRemaining !== null) {
            warnings.push("objective timer ignored because the objective is untimed");
          }
          nextRemaining = null;
        } else if (nextRemaining === null) {
          warnings.push("missing objective timer restored from the objective time limit");
          nextRemaining = objective.timeLimitSeconds;
        }
      }
    }

    // Commit only after every check passed.
    moneyEur = value.moneyEur;
    health = value.health;
    completed.clear();
    for (const id of value.completedMissionIds) completed.add(id);
    failed.clear();
    for (const id of value.failedMissionIds) failed.add(id);
    collectibles.clear();
    for (const id of value.collectibleIds ?? []) collectibles.add(id);
    stats.clear();
    for (const [key, entry] of Object.entries(value.stats ?? {})) stats.set(key, entry);
    wanted.restore(value.wanted);
    state = nextState;
    active = nextActive;
    remainingSeconds = nextRemaining;
    lastPosition = undefined;
    emit();
    return { ok: true, errors: [], warnings };
  }

  return {
    get state() {
      return state;
    },
    get snapshot() {
      return snapshot();
    },
    get wanted() {
      return wanted.state;
    },
    get activeMission() {
      return active;
    },
    get currentObjective() {
      return currentObjective();
    },
    get missions() {
      return [...registry.values()];
    },
    start(mission) {
      return tryStart(mission).ok;
    },
    tryStart,
    startById(missionId) {
      const mission = registry.get(missionId);
      return mission ? tryStart(mission).ok : false;
    },
    completeObjective(objectiveId) {
      const transition = completeById(objectiveId);
      return transition.kind === "objective-complete" || transition.kind === "mission-complete";
    },
    fail() {
      return failMission("manual") !== undefined;
    },
    updatePosition,
    takePhoto,
    applyEvent,
    step,
    damage(amount) {
      applyDamage(amount);
      return health;
    },
    heal(amount) {
      if (Number.isFinite(amount) && amount > 0) {
        health = Math.min(MAX_HEALTH, health + amount);
      }
      return health;
    },
    addMoney(amountEur) {
      if (Number.isFinite(amountEur)) {
        moneyEur = Math.max(0, Math.round((moneyEur + amountEur) * 100) / 100);
      }
      return moneyEur;
    },
    collect(id, rewardEur) {
      if (!id || collectibles.has(id) || !Number.isFinite(rewardEur) || rewardEur < 0) return false;
      collectibles.add(id);
      moneyEur = Math.round((moneyEur + rewardEur) * 100) / 100;
      return true;
    },
    reportCrime(severity) {
      return wanted.report(severity);
    },
    stat(key) {
      return stats.get(key);
    },
    setStat(key, value) {
      if (value === undefined || !Number.isFinite(value) || !key || key.length > 64)
        stats.delete(key);
      else stats.set(key, value);
    },
    get stats() {
      return stats;
    },
    clearWanted() {
      const cleared = wanted.clear();
      emit();
      return cleared;
    },
    save,
    serializeSave() {
      return serializeGameplaySave(save());
    },
    load,
    reset() {
      state = { status: "inactive" };
      active = undefined;
      remainingSeconds = null;
      lastPosition = undefined;
      moneyEur = 0;
      health = MAX_HEALTH;
      completed.clear();
      failed.clear();
      collectibles.clear();
      stats.clear();
      wanted.restore({ heat: 0, secondsSinceCrime: 0, incidents: 0 });
      emit();
    },
  };
}
