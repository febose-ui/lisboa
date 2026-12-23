import Ajv from "ajv";
import { describe, expect, it } from "vitest";
import type { EventBus, MissionState, MissionSystem } from "../contracts";
import saveSchema from "./gameplay-save.schema.json";
import {
  GAMEPLAY_SAVE_VERSION,
  parseGameplaySave,
  serializeGameplaySave,
  type GameplaySaveV1,
} from "./save";
import { createGameplaySystem, type GameplaySystem } from "./runtime";
import { createMissionBriefs, createPlaythroughEvents, findMissionBrief } from "./fixtures";
import { createWantedSystem, wantedLevelForHeat } from "./wanted";

const validateSaveSchema = new Ajv({ allErrors: true }).compile(saveSchema);
const briefs = createMissionBriefs();
const missions = briefs.map((brief) => brief.mission);
const taxi = findMissionBrief("taxi-cais-chiado")!.mission;
const delivery = findMissionBrief("delivery-alfragide-baixa")!.mission;
const photoTour = findMissionBrief("photo-tour-belem")!.mission;
const fixedNow = () => new Date("2026-12-10T16:00:00.000Z");

function createSystem(): GameplaySystem {
  return createGameplaySystem({ missions, now: fixedNow });
}

function createTestBus(): { bus: EventBus; changes: MissionState[] } {
  const target = new EventTarget();
  const changes: MissionState[] = [];
  const bus: EventBus = {
    on(name, listener) {
      const wrapped = (event: Event) => listener((event as CustomEvent<never>).detail);
      target.addEventListener(String(name), wrapped);
      return () => target.removeEventListener(String(name), wrapped);
    },
    emit(name, event) {
      if (name === "mission:change") changes.push(event as MissionState);
      target.dispatchEvent(new CustomEvent(String(name), { detail: event }));
    },
  };
  return { bus, changes };
}

function startAndComplete(system: GameplaySystem, missionId: string): GameplaySystem {
  const brief = findMissionBrief(missionId)!;
  expect(system.start(brief.mission)).toBe(true);
  for (const event of createPlaythroughEvents(brief.mission)) system.applyEvent(event);
  return system;
}

