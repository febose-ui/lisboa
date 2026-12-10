import { MISSION_OBJECTIVE_TYPES } from "../contracts";
import type { Mission } from "../contracts";

/**
 * Runtime validation for the published mission JSON Schema (`src/contracts/mission.schema.json`,
 * `urn:lisboa:mission:v1`). The contract schema is the source of truth; `missions.test.ts` compiles
 * that schema with Ajv and checks this validator accepts and rejects the same fixtures.
 */

export const MISSION_SCHEMA_VERSION = 1;

export interface MissionValidationError {
  readonly path: string;
  readonly message: string;
}

export class MissionDataError extends Error {
  readonly errors: readonly MissionValidationError[];

  constructor(errors: readonly MissionValidationError[]) {
    super(
      `Invalid mission data: ${errors.map((error) => `${error.path} ${error.message}`).join("; ")}`,
    );
    this.name = "MissionDataError";
    this.errors = errors;
  }
}

type Field = Record<string, unknown>;

const MISSION_KEYS = [
  "schemaVersion",
  "id",
  "title",
  "description",
  "objectives",
  "rewardEur",
] as const;
const OBJECTIVE_KEYS = [
  "id",
  "type",
  "label",
  "position",
  "radiusM",
  "timeLimitSeconds",
  "targetId",
] as const;
const LOCALIZED_KEYS = ["pt-PT", "en"] as const;
const POSITION_KEYS = ["x", "y", "z"] as const;

