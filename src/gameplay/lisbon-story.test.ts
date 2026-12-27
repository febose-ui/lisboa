import { describe, expect, it } from "vitest";
import { bridgeAlignment } from "../world/landmarks/lisbon/bridge";
import type { MissionObjective } from "../contracts";
import { createMissionBriefs } from "./fixtures";
import {
  AZULEJO_TILES,
  LISBON_STORY,
  missingRequirement,
  missionRule,
  type MissionFrame,
  updateStoryObjective,
} from "./lisbon-story";
import { HIRE_RANKS, LISBON_JOBS } from "./lisbon-jobs";
import { createGameplaySystem } from "./runtime";

const missions = [
  ...LISBON_STORY.map(({ mission }) => mission),
  ...LISBON_JOBS.map(({ mission }) => mission),
  ...createMissionBriefs().map(({ mission }) => mission),
];

function session() {
  return createGameplaySystem({ missions, now: () => new Date("2026-12-11T00:00:00Z") });
}

function frame(missionId: string, objective: MissionObjective): MissionFrame {
  const { requirement, destination } = missionRule(missionId, objective.id);
  const modes = new Set(["taxi", "tuktuk", "drive", "ferry", "tram"]);
  return {
    position: objective.position,
    heading: 0,
    mode: requirement && modes.has(requirement) ? (requirement as MissionFrame["mode"]) : "walk",
    destination,
    covering: requirement === "cover",
    sprinting: false,
    onDeck: missionId === "april-crossing",
  };
}

