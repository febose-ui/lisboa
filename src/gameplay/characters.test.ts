import Ajv from "ajv";
import { describe, expect, it } from "vitest";
import saveSchema from "./gameplay-save.schema.json";
import { createCharacterRoster, type CharacterSpawn } from "./characters";
import {
  mergeCharactersIntoGameplaySave,
  parseCharactersSave,
  parseGameplaySave,
  readCharactersFromGameplaySave,
  type CharactersSave,
  type GameplaySaveV1,
} from "./save";

const validateSaveSchema = new Ajv({ allErrors: true }).compile(saveSchema);

const spawns: readonly CharacterSpawn[] = [
  { id: "rui", position: { x: 10, y: 0, z: 20 }, heading: 0.2 },
  { id: "amelia", position: { x: 14, y: 0, z: 22 }, heading: -0.4 },
  { id: "ines", position: { x: 6, y: 0, z: 22 }, heading: 1.1 },
];

const baseSave: GameplaySaveV1 = {
  schemaVersion: 1,
  savedAt: "2026-12-23T00:00:00.000Z",
  moneyEur: 25,
  health: 100,
  mission: { status: "inactive" },
  objectiveRemainingSeconds: null,
  completedMissionIds: [],
  failedMissionIds: [],
  wanted: { heat: 0, secondsSinceCrime: 0, incidents: 0 },
};