describe("GameplaySystem missions", () => {
  it("satisfies the contract MissionSystem interface", () => {
    const system: MissionSystem = createGameplaySystem();
    expect(system.state).toEqual({ status: "inactive" });
    expect(system.fail()).toBe(false);
    expect(system.completeObjective("anything")).toBe(false);
  });

  it("advances ordered objectives, rejects repeats and publishes mission changes", () => {
    const { bus, changes } = createTestBus();
    const system = createGameplaySystem({ missions, events: bus });
    expect(system.start(taxi)).toBe(true);
    expect(changes).toHaveLength(1);
    expect(system.snapshot).toMatchObject({
      missionId: taxi.id,
      objectiveIndex: 0,
      objective: { id: "pickup-cais-sodre" },
    });

    expect(system.completeObjective("dropoff-chiado")).toBe(false);
    expect(system.completeObjective("pickup-cais-sodre")).toBe(true);
    expect(system.snapshot.objective).toMatchObject({ id: "dropoff-chiado" });
    expect(system.completeObjective("pickup-cais-sodre")).toBe(false);

    expect(system.completeObjective("dropoff-chiado")).toBe(true);
    expect(system.state).toEqual({ status: "completed", missionId: taxi.id });
    expect(system.completeObjective("dropoff-chiado")).toBe(false);
    expect(changes).toHaveLength(3);
    expect(changes.at(-1)).toEqual({ status: "completed", missionId: taxi.id });
  });

  it("grants a mission reward once and replay stays repeat-safe", () => {
    const system = createGameplaySystem();
    expect(system.start(taxi)).toBe(true);
    expect(system.completeObjective("pickup-cais-sodre")).toBe(true);
    const first = system.applyEvent({ kind: "objective", objectiveId: "dropoff-chiado" });
    expect(first.transition).toEqual({
      kind: "mission-complete",
      missionId: taxi.id,
      rewardEur: 14,
      rewardGranted: true,
    });
    expect(system.snapshot.moneyEur).toBe(14);

    expect(system.start(taxi)).toBe(true);
    system.completeObjective("pickup-cais-sodre");
    const second = system.applyEvent({ kind: "objective", objectiveId: "dropoff-chiado" });
    expect(second.transition).toMatchObject({ rewardGranted: false });
    expect(system.snapshot.moneyEur).toBe(14);
    expect(system.snapshot.completedMissionIds).toEqual([taxi.id]);
  });

  it("refuses invalid missions, a second active mission and zero health", () => {
    const system = createGameplaySystem({ missions });
    const invalid = system.tryStart({ schemaVersion: 1, id: "broken" });
    expect(invalid.ok).toBe(false);
    expect(invalid.errors.length).toBeGreaterThan(0);

    expect(system.start(taxi)).toBe(true);
    expect(system.start(delivery)).toBe(false);
    expect(system.fail()).toBe(true);
    expect(system.start(delivery)).toBe(true);

    system.fail();
    system.damage(1000);
    const blocked = system.tryStart(taxi);
    expect(blocked.ok).toBe(false);
    expect(blocked.errors[0]?.message).toContain("zero health");
    system.heal(5);
    expect(system.start(taxi)).toBe(true);
  });

  it("fails a timed objective when the countdown reaches zero", () => {
    const system = createGameplaySystem();
    expect(system.start(taxi)).toBe(true);
    expect(system.snapshot.objectiveRemainingSeconds).toBeNull();
    system.completeObjective("pickup-cais-sodre");
    expect(system.snapshot.objectiveRemainingSeconds).toBe(300);
    system.step(299);
    expect(system.state.status).toBe("active");
    system.step(1);
    expect(system.state).toEqual({ status: "failed", missionId: taxi.id });
    expect(system.snapshot.objectiveRemainingSeconds).toBeNull();
    expect(system.snapshot.failedMissionIds).toEqual([taxi.id]);
  });

  it("completes movement objectives only inside the horizontal radius", () => {
    const system = createGameplaySystem();
    system.start(taxi);
    const pickup = taxi.objectives[0]!;
    const outside = { x: pickup.position.x + pickup.radiusM + 5, y: 0, z: pickup.position.z };
    expect(system.updatePosition(outside)).toEqual({ kind: "none" });
    expect(system.state.status).toBe("active");

    // Heights are placeholders until terrain integration, so only X/Z are checked.
    const inside = { ...pickup.position, y: 999 };
    expect(system.updatePosition(inside)).toEqual({
      kind: "objective-complete",
      missionId: taxi.id,
      objectiveId: pickup.id,
      objectiveIndex: 0,
    });
    expect(system.snapshot.objective?.id).toBe("dropoff-chiado");
  });

  it("requires a matching photo target inside the photograph radius", () => {
    const system = createGameplaySystem();
    system.start(photoTour);
    const first = photoTour.objectives[0]!;
    expect(first.type).toBe("photograph");
    expect(system.takePhoto("torre-belem")).toEqual({ kind: "none" });

    system.updatePosition(first.position);
    expect(system.state.status).toBe("active");
    expect(system.takePhoto("padrao-descobrimentos")).toEqual({ kind: "none" });
    expect(system.takePhoto()).toEqual({ kind: "none" });
    expect(system.takePhoto("torre-belem")).toEqual({
      kind: "objective-complete",
      missionId: photoTour.id,
      objectiveId: first.id,
      objectiveIndex: 0,
    });

    const farSystem = createGameplaySystem();
    farSystem.start(photoTour);
    farSystem.updatePosition({ x: 0, y: 0, z: 0 });
    expect(farSystem.takePhoto("torre-belem")).toEqual({ kind: "none" });
    expect(farSystem.state.status).toBe("active");
  });

  it("applies damage, clamps health and fails the mission at zero", () => {
    const system = createGameplaySystem({ health: 50 });
    expect(system.damage(20)).toBe(30);
    expect(system.heal(500)).toBe(100);
    system.start(taxi);
    const result = system.applyEvent({ kind: "damage", amount: 100 });
    expect(result.transition).toEqual({
      kind: "mission-failed",
      missionId: taxi.id,
      reason: "health",
    });
    expect(system.snapshot.health).toBe(0);
  });

  it("completes all five briefs with the deterministic fixture events", () => {
    for (const brief of briefs) {
      const system = createGameplaySystem();
      expect(system.start(brief.mission), brief.mission.id).toBe(true);
      for (const event of createPlaythroughEvents(brief.mission)) {
        system.applyEvent(event);
      }
      expect(system.state, brief.mission.id).toEqual({
        status: "completed",
        missionId: brief.mission.id,
      });
      expect(system.snapshot.moneyEur, brief.mission.id).toBe(brief.mission.rewardEur);
    }
  });

  it("starts registered missions by id and lists them", () => {
    const system = createGameplaySystem({ missions });
    expect(system.missions.map((mission) => mission.id).sort()).toEqual(
      missions.map((mission) => mission.id).sort(),
    );
    expect(system.startById("missing-mission")).toBe(false);
    expect(system.startById(taxi.id)).toBe(true);
    expect(system.activeMission?.id).toBe(taxi.id);
  });

  it("handles money safely, simulates heat and resets the session", () => {
    const system = createGameplaySystem({ missions, moneyEur: 100 });
    expect(system.addMoney(-30)).toBe(70);
    expect(system.addMoney(Number.NaN)).toBe(70);
    expect(system.addMoney(0.006)).toBeCloseTo(70.01);

    const wanted = system.reportCrime("standard");
    expect(wanted).toMatchObject({ level: 2, pursuit: true, incidents: 1 });
    system.step(10);
    expect(system.snapshot.wanted.heat).toBeLessThan(0.22);

    system.reset();
    expect(system.snapshot).toMatchObject({
      mission: { status: "inactive" },
      moneyEur: 0,
      health: 100,
      wanted: { heat: 0, level: 0, pursuit: false, incidents: 0 },
      completedMissionIds: [],
      failedMissionIds: [],
    });
    expect(system.startById(taxi.id)).toBe(true);
  });

  it("returns a stable snapshot after a full playthrough", () => {
    const first = startAndComplete(createGameplaySystem(), delivery.id);
    const second = startAndComplete(createGameplaySystem(), delivery.id);
    expect(first.snapshot).toEqual(second.snapshot);
    expect(first.snapshot).toMatchObject({
      mission: { status: "completed", missionId: delivery.id },
      missionId: delivery.id,
      objective: null,
      objectiveRemainingSeconds: null,
      moneyEur: delivery.rewardEur,
      completedMissionIds: [delivery.id],
    });
  });
});

