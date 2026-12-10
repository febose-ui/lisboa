import Ajv from "ajv";
import { describe, expect, it } from "vitest";
import type { Mission, MissionObjective } from "../contracts";
import missionSchema from "../contracts/mission.schema.json";
import {
  MissionDataError,
  parseMission,
  parseMissionFile,
  parseMissionSet,
  parseMissionSetFile,
  validateMission,
  validateMissionSet,
} from "./missions";
import { createMissionBriefs } from "./fixtures";

const validateSchema = new Ajv({ allErrors: true, strictNumbers: true }).compile(missionSchema);
const fixtureMissions = createMissionBriefs().map((brief) => brief.mission);
const fixtureMission = fixtureMissions[0]!;

function schemaAccepts(value: unknown): boolean {
  return validateSchema(value) === true;
}

function withFirstObjective(
  mission: Mission,
  change: (objective: Record<string, unknown>) => Record<string, unknown>,
): Mission {
  const objectives = mission.objectives.map((objective, index) =>
    index === 0 ? change({ ...objective }) : { ...objective },
  );
  return { ...mission, objectives: objectives as unknown as MissionObjective[] };
}

describe("mission validation", () => {
  it("validates every fixture mission with both the runtime and the published schema", () => {
    expect(fixtureMissions).toHaveLength(5);
    for (const mission of fixtureMissions) {
      expect(validateMission(mission), mission.id).toEqual([]);
      expect(schemaAccepts(mission), mission.id).toBe(true);
      expect(parseMission(mission)).toBe(mission);
    }
  });

  it("rejects malformed missions that violate the published schema", () => {
    const cases: ReadonlyArray<{ name: string; value: unknown }> = [
      { name: "not an object", value: null },
      { name: "schema version", value: { ...fixtureMission, schemaVersion: 2 } },
      { name: "missing id", value: { ...fixtureMission, id: "" } },
      { name: "unknown top-level property", value: { ...fixtureMission, extra: true } },
      {
        name: "missing pt-PT title",
        value: { ...fixtureMission, title: { en: "Taxi" } },
      },
      {
        name: "extra localized key",
        value: { ...fixtureMission, title: { "pt-PT": "Táxi", en: "Taxi", fr: "Taxi" } },
      },
      { name: "empty objectives", value: { ...fixtureMission, objectives: [] } },
      { name: "negative reward", value: { ...fixtureMission, rewardEur: -1 } },
      {
        name: "zero radius",
        value: withFirstObjective(fixtureMission, (o) => ({ ...o, radiusM: 0 })),
      },
      {
        name: "unknown objective type",
        value: withFirstObjective(fixtureMission, (o) => ({ ...o, type: "teleport" })),
      },
      {
        name: "non-finite position",
        value: withFirstObjective(fixtureMission, (o) => ({
          ...o,
          position: { x: Number.POSITIVE_INFINITY, y: 0, z: 0 },
        })),
      },
      {
        name: "zero time limit",
        value: withFirstObjective(fixtureMission, (o) => ({ ...o, timeLimitSeconds: 0 })),
      },
      {
        name: "unknown objective property",
        value: withFirstObjective(fixtureMission, (o) => ({ ...o, extra: 1 })),
      },
    ];

    for (const testCase of cases) {
      expect(validateMission(testCase.value).length, testCase.name).toBeGreaterThan(0);
      expect(schemaAccepts(testCase.value), testCase.name).toBe(false);
      expect(() => parseMission(testCase.value), testCase.name).toThrow(MissionDataError);
    }
  });

  it("adds runtime-only rules the schema cannot express", () => {
    const duplicateObjectives: Mission = {
      ...fixtureMission,
      objectives: [
        fixtureMission.objectives[0]!,
        { ...fixtureMission.objectives[1]!, id: fixtureMission.objectives[0]!.id },
      ],
    };
    // The published schema accepts duplicate ids; ordered objective lookup requires uniqueness.
    expect(schemaAccepts(duplicateObjectives)).toBe(true);
    expect(validateMission(duplicateObjectives)).toContainEqual({
      path: "$.objectives[1].id",
      message: `duplicate objective id "${fixtureMission.objectives[0]!.id}"`,
    });

    expect(validateMissionSet(fixtureMissions)).toEqual([]);
    const duplicateMissions = validateMissionSet([fixtureMission, fixtureMission]);
    expect(duplicateMissions).toContainEqual({
      path: "$[1].id",
      message: `duplicate mission id "${fixtureMission.id}"`,
    });
    expect(validateMissionSet({})).toContainEqual({
      path: "$",
      message: "expected an array of missions, received object",
    });
  });

  it("parses mission files and reports JSON syntax errors with a path", () => {
    expect(parseMissionFile(JSON.stringify(fixtureMission))).toEqual(fixtureMission);
    expect(() => parseMissionFile("{")).toThrow(MissionDataError);
    try {
      parseMissionFile("{");
    } catch (error) {
      expect(error).toBeInstanceOf(MissionDataError);
      expect((error as MissionDataError).errors[0]?.path).toBe("$");
      expect((error as MissionDataError).errors[0]?.message).toContain("invalid JSON");
    }

    const parsed = parseMissionSetFile(JSON.stringify(fixtureMissions));
    expect(parsed).toHaveLength(5);
    expect(Object.isFrozen(parsed)).toBe(true);
    expect(() => parseMissionSet([{ id: "broken" }])).toThrow(MissionDataError);
  });
});
