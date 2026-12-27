import Ajv from "ajv";
import { describe, expect, it } from "vitest";
import { createCharacterRoster } from "./characters";
import { createMissionBriefs } from "./fixtures";
import saveSchema from "./gameplay-save.schema.json";
import { LISBON_JOBS } from "./lisbon-jobs";
import { LISBON_STORY } from "./lisbon-story";
import { resolveStory } from "./low-tide";
import { createMissionSession } from "./mission-session";
import { createGameplaySystem } from "./runtime";
import { readCharactersFromGameplaySave } from "./save";

/** Written by the game on GitHub `main` (326bb10), before the two lines were joined. */
const MAIN_SAVE = {
  schemaVersion: 1,
  savedAt: "2026-12-20T10:00:00.000Z",
  moneyEur: 72.5,
  health: 80,
  mission: { status: "active", missionId: "taxi-cais-chiado", objectiveIndex: 1 },
  objectiveRemainingSeconds: 297,
  completedMissionIds: ["photo-tour-belem"],
  failedMissionIds: ["race-monsanto-loop"],
  wanted: { heat: 0.12, secondsSinceCrime: 3, incidents: 1 },
  characters: {
    activeId: "rui",
    characters: [
      {
        id: "rui",
        position: { x: -650.2, y: 6.1, z: 60.7 },
        heading: 1.2,
        vehicleId: "prototype-car",
        inVehicle: true,
      },
      {
        id: "amelia",
        position: { x: 504.4, y: 77, z: -533.4 },
        heading: 0,
        vehicleId: null,
        inVehicle: false,
      },
      {
        id: "ines",
        position: { x: 228.4, y: 40, z: -744.3 },
        heading: 0,
        vehicleId: null,
        inVehicle: false,
      },
    ],
  },
};
const briefs = createMissionBriefs().map(({ mission }) => mission);
const missions = [
  ...LISBON_STORY.map(({ mission }) => mission),
  ...LISBON_JOBS.map(({ mission }) => mission),
  ...briefs,
];

describe("saves from GitHub main", () => {
  it("brings over the wallet, history, search and all three characters", () => {
    const system = createGameplaySystem({ missions, resolveMission: resolveStory });
    const text = JSON.stringify(MAIN_SAVE);
    expect(system.load(text)).toEqual({ ok: true, errors: [], warnings: [] });
    expect(system.snapshot).toMatchObject({
      moneyEur: 72.5,
      health: 80,
      completedMissionIds: ["photo-tour-belem"],
      failedMissionIds: ["race-monsanto-loop"],
      collectibleIds: [],
      wanted: { level: 1, incidents: 1 },
    });
    const roster = createCharacterRoster([]);
    expect(roster.load(readCharactersFromGameplaySave(text)).ok).toBe(true);
    expect(roster.save()).toEqual(MAIN_SAVE.characters);
    expect(new Ajv().validate(saveSchema, system.save())).toBe(true);
  });

  for (const mission of briefs)
    it(`resumes ${mission.id} at any of its stages and finishes it`, () => {
      for (const [index, objective] of mission.objectives.entries()) {
        const system = createGameplaySystem({ missions, resolveMission: resolveStory });
        const session = createMissionSession(system);
        const loaded = system.load({
          ...MAIN_SAVE,
          completedMissionIds: [],
          mission: { status: "active", missionId: mission.id, objectiveIndex: index },
          objectiveRemainingSeconds: objective.timeLimitSeconds ?? null,
        });
        expect(loaded).toEqual({ ok: true, errors: [], warnings: [] });
        session.loaded();
        session.enter({ position: { x: 0, y: 0, z: 0 }, heading: 0, mode: "walk" });
        expect(system.wanted.heat).toBe(0.12);
        expect(system.currentObjective).toEqual(objective);
        while (system.currentObjective) system.completeObjective(system.currentObjective.id);
        expect(system.snapshot.completedMissionIds).toEqual([mission.id]);
        expect(system.snapshot.moneyEur).toBe(72.5 + mission.rewardEur);
      }
    });
});