describe("fictional wanted heat", () => {
  it("maps normalized heat onto five star levels", () => {
    expect(wantedLevelForHeat(0)).toBe(0);
    expect(wantedLevelForHeat(0.01)).toBe(1);
    expect(wantedLevelForHeat(0.2)).toBe(1);
    expect(wantedLevelForHeat(0.21)).toBe(2);
    expect(wantedLevelForHeat(0.4)).toBe(2);
    expect(wantedLevelForHeat(0.41)).toBe(3);
    expect(wantedLevelForHeat(0.61)).toBe(4);
    expect(wantedLevelForHeat(0.81)).toBe(5);
    expect(wantedLevelForHeat(1)).toBe(5);
    expect(wantedLevelForHeat(2)).toBe(5);
    expect(wantedLevelForHeat(Number.NaN)).toBe(0);
  });

  it("starts a pursuit, cools off and then evades to zero", () => {
    const wanted = createWantedSystem();
    expect(wanted.state).toEqual({
      heat: 0,
      secondsSinceCrime: 0,
      incidents: 0,
      level: 0,
      pursuit: false,
      evading: false,
    });

    expect(wanted.report("standard")).toMatchObject({
      heat: 0.22,
      level: 2,
      pursuit: true,
      evading: false,
      incidents: 1,
    });

    wanted.step(5);
    expect(wanted.state.heat).toBeCloseTo(0.22);
    expect(wanted.state.evading).toBe(false);

    wanted.step(1);
    expect(wanted.state.evading).toBe(true);
    expect(wanted.state.heat).toBeCloseTo(0.17);
    expect(wanted.state.level).toBe(1);

    wanted.step(10);
    expect(wanted.state).toMatchObject({ heat: 0, level: 0, pursuit: false, evading: false });
    expect(wanted.state.incidents).toBe(1);
  });

  it("caps heat at one and counts every reported crime", () => {
    const wanted = createWantedSystem();
    wanted.report(0.9);
    expect(wanted.state.heat).toBeCloseTo(0.9);
    wanted.report("major");
    expect(wanted.state).toMatchObject({ heat: 1, level: 5, incidents: 2 });
    wanted.report(2);
    expect(wanted.state).toMatchObject({ heat: 1, level: 5, incidents: 3 });
    wanted.report(0);
    expect(wanted.state.incidents).toBe(3);
    expect(wanted.report(-1).heat).toBe(1);
  });

  it("ignores invalid ticks and restores saved heat exactly", () => {
    const wanted = createWantedSystem();
    wanted.report("serious");
    wanted.step(3);
    const saved = wanted.save();
    expect(wanted.step(Number.NaN)).toEqual(wanted.state);
    expect(wanted.step(-5)).toEqual(wanted.state);

    const restored = createWantedSystem();
    restored.restore(saved);
    expect(restored.state).toEqual(wanted.state);
    expect(restored.save()).toEqual(saved);

    (saved as { heat: number }).heat = 0;
    expect(restored.state.heat).toBeCloseTo(0.45);
    expect(wanted.clear()).toMatchObject({ heat: 0, pursuit: false, incidents: 1 });
  });

  it("can start from a saved state with a custom cool-off", () => {
    const wanted = createWantedSystem({
      cooloffSeconds: 2,
      decayPerSecond: 0.25,
      initial: { heat: 0.5, secondsSinceCrime: 0, incidents: 4 },
    });
    expect(wanted.state).toMatchObject({ heat: 0.5, level: 3, pursuit: true });
    wanted.step(1);
    expect(wanted.state.heat).toBeCloseTo(0.5);
    expect(wanted.state.evading).toBe(false);
    wanted.step(1);
    expect(wanted.state.heat).toBeCloseTo(0.25);
    expect(wanted.state.evading).toBe(true);
    wanted.step(1);
    expect(wanted.state.heat).toBeCloseTo(0);
    expect(wanted.state.incidents).toBe(4);
  });
});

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

