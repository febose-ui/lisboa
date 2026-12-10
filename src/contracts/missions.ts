import type { Vec3 } from "./coordinates";

export interface LocalizedText {
  readonly "pt-PT": string;
  readonly en: string;
}

export const MISSION_OBJECTIVE_TYPES = [
  "reach",
  "pickup",
  "deliver",
  "checkpoint",
  "escape",
  "photograph",
] as const;

export interface MissionObjective {
  readonly id: string;
  readonly type: (typeof MISSION_OBJECTIVE_TYPES)[number];
  readonly label: LocalizedText;
  readonly position: Vec3;
  readonly radiusM: number;
  readonly timeLimitSeconds?: number;
  readonly targetId?: string;
}

export interface Mission {
  readonly schemaVersion: 1;
  readonly id: string;
  readonly title: LocalizedText;
  readonly description: LocalizedText;
  readonly objectives: readonly MissionObjective[];
  readonly rewardEur: number;
}

export type MissionState =
  | { readonly status: "inactive" }
  | { readonly status: "active"; readonly missionId: string; readonly objectiveIndex: number }
  | { readonly status: "completed" | "failed"; readonly missionId: string };

export interface MissionSystem {
  readonly state: MissionState;
  start(mission: Mission): boolean;
  completeObjective(objectiveId: string): boolean;
  fail(): boolean;
}
