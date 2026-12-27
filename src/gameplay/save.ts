import type { MissionState, Vec3 } from "../contracts";
import { CHARACTER_IDS, isCharacterId } from "../player/roster";
import type { WantedSave } from "./wanted";

/**
 * Versioned save data for the gameplay systems. The runtime produces this shape and the loader
 * validates it transactionally: a rejected save never mutates live state. Unknown top-level keys
 * are ignored so a newer build can add fields without breaking older ones.
 */

export const GAMEPLAY_SAVE_VERSION = 1;

/** One playable character's position and last vehicle. */
export interface CharacterSaveState {
  readonly id: string;
  readonly position: Vec3;
  readonly heading: number;
  readonly vehicleId: string | null;
  readonly inVehicle: boolean;
}

/** Per-character state stored alongside the mission save. */
export interface CharactersSave {
  readonly activeId: string;
  readonly characters: readonly CharacterSaveState[];
}

export interface GameplaySaveV1 {
  readonly schemaVersion: 1;
  readonly savedAt: string;
  readonly moneyEur: number;
  readonly health: number;
  readonly mission: MissionState;
  readonly objectiveRemainingSeconds: number | null;
  readonly completedMissionIds: readonly string[];
  readonly failedMissionIds: readonly string[];
  readonly wanted: WantedSave;
  readonly collectibleIds?: readonly string[];
  /**
   * Named numeric progress (R7 C10/C11): district notoriety (`heat:<district>`),
   * side-activity bests and counts. Keys up to 64 characters.
   */
  readonly stats?: Readonly<Record<string, number>>;
  /** Who is being played and where all three are. Saves from before switching omit it. */
  readonly characters?: CharactersSave;
}

export interface SaveParseResult {
  readonly ok: boolean;
  readonly value?: GameplaySaveV1;
  readonly errors: readonly string[];
  readonly warnings: readonly string[];
}

type Field = Record<string, unknown>;