describe("gameplay fixture cost", () => {
  it("measures repeated five-mission playthroughs and the save size", () => {
    const iterations = 100;
    let saveBytes = 0;
    const started = performance.now();
    for (let iteration = 0; iteration < iterations; iteration += 1) {
      const system = createGameplaySystem();
      for (const brief of briefs) {
        system.start(brief.mission);
        for (const event of createPlaythroughEvents(brief.mission)) system.applyEvent(event);
      }
      saveBytes = new TextEncoder().encode(system.serializeSave()).length;
    }
    const elapsed = performance.now() - started;
    console.log(
      `gameplay benchmark: ${iterations} five-mission runs in ${elapsed.toFixed(1)} ms ` +
        `(${(elapsed / iterations).toFixed(3)} ms/run), save ${saveBytes} bytes`,
    );
    expect(elapsed).toBeLessThan(2000);
    expect(saveBytes).toBeGreaterThan(0);
  });
});

describe("losing the police", () => {
  it("holds the heat while they can see the player, then lets it fade", () => {
    const system = createGameplaySystem({ wanted: { cooloffSeconds: 5, decayPerSecond: 0.1 } });
    system.spotted();
    expect(system.snapshot.wanted.pursuit).toBe(false);
    system.reportCrime(0.2);
    expect(system.snapshot.wanted.level).toBe(1);
    for (let second = 0; second < 30; second += 1) {
      system.step(1);
      system.spotted();
    }
    expect(system.snapshot.wanted).toMatchObject({ level: 1, evading: false, incidents: 1 });
    system.step(4);
    system.step(1);
    expect(system.snapshot.wanted.evading).toBe(true);
    system.step(2);
    expect(system.snapshot.wanted.level).toBe(0);
  });

  it("is over after an arrest", () => {
    const system = createGameplaySystem();
    system.reportCrime("major");
    expect(system.clearWanted().level).toBe(0);
  });

  it("treats floating-point heat residue as no pursuit", () => {
    const wanted = createWantedSystem();
    expect(wanted.report(1e-12)).toMatchObject({ heat: 0, level: 0, pursuit: false });
    wanted.restore({ heat: 1e-12, secondsSinceCrime: 5, incidents: 2 });
    expect(wanted.state).toMatchObject({ heat: 0, level: 0, pursuit: false, incidents: 2 });
    expect(wantedLevelForHeat(wanted.state.heat)).toBe(0);
    expect(Object.is(wanted.state.level, -0)).toBe(false);
  });
});

