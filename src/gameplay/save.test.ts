import Ajv from "ajv";
import { describe, expect, it } from "vitest";
import saveSchema from "./gameplay-save.schema.json";
import { GAMEPLAY_SAVE_VERSION, parseGameplaySave, serializeGameplaySave } from "./save";
import { createGameplaySystem, type GameplaySystem } from "./runtime";
import { createMissionBriefs, findMissionBrief } from "./fixtures";
import type { GameplaySaveV1 } from "./save";

const validateSaveSchema = new Ajv({ allErrors: true }).compile(saveSchema);
const missions = createMissionBriefs().map((brief) => brief.mission);
const taxi = findMissionBrief("taxi-cais-chiado")!.mission;
const fixedNow = () => new Date("2026-12-10T16:00:00.000Z");

function createSystem(): GameplaySystem {
  return createGameplaySystem({ missions, now: fixedNow });
}

describe("gameplay save and load", () => {
  it("round-trips an active mission exactly", () => {
    const system = createSystem();
    expect(system.start(taxi)).toBe(true);
    expect(system.completeObjective("pickup-cais-sodre")).toBe(true);
    system.step(10);
    system.damage(10);
    system.reportCrime("standard");
    const save = system.save();

    expect(save).toMatchObject({
      schemaVersion: GAMEPLAY_SAVE_VERSION,
      savedAt: "2026-12-10T16:00:00.000Z",
      health: 90,
      mission: { status: "active", missionId: taxi.id, objectiveIndex: 1 },
      objectiveRemainingSeconds: 290,
      wanted: { heat: 0.22, secondsSinceCrime: 0, incidents: 1 },
    });
    expect(validateSaveSchema(save)).toBe(true);

    const text = system.serializeSave();
    const loaded = createSystem();
    expect(loaded.load(text)).toEqual({ ok: true, errors: [], warnings: [] });
    expect(loaded.save()).toEqual(save);
    expect(loaded.state).toEqual(save.mission);
  });

  it("validates produced saves for inactive, active, completed and failed states", () => {
    const inactive = createSystem().save();
    const activeSystem = createSystem();
    activeSystem.start(taxi);
    const active = activeSystem.save();
    const completedSystem = createSystem();
    completedSystem.start(taxi);
    completedSystem.completeObjective("pickup-cais-sodre");
    completedSystem.completeObjective("dropoff-chiado");
    const completed = completedSystem.save();
    const failedSystem = createSystem();
    failedSystem.start(taxi);
    failedSystem.fail();
    const failed = failedSystem.save();

    for (const save of [inactive, active, completed, failed]) {
      expect(validateSaveSchema(save), JSON.stringify(save.mission)).toBe(true);
    }
    expect(completed).toMatchObject({
      mission: { status: "completed", missionId: taxi.id },
      completedMissionIds: [taxi.id],
      moneyEur: taxi.rewardEur,
    });
    expect(failed).toMatchObject({ mission: { status: "failed", missionId: taxi.id } });
  });

  it("rejects corrupted, unsupported or non-finite saves without mutating state", () => {
    const system = createSystem();
    system.start(taxi);
    const before = JSON.stringify(system.snapshot);
    const valid = system.save();
    const corrupt = [
      "{",
      "null",
      JSON.stringify({ ...valid, schemaVersion: 2 }),
      { schemaVersion: GAMEPLAY_SAVE_VERSION },
      { ...valid, health: Number.NaN },
      { ...valid, health: 101 },
      { ...valid, moneyEur: -1 },
      { ...valid, wanted: { ...valid.wanted, heat: 2 } },
      { ...valid, mission: { status: "active", missionId: taxi.id, objectiveIndex: -1 } },
      { ...valid, objectiveRemainingSeconds: -1 },
    ];

    for (const save of corrupt) {
      const result = system.load(save);
      expect(result.ok, JSON.stringify(save)).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
      expect(JSON.stringify(system.snapshot), JSON.stringify(save)).toBe(before);
    }
  });

  it("restores a save whose active mission is not registered as inactive with a warning", () => {
    const system = createSystem();
    system.start(taxi);
    const save = system.save();
    const loaded = createGameplaySystem({ now: fixedNow });
    const result = loaded.load(save);
    expect(result.ok).toBe(true);
    expect(result.warnings.join(" ")).toContain("unknown mission");
    expect(loaded.state).toEqual({ status: "inactive" });
    expect(loaded.snapshot.moneyEur).toBe(0);
  });

  it("resets an out-of-range objective index instead of throwing", () => {
    const base = createSystem().save();
    const save: GameplaySaveV1 = {
      ...base,
      mission: { status: "active", missionId: taxi.id, objectiveIndex: 99 },
      objectiveRemainingSeconds: null,
    };
    const system = createSystem();
    const result = system.load(save);
    expect(result.ok).toBe(true);
    expect(result.warnings.join(" ")).toContain("out of range");
    expect(system.state).toEqual({ status: "inactive" });
  });

  it("repairs objective timers that disagree with the mission data", () => {
    const base = createSystem().save();
    const untimed: GameplaySaveV1 = {
      ...base,
      mission: { status: "active", missionId: taxi.id, objectiveIndex: 0 },
      objectiveRemainingSeconds: 42,
    };
    const first = createSystem();
    expect(first.load(untimed).warnings.join(" ")).toContain("untimed");
    expect(first.snapshot.objectiveRemainingSeconds).toBeNull();

    const timedWithoutValue: GameplaySaveV1 = {
      ...base,
      mission: { status: "active", missionId: taxi.id, objectiveIndex: 1 },
      objectiveRemainingSeconds: null,
    };
    const second = createSystem();
    expect(second.load(timedWithoutValue).warnings.join(" ")).toContain("time limit");
    expect(second.snapshot.objectiveRemainingSeconds).toBe(300);
  });

  it("tolerates unknown fields and repairs duplicate history entries", () => {
    const base = createSystem().save();
    const lenient = { ...base, futureField: { note: "newer build" } };
    const parsed = parseGameplaySave(lenient);
    expect(parsed.ok).toBe(true);
    expect(parsed.value).not.toHaveProperty("futureField");

    const duplicates = {
      ...base,
      completedMissionIds: ["a", "a", "b"],
      failedMissionIds: ["b", "c", "c"],
    };
    const repaired = parseGameplaySave(duplicates);
    expect(repaired.ok).toBe(true);
    expect(repaired.warnings).toHaveLength(3);
    expect(repaired.value?.completedMissionIds).toEqual(["a", "b"]);
    expect(repaired.value?.failedMissionIds).toEqual(["c"]);
  });

  it("does not re-grant rewards after loading a completed mission", () => {
    const system = createSystem();
    system.start(taxi);
    system.completeObjective("pickup-cais-sodre");
    system.completeObjective("dropoff-chiado");
    expect(system.snapshot.moneyEur).toBe(14);

    const loaded = createSystem();
    expect(loaded.load(system.serializeSave()).ok).toBe(true);
    expect(loaded.start(taxi)).toBe(true);
    loaded.completeObjective("pickup-cais-sodre");
    const replay = loaded.applyEvent({ kind: "objective", objectiveId: "dropoff-chiado" });
    expect(replay.transition).toMatchObject({ rewardGranted: false });
    expect(loaded.snapshot.moneyEur).toBe(14);
    expect(loaded.snapshot.completedMissionIds).toEqual([taxi.id]);
  });

  it("serializes deterministically in a readable JSON document", () => {
    const system = createSystem();
    const text = serializeGameplaySave(system.save());
    expect(text).toContain('"schemaVersion": 1');
    expect(text).toContain('"savedAt": "2026-12-10T16:00:00.000Z"');
    expect(parseGameplaySave(JSON.parse(text)).ok).toBe(true);
  });
});