describe("Lisbon story playthroughs", () => {
  for (const { mission } of [...LISBON_STORY, ...LISBON_JOBS]) {
    it(`completes ${mission.title.en} and restores its checkpoints and reward`, () => {
      let game = session();
      expect(game.startById(mission.id)).toBe(true);
      for (const [index, objective] of mission.objectives.entries()) {
        const pose = frame(mission.id, objective);
        expect(game.snapshot.objective?.id).toBe(objective.id);
        const far = { ...pose, position: { ...pose.position, x: pose.position.x + 200 } };
        expect(updateStoryObjective(game, far).kind).toBe("none");
        const checkpoint = game.serializeSave();
        game = session();
        expect(game.load(checkpoint).ok).toBe(true);
        expect(game.snapshot.objectiveIndex).toBe(index);

        const rule = missionRule(mission.id, objective.id);
        if (rule.heightToleranceM !== undefined) {
          expect(updateStoryObjective(game, { ...pose, onDeck: false }).kind).toBe("none");
          expect(
            updateStoryObjective(game, { ...pose, position: { ...pose.position, y: 1 } }).kind,
          ).toBe("none");
        }
        if (rule.destination) {
          expect(updateStoryObjective(game, { ...pose, destination: "wrong-way" }).kind).toBe(
            "none",
          );
        }
        if (rule.requirement === "cover") {
          expect(updateStoryObjective(game, { ...pose, covering: false }).kind).toBe("none");
        }
        if (rule.requirement === "quiet") {
          expect(updateStoryObjective(game, { ...pose, sprinting: true }).kind).toBe("none");
        }
        if (objective.type === "escape") {
          game.reportCrime(0.5);
          expect(updateStoryObjective(game, pose).kind).toBe("none");
          game.step(30);
        }

        const transition = updateStoryObjective(game, pose);
        if (objective.type === "photograph") {
          expect(transition.kind).toBe("none");
          expect(game.takePhoto("wrong-subject").kind).toBe("none");
          expect(game.takePhoto(objective.targetId).kind).toMatch(/complete$/);
        } else expect(transition.kind).toMatch(/complete$/);
      }
      expect(game.snapshot.mission.status).toBe("completed");
      expect(game.snapshot.moneyEur).toBe(mission.rewardEur);
      const restored = session();
      expect(restored.load(game.serializeSave()).ok).toBe(true);
      expect(restored.snapshot.completedMissionIds).toEqual([mission.id]);
      expect(restored.snapshot.moneyEur).toBe(mission.rewardEur);
    });
  }

  it("fails an expired bridge gate and can replay from the last checkpoint", () => {
    const game = session();
    const bridge = LISBON_STORY.find(({ mission }) => mission.id === "april-crossing")!.mission;
    game.startById(bridge.id);
    updateStoryObjective(game, frame(bridge.id, bridge.objectives[0]!));
    const checkpoint = game.serializeSave();
    game.step(106);
    expect(game.snapshot.mission.status).toBe("failed");
    expect(game.load(checkpoint).ok).toBe(true);
    expect(game.snapshot.objectiveIndex).toBe(1);
    expect(game.snapshot.objectiveRemainingSeconds).toBe(105);
  });

  it("marks the southbound carriageway clear of the April Crossing median", () => {
    const alignment = bridgeAlignment();
    const gates = LISBON_STORY.find(({ mission }) => mission.id === "april-crossing")!.mission
      .objectives;
    expect(gates).toHaveLength(5);
    for (const { position } of gates) {
      const centre = alignment.points.reduce((best, p) =>
        Math.hypot(position.x - p.x, position.z - p.z) <
        Math.hypot(position.x - best.x, position.z - best.z)
          ? p
          : best,
      );
      const { normal } = alignment.frame(alignment.stations[alignment.points.indexOf(centre)]!);
      const right = (position.x - centre.x) * normal.x + (position.z - centre.z) * normal.z;
      expect(right).toBeGreaterThan(4.8);
      expect(right).toBeLessThan(6.3);
    }
  });

  it("requires a taxi on both legs and persists a collectible reward exactly once", () => {
    const game = session();
    game.startById("taxi-cais-chiado");
    const objective = game.currentObjective!;
    const start = frame("taxi-cais-chiado", objective);
    expect(updateStoryObjective(game, { ...start, mode: "drive" }).kind).toBe("none");
    expect(updateStoryObjective(game, start).kind).toBe("objective-complete");
    expect(updateStoryObjective(game, frame("taxi-cais-chiado", game.currentObjective!)).kind).toBe(
      "mission-complete",
    );
    expect(game.collect(AZULEJO_TILES[0].id, 20)).toBe(true);
    const restored = session();
    expect(restored.load(game.serializeSave()).ok).toBe(true);
    expect(restored.collect(AZULEJO_TILES[0].id, 20)).toBe(false);
    expect(restored.snapshot.collectibleIds).toEqual([AZULEJO_TILES[0].id]);
    expect(restored.snapshot.moneyEur).toBe(34);
  });

  it("has ten new R7 C11 missions with unique ids, rewards and bilingual text", () => {
    expect(LISBON_STORY).toHaveLength(16);
    expect(LISBON_JOBS).toHaveLength(8);
    const ids = missions.map(({ id }) => id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const { mission } of [...LISBON_STORY.slice(8), ...LISBON_JOBS]) {
      expect(mission.rewardEur).toBeGreaterThan(0);
      expect(mission.title["pt-PT"]).not.toBe(mission.title.en);
      for (const objective of mission.objectives)
        expect(objective.label["pt-PT"]).not.toBe(objective.label.en);
    }
    expect(AZULEJO_TILES).toHaveLength(8);
  });

  it("needs the rank vehicle on every leg of a fare", () => {
    expect(HIRE_RANKS.map(({ type }) => type).sort()).toEqual(["taxi", "tuktuk"]);
    for (const [id, mode] of [
      ["fare-rossio-cais", "taxi"],
      ["fare-tuktuk-graca", "tuktuk"],
    ] as const) {
      const game = session();
      game.startById(id);
      while (game.currentObjective) {
        const pose = frame(id, game.currentObjective);
        expect(pose.mode).toBe(mode);
        expect(updateStoryObjective(game, { ...pose, mode: "drive" }).kind).toBe("none");
        expect(updateStoryObjective(game, { ...pose, mode: "walk" }).kind).toBe("none");
        expect(updateStoryObjective(game, pose).kind).toMatch(/complete$/);
      }
      expect(game.snapshot.mission.status).toBe("completed");
    }
  });

  it("times out a slow Avenida sprint and keeps every completed job across a save", () => {
    const game = session();
    game.startById("race-avenida");
    const race = LISBON_JOBS.find(({ mission }) => mission.id === "race-avenida")!.mission;
    updateStoryObjective(game, frame(race.id, race.objectives[0]!));
    game.step(81);
    expect(game.snapshot.mission.status).toBe("failed");

    const done = session();
    for (const { mission } of LISBON_JOBS) {
      expect(done.startById(mission.id)).toBe(true);
      for (const objective of mission.objectives) {
        const pose = frame(mission.id, objective);
        if (objective.type === "photograph") {
          updateStoryObjective(done, pose);
          done.takePhoto(objective.targetId);
        } else updateStoryObjective(done, pose);
      }
      expect(done.snapshot.mission.status).toBe("completed");
    }
    const restored = session();
    expect(restored.load(done.serializeSave()).ok).toBe(true);
    expect([...restored.snapshot.completedMissionIds].sort()).toEqual(
      LISBON_JOBS.map(({ mission }) => mission.id).sort(),
    );
    expect(restored.snapshot.moneyEur).toBe(
      LISBON_JOBS.reduce((sum, { mission }) => sum + mission.rewardEur, 0),
    );
  });

  it("says what a marker is waiting for, and nothing once the player has it", () => {
    const at = (position: { x: number; y: number; z: number }, mode: MissionFrame["mode"]) => ({
      position,
      heading: 0,
      mode,
    });
    const far = { x: 9000, y: 0, z: 9000 };
    const missing = (
      id: string,
      index: number,
      mode: MissionFrame["mode"],
      here = true,
      wanted = 0,
    ) => {
      const { mission } = [...LISBON_STORY, ...LISBON_JOBS, ...createMissionBriefs()].find(
        ({ mission }) => mission.id === id,
      )!;
      const objective = mission.objectives[index]!;
      return missingRequirement(
        missionRule(id, objective.id),
        objective,
        at(here ? objective.position : far, mode),
        wanted,
      )?.en;
    };
    expect(missing("taxi-cais-chiado", 0, "drive", false)).toContain("taxi");
    expect(missing("taxi-cais-chiado", 0, "taxi")).toBeUndefined();
    expect(missing("fare-tuktuk-graca", 0, "walk", false)).toContain("tuk-tuk");
    expect(missing("race-monsanto-loop", 0, "walk")).toBe("come by car");
    expect(missing("race-monsanto-loop", 0, "walk", false)).toBeUndefined();
    expect(missing("quiet-delivery", 0, "walk")).toBe("take cover against a wall");
    expect(missing("the-open-ledger", 0, "drive")).toBe("continue on foot");
    expect(missing("chase-ponte-25-abril", 0, "drive", true, 2)).toBe("lose the police");
    expect(missing("chase-ponte-25-abril", 0, "drive")).toBeUndefined();
  });
});
