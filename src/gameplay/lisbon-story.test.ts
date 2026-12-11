import { describe, expect, it } from "vitest";
import type { MissionObjective } from "../contracts";
import { createMissionBriefs } from "./fixtures";
import {
  AZULEJO_TILES,
  LISBON_STORY,
  missionRule,
  type MissionFrame,
  updateStoryObjective,
} from "./lisbon-story";
import { createGameplaySystem } from "./runtime";

const missions = [
  ...LISBON_STORY.map(({ mission }) => mission),
  ...createMissionBriefs().map(({ mission }) => mission),
];

function session() {
  return createGameplaySystem({ missions, now: () => new Date("2026-12-11T00:00:00Z") });
}

function frame(missionId: string, objective: MissionObjective): MissionFrame {
  const { requirement, destination } = missionRule(missionId, objective.id);
  const modes = new Set(["taxi", "drive", "ferry", "tram"]);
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
  for (const { mission } of LISBON_STORY) {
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
});