function isRecord(value: unknown): value is Field {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function describe(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value;
}

function requireObject(
  value: unknown,
  path: string,
  errors: MissionValidationError[],
): Field | undefined {
  if (!isRecord(value)) {
    errors.push({ path, message: `expected an object, received ${describe(value)}` });
    return undefined;
  }
  return value;
}

function checkKeys(
  record: Field,
  allowed: readonly string[],
  path: string,
  errors: MissionValidationError[],
) {
  for (const key of Object.keys(record)) {
    if (!allowed.includes(key)) {
      errors.push({ path: `${path}.${key}`, message: "unknown property" });
    }
  }
}

function requireString(
  record: Field,
  key: string,
  path: string,
  errors: MissionValidationError[],
): string | undefined {
  const value = record[key];
  if (typeof value !== "string" || value.length === 0) {
    errors.push({ path: `${path}.${key}`, message: "expected a non-empty string" });
    return undefined;
  }
  return value;
}

function validateFinite(
  record: Field,
  key: string,
  path: string,
  errors: MissionValidationError[],
  bounds: { readonly exclusiveMinimum?: number; readonly minimum?: number } = {},
) {
  const value = record[key];
  if (typeof value !== "number" || !Number.isFinite(value)) {
    errors.push({ path: `${path}.${key}`, message: "expected a finite number" });
    return;
  }
  if (bounds.exclusiveMinimum !== undefined && value <= bounds.exclusiveMinimum) {
    errors.push({
      path: `${path}.${key}`,
      message: `expected a number greater than ${bounds.exclusiveMinimum}`,
    });
  }
  if (bounds.minimum !== undefined && value < bounds.minimum) {
    errors.push({
      path: `${path}.${key}`,
      message: `expected a number greater than or equal to ${bounds.minimum}`,
    });
  }
}

function validateLocalized(value: unknown, path: string, errors: MissionValidationError[]) {
  const record = requireObject(value, path, errors);
  if (!record) return;
  checkKeys(record, LOCALIZED_KEYS, path, errors);
  for (const key of LOCALIZED_KEYS) {
    requireString(record, key, path, errors);
  }
}

function validatePosition(value: unknown, path: string, errors: MissionValidationError[]) {
  const record = requireObject(value, path, errors);
  if (!record) return;
  checkKeys(record, POSITION_KEYS, path, errors);
  for (const axis of POSITION_KEYS) {
    validateFinite(record, axis, path, errors);
  }
}

function validateObjective(value: unknown, path: string, errors: MissionValidationError[]) {
  const record = requireObject(value, path, errors);
  if (!record) return;
  checkKeys(record, OBJECTIVE_KEYS, path, errors);
  requireString(record, "id", path, errors);

  const type = record.type;
  if (typeof type !== "string" || !(MISSION_OBJECTIVE_TYPES as readonly string[]).includes(type)) {
    errors.push({
      path: `${path}.type`,
      message: `expected one of ${MISSION_OBJECTIVE_TYPES.join(", ")}`,
    });
  }

  validateLocalized(record.label, `${path}.label`, errors);
  validatePosition(record.position, `${path}.position`, errors);
  validateFinite(record, "radiusM", path, errors, { exclusiveMinimum: 0 });

  if (record.timeLimitSeconds !== undefined) {
    validateFinite(record, "timeLimitSeconds", path, errors, { exclusiveMinimum: 0 });
  }
  if (record.targetId !== undefined) {
    requireString(record, "targetId", path, errors);
  }
}

export function validateMission(value: unknown): MissionValidationError[] {
  const errors: MissionValidationError[] = [];
  const record = requireObject(value, "$", errors);
  if (!record) return errors;

  checkKeys(record, MISSION_KEYS, "$", errors);

  if (record.schemaVersion !== MISSION_SCHEMA_VERSION) {
    errors.push({
      path: "$.schemaVersion",
      message: `expected ${MISSION_SCHEMA_VERSION}`,
    });
  }
  requireString(record, "id", "$", errors);
  validateLocalized(record.title, "$.title", errors);
  validateLocalized(record.description, "$.description", errors);
  validateFinite(record, "rewardEur", "$", errors, { minimum: 0 });

  const objectives = record.objectives;
  if (!Array.isArray(objectives)) {
    errors.push({ path: "$.objectives", message: "expected an array" });
    return errors;
  }
  if (objectives.length === 0) {
    errors.push({ path: "$.objectives", message: "expected at least one objective" });
    return errors;
  }

  const ids = new Set<string>();
  objectives.forEach((objective, index) => {
    const path = `$.objectives[${index}]`;
    validateObjective(objective, path, errors);
    if (isRecord(objective) && typeof objective.id === "string" && objective.id.length > 0) {
      if (ids.has(objective.id)) {
        errors.push({ path: `${path}.id`, message: `duplicate objective id "${objective.id}"` });
      }
      ids.add(objective.id);
    }
  });

  return errors;
}

function remapPath(path: string, prefix: string): string {
  return path === "$" ? prefix : `${prefix}${path.slice(1)}`;
}

export function validateMissionSet(value: unknown): MissionValidationError[] {
  if (!Array.isArray(value)) {
    return [{ path: "$", message: `expected an array of missions, received ${describe(value)}` }];
  }

  const errors: MissionValidationError[] = [];
  const ids = new Set<string>();
  value.forEach((entry, index) => {
    const prefix = `$[${index}]`;
    const entryErrors = validateMission(entry);
    errors.push(
      ...entryErrors.map((error) => ({
        path: remapPath(error.path, prefix),
        message: error.message,
      })),
    );
    if (entryErrors.length > 0) return;
    const mission = entry as Mission;
    if (ids.has(mission.id)) {
      errors.push({ path: `${prefix}.id`, message: `duplicate mission id "${mission.id}"` });
      return;
    }
    ids.add(mission.id);
  });

  return errors;
}

export function parseMission(value: unknown): Mission {
  const errors = validateMission(value);
  if (errors.length > 0) throw new MissionDataError(errors);
  return value as Mission;
}

export function parseMissionFile(text: string): Mission {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    throw new MissionDataError([
      {
        path: "$",
        message: `invalid JSON: ${error instanceof Error ? error.message : String(error)}`,
      },
    ]);
  }
  return parseMission(value);
}

export function parseMissionSet(value: unknown): readonly Mission[] {
  const errors = validateMissionSet(value);
  if (errors.length > 0) throw new MissionDataError(errors);
  return Object.freeze([...(value as Mission[])]);
}

export function parseMissionSetFile(text: string): readonly Mission[] {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    throw new MissionDataError([
      {
        path: "$",
        message: `invalid JSON: ${error instanceof Error ? error.message : String(error)}`,
      },
    ]);
  }
  return parseMissionSet(value);
}