describe("mission history and clock edges", () => {
  it("keeps completed and failed histories mutually exclusive on a replay", () => {
    const system = createGameplaySystem();
    system.start(taxi);
    for (const event of createPlaythroughEvents(taxi)) system.applyEvent(event);
    expect(system.snapshot.completedMissionIds).toEqual([taxi.id]);
    expect(system.start(taxi)).toBe(true);
    expect(system.fail()).toBe(true);
    expect(system.state).toEqual({ status: "failed", missionId: taxi.id });
    expect(system.snapshot.completedMissionIds).toEqual([taxi.id]);
    expect(system.snapshot.failedMissionIds).toEqual([]);
    const reloaded = createGameplaySystem({ missions, now: fixedNow });
    expect(reloaded.load(system.save()).ok).toBe(true);
    expect(reloaded.snapshot.completedMissionIds).toEqual([taxi.id]);
    expect(reloaded.snapshot.failedMissionIds).toEqual([]);
  });

  it("reports a timeout through the wait event", () => {
    const system = createGameplaySystem();
    system.start(taxi);
    system.completeObjective("pickup-cais-sodre");
    const result = system.applyEvent({ kind: "wait", seconds: 300 });
    expect(result.transition).toEqual({
      kind: "mission-failed",
      missionId: taxi.id,
      reason: "timeout",
    });
    expect(result.snapshot.mission).toEqual({ status: "failed", missionId: taxi.id });
  });

  it("caps money so a huge save cannot overflow later arithmetic", () => {
    const capped = createGameplaySystem({ moneyEur: 1e307 });
    expect(capped.snapshot.moneyEur).toBe(1_000_000_000);
    expect(capped.addMoney(1e9)).toBe(1_000_000_000);
    expect(capped.addMoney(-50)).toBe(999_999_950);
    expect(Number.isFinite(capped.snapshot.moneyEur)).toBe(true);
    const base = createSystem().save();
    const loaded = createSystem();
    expect(loaded.load({ ...base, moneyEur: 1e307 }).ok).toBe(true);
    expect(loaded.snapshot.moneyEur).toBe(1_000_000_000);
  });

  it("clears an active mission loaded with zero health", () => {
    const base = createSystem().save();
    const save: GameplaySaveV1 = {
      ...base,
      health: 0,
      mission: { status: "active", missionId: taxi.id, objectiveIndex: 0 },
      objectiveRemainingSeconds: null,
    };
    const system = createSystem();
    const result = system.load(save);
    expect(result.ok).toBe(true);
    expect(result.warnings.join(" ")).toContain("no health");
    expect(system.state).toEqual({ status: "inactive" });
    expect(system.snapshot.health).toBe(0);
  });
});