describe("character roster", () => {
  it("starts with the three characters at their own spawns and Rui active", () => {
    const roster = createCharacterRoster(spawns);
    expect(roster.activeId).toBe("rui");
    expect(roster.states.map((state) => state.id)).toEqual(["rui", "amelia", "ines"]);
    expect(roster.active.position).toEqual({ x: 10, y: 0, z: 20 });
    expect(roster.get("amelia")?.position).toEqual({ x: 14, y: 0, z: 22 });
    expect(roster.get("ines")?.heading).toBe(1.1);
  });

  it("tracks the active character's pose and last vehicle", () => {
    const roster = createCharacterRoster(spawns);
    roster.updateActive({ x: 12, y: 0.5, z: 24 }, 0.7, { id: "car-1", inVehicle: true });
    expect(roster.active.position).toEqual({ x: 12, y: 0.5, z: 24 });
    expect(roster.active.heading).toBe(0.7);
    expect(roster.active.vehicleId).toBe("car-1");
    expect(roster.active.inVehicle).toBe(true);
    roster.updateActive({ x: 13, y: 0, z: 25 }, 0.8, { id: null, inVehicle: false });
    expect(roster.active.vehicleId).toBe("car-1");
    expect(roster.active.inVehicle).toBe(false);
  });

  it("switches between characters and keeps each one's state", () => {
    const roster = createCharacterRoster(spawns);
    roster.updateActive({ x: 11, y: 0, z: 21 }, 0.3, { id: null, inVehicle: false });
    const result = roster.switchTo("amelia", { wantedLevel: 0 });
    expect(result).toMatchObject({ ok: true, from: "rui", to: "amelia" });
    expect(roster.activeId).toBe("amelia");
    expect(roster.get("rui")?.position).toEqual({ x: 11, y: 0, z: 21 });
    roster.updateActive({ x: 15, y: 0, z: 23 }, -0.2, { id: "tram-28", inVehicle: true });
    roster.switchTo("rui", { wantedLevel: 0 });
    expect(roster.activeId).toBe("rui");
    expect(roster.active.position).toEqual({ x: 11, y: 0, z: 21 });
    expect(roster.get("amelia")).toMatchObject({
      position: { x: 15, y: 0, z: 23 },
      vehicleId: "tram-28",
      inVehicle: true,
    });
  });

  it("seats one of them in a car: the last to take it keeps it", () => {
    const roster = createCharacterRoster(spawns);
    roster.updateActive({ x: 11, y: 0, z: 21 }, 0, { id: "car-1", inVehicle: true });
    roster.switchTo("amelia", { wantedLevel: 0 });
    roster.updateActive({ x: 15, y: 0, z: 23 }, 0, { id: "car-1", inVehicle: true });
    expect(roster.get("rui")).toMatchObject({ vehicleId: "car-1", inVehicle: false });
    const shared = roster.save();
    const restored = createCharacterRoster(spawns);
    restored.load({
      ...shared,
      characters: shared.characters.map((state) => ({
        ...state,
        vehicleId: "car-1",
        inVehicle: true,
      })),
    });
    expect(restored.states.map((state) => state.inVehicle)).toEqual([false, true, false]);
  });

  it("cycles in wheel order and wraps around", () => {
    const roster = createCharacterRoster(spawns);
    expect(roster.cycle({ wantedLevel: 0 }).to).toBe("amelia");
    expect(roster.cycle({ wantedLevel: 0 }).to).toBe("ines");
    expect(roster.cycle({ wantedLevel: 0 }).to).toBe("rui");
    expect(roster.cycle({ wantedLevel: 0 }, -1).to).toBe("ines");
  });

  it("blocks switching while wanted, busy, to the same character or unknown", () => {
    const roster = createCharacterRoster(spawns);
    expect(roster.switchTo("rui", { wantedLevel: 0 })).toMatchObject({
      ok: false,
      reason: "same",
    });
    expect(roster.switchTo("amelia", { wantedLevel: 0.2 })).toMatchObject({
      ok: false,
      reason: "wanted",
    });
    expect(roster.switchTo("amelia", { wantedLevel: 0, busy: true })).toMatchObject({
      ok: false,
      reason: "busy",
    });
    expect(roster.switchTo("amelia", { wantedLevel: 0, mission: true })).toMatchObject({
      ok: false,
      reason: "mission",
    });
    expect(roster.switchTo("nobody" as never, { wantedLevel: 0 })).toMatchObject({
      ok: false,
      reason: "unknown",
    });
    expect(roster.activeId).toBe("rui");
  });

  it("round-trips all character state through save and load", () => {
    const roster = createCharacterRoster(spawns);
    roster.updateActive({ x: 11, y: 0, z: 21 }, 0.3, { id: "car-1", inVehicle: true });
    roster.switchTo("amelia", { wantedLevel: 0 });
    roster.updateActive({ x: 15, y: 0, z: 23 }, -0.2, { id: null, inVehicle: false });
    const saved = roster.save();
    expect(saved.activeId).toBe("amelia");
    expect(saved.characters).toHaveLength(3);

    const restored = createCharacterRoster(spawns);
    const result = restored.load(saved);
    expect(result.ok).toBe(true);
    expect(restored.activeId).toBe("amelia");
    expect(restored.get("rui")).toMatchObject({
      position: { x: 11, y: 0, z: 21 },
      vehicleId: "car-1",
      inVehicle: true,
    });
    expect(restored.get("amelia")?.position).toEqual({ x: 15, y: 0, z: 23 });
    expect(restored.get("ines")?.position).toEqual({ x: 6, y: 0, z: 22 });
  });

  it("rejects malformed character saves without mutating live state", () => {
    const roster = createCharacterRoster(spawns);
    const before = roster.save();
    const result = roster.load({
      activeId: "amelia",
      characters: [{ id: "amelia", position: { x: 1, y: 0, z: 2 }, heading: 0 }],
    });
    expect(result.ok).toBe(false);
    expect(roster.save()).toEqual(before);
  });
});

