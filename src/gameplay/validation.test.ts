import Ajv from "ajv";
import proj4 from "proj4";
import { describe, expect, it } from "vitest";
import type { Mission, MissionObjective } from "../contracts";
import { CRS, GEOGRAPHIC_BOUNDS, ORIGIN_UTM } from "../contracts";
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
import {
  BRIDGE_CHASE_MISSION_ID,
  DELIVERY_MISSION_ID,
  FIXTURE_ALTITUDE_Y,
  MONSANTO_RACE_MISSION_ID,
  PHOTO_TOUR_MISSION_ID,
  TAXI_MISSION_ID,
  createMissionBriefs,
  createPlaythroughEvents,
  findMissionBrief,
} from "./fixtures";
import { createGameplaySystem } from "./runtime";

const validateSchema = new Ajv({ allErrors: true, strictNumbers: true }).compile(missionSchema);
const briefs = createMissionBriefs();
const fixtureMissions = briefs.map((brief) => brief.mission);
const fixtureMission = fixtureMissions[0]!;
const TOLERANCE_M = 0.02;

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

function project(latitude: number, longitude: number): { x: number; z: number } {
  proj4.defs(CRS, "+proj=utm +zone=29 +datum=WGS84 +units=m +no_defs");
  const [easting, northing] = proj4("EPSG:4326", CRS, [longitude, latitude]);
  return { x: easting - ORIGIN_UTM.easting, z: ORIGIN_UTM.northing - northing };
}

function playBrief(missionId: string) {
  const brief = findMissionBrief(missionId)!;
  const system = createGameplaySystem();
  expect(system.start(brief.mission)).toBe(true);
  const transitions = createPlaythroughEvents(brief.mission)
    .map((event) => system.applyEvent(event).transition)
    .filter((transition) => transition.kind !== "none");
  return { system, transitions, brief };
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

describe("mission briefs", () => {
  it("ships the five original W12 missions as valid contract data", () => {
    expect(briefs.map((brief) => brief.mission.id)).toEqual([
      TAXI_MISSION_ID,
      DELIVERY_MISSION_ID,
      MONSANTO_RACE_MISSION_ID,
      BRIDGE_CHASE_MISSION_ID,
      PHOTO_TOUR_MISSION_ID,
    ]);
    for (const brief of briefs) {
      expect(validateMission(brief.mission), brief.mission.id).toEqual([]);
      expect(schemaAccepts(brief.mission), brief.mission.id).toBe(true);
      expect(brief.integration).toBe("pending-real-map");
      expect(brief.notes.length).toBeGreaterThan(20);
      expect(brief.mission.objectives.every((objective) => objective.position.y === 0)).toBe(true);
    }
    expect(FIXTURE_ALTITUDE_Y).toBe(0);
  });

  it("projects every anchor into the shared UTM 29N frame within 2 cm", () => {
    for (const brief of briefs) {
      for (const objective of brief.mission.objectives) {
        const anchor = brief.anchors[objective.id];
        expect(anchor, `${brief.mission.id}/${objective.id} anchor`).toBeDefined();
        const projected = project(anchor!.latitude, anchor!.longitude);
        expect(projected.x, `${brief.mission.id}/${objective.id} x`).toBeCloseTo(
          objective.position.x,
          1,
        );
        expect(projected.z, `${brief.mission.id}/${objective.id} z`).toBeCloseTo(
          objective.position.z,
          1,
        );
        expect(
          Math.abs(projected.x - objective.position.x),
          `${brief.mission.id}/${objective.id} x tolerance`,
        ).toBeLessThanOrEqual(TOLERANCE_M);
        expect(
          Math.abs(projected.z - objective.position.z),
          `${brief.mission.id}/${objective.id} z tolerance`,
        ).toBeLessThanOrEqual(TOLERANCE_M);
      }
    }
  });

  it("keeps every provisional objective inside the contract geographic bounds", () => {
    const southWest = project(GEOGRAPHIC_BOUNDS.south, GEOGRAPHIC_BOUNDS.west);
    const northEast = project(GEOGRAPHIC_BOUNDS.north, GEOGRAPHIC_BOUNDS.east);
    const minX = Math.min(southWest.x, northEast.x);
    const maxX = Math.max(southWest.x, northEast.x);
    const minZ = Math.min(southWest.z, northEast.z);
    const maxZ = Math.max(southWest.z, northEast.z);

    for (const brief of briefs) {
      for (const objective of brief.mission.objectives) {
        const { x, z } = objective.position;
        expect(x, `${brief.mission.id}/${objective.id} x`).toBeGreaterThanOrEqual(minX);
        expect(x, `${brief.mission.id}/${objective.id} x`).toBeLessThanOrEqual(maxX);
        expect(z, `${brief.mission.id}/${objective.id} z`).toBeGreaterThanOrEqual(minZ);
        expect(z, `${brief.mission.id}/${objective.id} z`).toBeLessThanOrEqual(maxZ);
      }
    }
  });

  it("verifies the taxi fare end to end in objective order", () => {
    const { system, transitions, brief } = playBrief(TAXI_MISSION_ID);
    expect(brief.mission.objectives.map((objective) => objective.type)).toEqual([
      "pickup",
      "deliver",
    ]);
    expect(transitions[0]).toMatchObject({
      kind: "objective-complete",
      objectiveId: "pickup-cais-sodre",
      objectiveIndex: 0,
    });
    const final = transitions.at(-1);
    expect(final).toMatchObject({
      kind: "mission-complete",
      missionId: TAXI_MISSION_ID,
      rewardGranted: true,
    });
    expect(system.state).toEqual({ status: "completed", missionId: TAXI_MISSION_ID });
    expect(system.snapshot.moneyEur).toBe(14);
  });

  it("verifies the Alfragide to Baixa delivery through its ordered checkpoint", () => {
    const { system, transitions, brief } = playBrief(DELIVERY_MISSION_ID);
    expect(brief.mission.objectives.map((objective) => objective.type)).toEqual([
      "pickup",
      "checkpoint",
      "deliver",
    ]);
    expect(brief.mission.objectives.map((objective) => objective.id)).toEqual([
      "collect-alfragide",
      "checkpoint-marques",
      "deliver-baixa",
    ]);
    expect(transitions.at(-1)).toMatchObject({
      kind: "mission-complete",
      missionId: DELIVERY_MISSION_ID,
      rewardEur: 85,
    });
    expect(system.state).toEqual({ status: "completed", missionId: DELIVERY_MISSION_ID });
  });

  it("completes the remaining briefs deterministically", () => {
    for (const missionId of [
      MONSANTO_RACE_MISSION_ID,
      BRIDGE_CHASE_MISSION_ID,
      PHOTO_TOUR_MISSION_ID,
    ]) {
      const { system } = playBrief(missionId);
      expect(system.state).toEqual({ status: "completed", missionId });
    }
  });
});
