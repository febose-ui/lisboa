import { describe, expect, it } from "vitest";
import type { EventBus, MissionState, MissionSystem } from "../contracts";
import { createGameplaySystem, type GameplaySystem } from "./runtime";
import { createMissionBriefs, createPlaythroughEvents, findMissionBrief } from "./fixtures";

const briefs = createMissionBriefs();
const missions = briefs.map((brief) => brief.mission);
const taxi = findMissionBrief("taxi-cais-chiado")!.mission;
const delivery = findMissionBrief("delivery-alfragide-baixa")!.mission;
const photoTour = findMissionBrief("photo-tour-belem")!.mission;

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