function isRecord(value: unknown): value is Field {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function describe(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value;
}

function readString(
  record: Field,
  key: string,
  path: string,
  errors: string[],
): string | undefined {
  const value = record[key];
  if (typeof value !== "string" || value.length === 0) {
    errors.push(`${path} expected a non-empty string`);
    return undefined;
  }
  return value;
}

interface NumberBounds {
  readonly minimum?: number;
  readonly maximum?: number;
  readonly integer?: boolean;
}

function readNumber(
  record: Field,
  key: string,
  path: string,
  errors: string[],
  bounds: NumberBounds = {},
): number | undefined {
  const value = record[key];
  if (typeof value !== "number" || !Number.isFinite(value)) {
    errors.push(`${path} expected a finite number`);
    return undefined;
  }
  if (bounds.minimum !== undefined && value < bounds.minimum) {
    errors.push(`${path} expected a number >= ${bounds.minimum}`);
    return undefined;
  }
  if (bounds.maximum !== undefined && value > bounds.maximum) {
    errors.push(`${path} expected a number <= ${bounds.maximum}`);
    return undefined;
  }
  if (bounds.integer && !Number.isInteger(value)) {
    errors.push(`${path} expected an integer`);
    return undefined;
  }
  return value;
}

function parseMissionState(value: unknown, errors: string[]): MissionState | undefined {
  if (!isRecord(value)) {
    errors.push("$.mission expected an object");
    return undefined;
  }
  const status = value.status;
  if (status === "inactive") {
    return { status: "inactive" };
  }
  if (status === "active") {
    const missionId = readString(value, "missionId", "$.mission.missionId", errors);
    const objectiveIndex = readNumber(value, "objectiveIndex", "$.mission.objectiveIndex", errors, {
      minimum: 0,
      integer: true,
    });
    if (missionId === undefined || objectiveIndex === undefined) return undefined;
    return { status: "active", missionId, objectiveIndex };
  }
  if (status === "completed" || status === "failed") {
    const missionId = readString(value, "missionId", "$.mission.missionId", errors);
    if (missionId === undefined) return undefined;
    return { status, missionId };
  }
  errors.push('$.mission.status expected "inactive", "active", "completed" or "failed"');
  return undefined;
}

function parseIdList(
  value: unknown,
  path: string,
  errors: string[],
  warnings: string[],
): string[] | undefined {
  if (!Array.isArray(value)) {
    errors.push(`${path} expected an array of ids`);
    return undefined;
  }
  const ids: string[] = [];
  const seen = new Set<string>();
  value.forEach((entry, index) => {
    if (typeof entry !== "string" || entry.length === 0) {
      errors.push(`${path}[${index}] expected a non-empty string`);
      return;
    }
    if (seen.has(entry)) {
      warnings.push(`${path}[${index}] duplicate id "${entry}" ignored`);
      return;
    }
    seen.add(entry);
    ids.push(entry);
  });
  return ids;
}

function parseWanted(value: unknown, errors: string[]): WantedSave | undefined {
  if (!isRecord(value)) {
    errors.push("$.wanted expected an object");
    return undefined;
  }
  const heat = readNumber(value, "heat", "$.wanted.heat", errors, { minimum: 0, maximum: 1 });
  const secondsSinceCrime = readNumber(
    value,
    "secondsSinceCrime",
    "$.wanted.secondsSinceCrime",
    errors,
    { minimum: 0 },
  );
  const incidents = readNumber(value, "incidents", "$.wanted.incidents", errors, {
    minimum: 0,
    integer: true,
  });
  if (heat === undefined || secondsSinceCrime === undefined || incidents === undefined) {
    return undefined;
  }
  return { heat, secondsSinceCrime, incidents };
}

function parseVec3(value: unknown, path: string, errors: string[]): Vec3 | undefined {
  if (!isRecord(value)) {
    errors.push(`${path} expected an object`);
    return undefined;
  }
  const x = readNumber(value, "x", `${path}.x`, errors);
  const y = readNumber(value, "y", `${path}.y`, errors);
  const z = readNumber(value, "z", `${path}.z`, errors);
  if (x === undefined || y === undefined || z === undefined) return undefined;
  return { x, y, z };
}

export interface CharactersParseResult {
  readonly ok: boolean;
  readonly value?: CharactersSave;
  readonly errors: readonly string[];
  readonly warnings: readonly string[];
}

export function parseCharactersSave(value: unknown): CharactersParseResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!isRecord(value)) {
    return { ok: false, errors: ["$ expected an object"], warnings };
  }
  const activeId = value.activeId;
  if (!isCharacterId(activeId)) {
    errors.push(`$.activeId expected one of ${CHARACTER_IDS.join(", ")}`);
  }
  if (!Array.isArray(value.characters)) {
    errors.push("$.characters expected an array");
    return { ok: false, errors, warnings };
  }
  const characters: CharacterSaveState[] = [];
  const seen = new Set<string>();
  value.characters.forEach((entry, index) => {
    const path = `$.characters[${index}]`;
    if (!isRecord(entry)) {
      errors.push(`${path} expected an object`);
      return;
    }
    const id = entry.id;
    if (!isCharacterId(id)) {
      errors.push(`${path}.id expected one of ${CHARACTER_IDS.join(", ")}`);
      return;
    }
    if (seen.has(id)) {
      warnings.push(`${path}.id duplicate "${id}" ignored`);
      return;
    }
    seen.add(id);
    const position = parseVec3(entry.position, `${path}.position`, errors);
    const heading = readNumber(entry, "heading", `${path}.heading`, errors);
    let vehicleId: string | null = null;
    if (entry.vehicleId !== null && entry.vehicleId !== undefined) {
      if (typeof entry.vehicleId !== "string" || entry.vehicleId.length === 0) {
        errors.push(`${path}.vehicleId expected a non-empty string or null`);
      } else vehicleId = entry.vehicleId;
    }
    if (typeof entry.inVehicle !== "boolean") {
      errors.push(`${path}.inVehicle expected a boolean`);
    }
    if (position === undefined || heading === undefined || typeof entry.inVehicle !== "boolean") {
      return;
    }
    if (entry.inVehicle && vehicleId === null) {
      errors.push(`${path}.vehicleId expected a non-empty string when inVehicle is true`);
      return;
    }
    characters.push({ id, position, heading, vehicleId, inVehicle: entry.inVehicle });
  });
  if (isCharacterId(activeId) && !seen.has(activeId)) {
    errors.push(`$.activeId "${activeId}" is missing from $.characters`);
  }
  for (const id of CHARACTER_IDS) {
    if (!seen.has(id)) warnings.push(`$.characters is missing "${id}"`);
  }
  if (errors.length > 0 || !isCharacterId(activeId)) {
    return { ok: false, errors, warnings };
  }
  return {
    ok: true,
    value: { activeId, characters: Object.freeze(characters) },
    errors,
    warnings,
  };
}

/** Adds or replaces the character block in a serialized gameplay save. */
export function mergeCharactersIntoGameplaySave(
  text: string,
  characters: CharactersSave,
): string | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!isRecord(parsed)) return undefined;
  return JSON.stringify({ ...parsed, characters }, null, 2);
}

/** Reads the character block from a serialized gameplay save, if it has one. */
export function readCharactersFromGameplaySave(text: string): CharactersSave | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!isRecord(parsed) || parsed.characters === undefined) return undefined;
  const result = parseCharactersSave(parsed.characters);
  return result.ok ? result.value : undefined;
}