describe("character save block", () => {
  it("parses a valid character block and warns about missing characters", () => {
    const roster = createCharacterRoster(spawns);
    const parsed = parseCharactersSave(roster.save());
    expect(parsed.ok).toBe(true);
    expect(parsed.value?.characters).toHaveLength(3);
    expect(parsed.warnings).toEqual([]);

    const partial = parseCharactersSave({
      activeId: "rui",
      characters: [
        {
          id: "rui",
          position: { x: 0, y: 0, z: 0 },
          heading: 0,
          vehicleId: null,
          inVehicle: false,
        },
      ],
    });
    expect(partial.ok).toBe(true);
    expect(partial.warnings.some((warning) => warning.includes("amelia"))).toBe(true);
  });

  it("rejects an active character that is not in the list", () => {
    const parsed = parseCharactersSave({
      activeId: "ines",
      characters: [
        {
          id: "rui",
          position: { x: 0, y: 0, z: 0 },
          heading: 0,
          vehicleId: null,
          inVehicle: false,
        },
      ],
    });
    expect(parsed.ok).toBe(false);
    expect(parsed.errors.some((error) => error.includes("activeId"))).toBe(true);
  });

  it("merges characters into a gameplay save and reads them back", () => {
    const roster = createCharacterRoster(spawns);
    const text = JSON.stringify(baseSave, null, 2);
    const merged = mergeCharactersIntoGameplaySave(text, roster.save());
    expect(merged).toBeDefined();
    const parsed = parseGameplaySave(JSON.parse(merged!));
    expect(parsed.ok).toBe(true);
    expect(parsed.value?.characters?.activeId).toBe("rui");
    expect(parsed.value?.moneyEur).toBe(25);
    expect(readCharactersFromGameplaySave(merged!)).toEqual(roster.save());
  });

  it("keeps old saves without characters valid and schema-checked", () => {
    expect(parseGameplaySave(baseSave).ok).toBe(true);
    expect(validateSaveSchema(baseSave)).toBe(true);
    const roster = createCharacterRoster(spawns);
    const withCharacters: GameplaySaveV1 = { ...baseSave, characters: roster.save() };
    expect(validateSaveSchema(withCharacters)).toBe(true);
    expect(parseGameplaySave(withCharacters).ok).toBe(true);
  });

  it("rejects a character marked in a vehicle without a vehicle id", () => {
    const parsed = parseCharactersSave({
      activeId: "rui",
      characters: [
        {
          id: "rui",
          position: { x: 0, y: 0, z: 0 },
          heading: 0,
          vehicleId: null,
          inVehicle: true,
        },
      ],
    });
    expect(parsed.ok).toBe(false);
    expect(parsed.errors.some((error) => error.includes("vehicleId"))).toBe(true);
    const roster = createCharacterRoster(spawns);
    const before = roster.save();
    const bad = {
      activeId: "rui",
      characters: [{ ...before.characters[0]!, vehicleId: null, inVehicle: true }],
    };
    expect(roster.load(bad).ok).toBe(false);
    expect(roster.save()).toEqual(before);
  });

  it("agrees with the published save schema on character and forward-compatible saves", () => {
    const entry = (id: string, extra: Record<string, unknown> = {}) => ({
      id,
      position: { x: 0, y: 0, z: 0 },
      heading: 0,
      vehicleId: null,
      inVehicle: false,
      ...extra,
    });
    const cases: ReadonlyArray<{ name: string; value: unknown; ok: boolean }> = [
      { name: "future top-level field", value: { ...baseSave, futureField: 1 }, ok: true },
      {
        name: "future wanted field",
        value: { ...baseSave, wanted: { ...baseSave.wanted, extra: 1 } },
        ok: true,
      },
      {
        name: "future character field",
        value: {
          ...baseSave,
          characters: { activeId: "rui", characters: [entry("rui", { extra: 1 })] },
        },
        ok: true,
      },
      {
        name: "active character missing",
        value: { ...baseSave, characters: { activeId: "ines", characters: [entry("rui")] } },
        ok: false,
      },
      {
        name: "unknown character id",
        value: {
          ...baseSave,
          characters: { activeId: "rui", characters: [entry("rui"), entry("bob")] },
        },
        ok: false,
      },
      {
        name: "in a vehicle without an id",
        value: {
          ...baseSave,
          characters: { activeId: "rui", characters: [entry("rui", { inVehicle: true })] },
        },
        ok: false,
      },
      {
        name: "empty character list",
        value: { ...baseSave, characters: { activeId: "rui", characters: [] } },
        ok: false,
      },
      {
        name: "complete roster",
        value: { ...baseSave, characters: createCharacterRoster(spawns).save() },
        ok: true,
      },
    ];
    for (const testCase of cases) {
      expect(parseGameplaySave(testCase.value).ok, testCase.name).toBe(testCase.ok);
      expect(validateSaveSchema(testCase.value), testCase.name).toBe(testCase.ok);
    }
  });

  it("rejects a malformed character block inside a gameplay save", () => {
    const bad: CharactersSave = {
      activeId: "rui",
      characters: [
        {
          id: "rui",
          position: { x: Number.NaN, y: 0, z: 0 },
          heading: 0,
          vehicleId: null,
          inVehicle: false,
        },
      ],
    };
    const parsed = parseGameplaySave({ ...baseSave, characters: bad });
    expect(parsed.ok).toBe(false);
    expect(parsed.errors.some((error) => error.startsWith("$.characters"))).toBe(true);
  });
});