export function parseGameplaySave(value: unknown): SaveParseResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!isRecord(value)) {
    return { ok: false, errors: [`$ expected an object, received ${describe(value)}`], warnings };
  }
  if (value.schemaVersion !== GAMEPLAY_SAVE_VERSION) {
    return {
      ok: false,
      errors: [
        `$.schemaVersion expected ${GAMEPLAY_SAVE_VERSION}, received ${String(value.schemaVersion)}`,
      ],
      warnings,
    };
  }

  const savedAt = readString(value, "savedAt", "$.savedAt", errors);
  const moneyEur = readNumber(value, "moneyEur", "$.moneyEur", errors, { minimum: 0 });
  const health = readNumber(value, "health", "$.health", errors, { minimum: 0, maximum: 100 });
  const mission = parseMissionState(value.mission, errors);
  const completedMissionIds = parseIdList(
    value.completedMissionIds,
    "$.completedMissionIds",
    errors,
    warnings,
  );
  const failedMissionIds = parseIdList(
    value.failedMissionIds,
    "$.failedMissionIds",
    errors,
    warnings,
  );
  const wanted = parseWanted(value.wanted, errors);
  const collectibleIds =
    value.collectibleIds === undefined
      ? undefined
      : parseIdList(value.collectibleIds, "$.collectibleIds", errors, warnings);

  let stats: Record<string, number> | undefined;
  if (value.stats !== undefined) {
    if (typeof value.stats !== "object" || value.stats === null || Array.isArray(value.stats)) {
      errors.push("$.stats expected an object of finite numbers");
    } else {
      stats = {};
      for (const [key, entry] of Object.entries(value.stats as Record<string, unknown>)) {
        if (!key || key.length > 64 || typeof entry !== "number" || !Number.isFinite(entry)) {
          warnings.push(`$.stats.${key.slice(0, 64)} ignored: expected a finite number`);
          continue;
        }
        stats[key] = entry;
      }
    }
  }

  let characters: CharactersSave | undefined;
  if (value.characters !== undefined) {
    const parsedCharacters = parseCharactersSave(value.characters);
    if (!parsedCharacters.ok) {
      for (const error of parsedCharacters.errors) errors.push(`$.characters${error.slice(1)}`);
      for (const warning of parsedCharacters.warnings)
        warnings.push(`$.characters${warning.slice(1)}`);
    } else {
      characters = parsedCharacters.value;
      for (const warning of parsedCharacters.warnings)
        warnings.push(`$.characters${warning.slice(1)}`);
    }
  }

  let objectiveRemainingSeconds: number | null = null;
  const rawRemaining = value.objectiveRemainingSeconds;
  if (rawRemaining !== null && rawRemaining !== undefined) {
    if (typeof rawRemaining !== "number" || !Number.isFinite(rawRemaining) || rawRemaining < 0) {
      errors.push("$.objectiveRemainingSeconds expected a finite number >= 0 or null");
    } else {
      objectiveRemainingSeconds = rawRemaining;
    }
  } else if (rawRemaining === undefined) {
    errors.push("$.objectiveRemainingSeconds expected a finite number >= 0 or null");
  }

  if (mission && mission.status !== "active" && objectiveRemainingSeconds !== null) {
    warnings.push("$.objectiveRemainingSeconds ignored because no mission is active");
    objectiveRemainingSeconds = null;
  }

  if (
    completedMissionIds &&
    failedMissionIds &&
    completedMissionIds.some((id) => failedMissionIds.includes(id))
  ) {
    const keep = failedMissionIds.filter((id) => !completedMissionIds.includes(id));
    warnings.push("$.failedMissionIds entries already completed were ignored");
    failedMissionIds.splice(0, failedMissionIds.length, ...keep);
  }

  if (errors.length > 0) return { ok: false, errors, warnings };
  if (
    savedAt === undefined ||
    moneyEur === undefined ||
    health === undefined ||
    mission === undefined ||
    completedMissionIds === undefined ||
    failedMissionIds === undefined ||
    wanted === undefined
  ) {
    return { ok: false, errors: [...errors, "$ save is incomplete"], warnings };
  }

  return {
    ok: true,
    value: {
      schemaVersion: GAMEPLAY_SAVE_VERSION,
      savedAt,
      moneyEur,
      health,
      mission,
      objectiveRemainingSeconds,
      completedMissionIds: Object.freeze([...completedMissionIds]),
      failedMissionIds: Object.freeze([...failedMissionIds]),
      wanted,
      ...(collectibleIds ? { collectibleIds: Object.freeze(collectibleIds) } : {}),
      ...(stats && Object.keys(stats).length ? { stats: Object.freeze(stats) } : {}),
      ...(characters ? { characters } : {}),
    },
    errors,
    warnings,
  };
}

export function parseGameplaySaveFile(text: string): SaveParseResult {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    return {
      ok: false,
      errors: [`$ invalid JSON: ${error instanceof Error ? error.message : String(error)}`],
      warnings: [],
    };
  }
  return parseGameplaySave(value);
}

export function serializeGameplaySave(save: GameplaySaveV1): string {
  return JSON.stringify(save, null, 2);
}
