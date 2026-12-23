import type { LocalizedText, Mission, MissionObjective, Vec3 } from "../contracts";
import { geoToLocal } from "../world/geo";
import { polylinePath } from "../transit/lisbon/line-service";
import lines from "../transit/lisbon/lines.json";

/**
 * Building blocks for Lisbon missions: localized text, positions, stages with
 * their travel rules, and stops on the 28E.
 */

export type TravelMode = "walk" | "drive" | "taxi" | "tuktuk" | "tram" | "ferry" | "transit";
export type Requirement = TravelMode | "cover" | "quiet" | "escape";
export interface MissionFrame {
  readonly position: Vec3;
  readonly heading: number;
  readonly mode: TravelMode;
  readonly covering?: boolean;
  readonly sprinting?: boolean;
  readonly destination?: string;
  readonly onDeck?: boolean;
}

export interface StoryRule {
  readonly requirement?: Requirement;
  readonly alert?: number;
  readonly heightToleranceM?: number;
  readonly timeout?: number;
  readonly photoTarget?: string;
  readonly destination?: string;
}

export interface Stage {
  readonly objective: MissionObjective;
  readonly rule: StoryRule;
}

export function text(en: string, pt: string): LocalizedText {
  return { en, "pt-PT": pt };
}

export function ground(x: number, z: number): Vec3 {
  return { x, y: 0, z };
}

export function near(latitude: number, longitude: number): Vec3 {
  return { ...geoToLocal(latitude, longitude), y: 0 };
}

export function stage(
  id: string,
  type: MissionObjective["type"],
  position: Vec3,
  radiusM: number,
  label: LocalizedText,
  rule: StoryRule = {},
): Stage {
  const objective: MissionObjective = {
    id,
    type,
    position,
    radiusM,
    label,
    ...(rule.timeout ? { timeLimitSeconds: rule.timeout } : {}),
    ...(rule.photoTarget ? { targetId: rule.photoTarget } : {}),
  };
  return { objective, rule };
}

export function chapter(
  id: string,
  title: LocalizedText,
  description: LocalizedText,
  rewardEur: number,
  stages: readonly Stage[],
) {
  const mission: Mission = {
    schemaVersion: 1,
    id,
    title,
    description,
    rewardEur,
    objectives: stages.map(({ objective }) => objective),
  };
  return { mission, rules: new Map(stages.map(({ objective, rule }) => [objective.id, rule])) };
}

export const tram = polylinePath(lines.tram28.points);
export function tramStop(id: string) {
  const station = lines.tram28.stations.find((candidate) => candidate.id === id);
  if (!station) throw new Error(`Missing 28E mission stop ${id}`);
  const point = tram.at(station.distance);
  return ground(point.x, point.z);
}

/** A 28E stop by id, taking the first one past `after` metres along the line. */
export function tramStopAfter(id: string, after: number) {
  const station = lines.tram28.stations.find(
    (candidate) => candidate.id === id && candidate.distance > after,
  );
  if (!station) throw new Error(`Missing 28E mission stop ${id} after ${after} m`);
  const point = tram.at(station.distance);
  return ground(point.x, point.z);
}

/** A miradouro's mapped viewpoint. */
export function miradouro(id: string) {
  const view = lines.miradouros.find((candidate) => candidate.id === id);
  if (!view) throw new Error(`Missing miradouro ${id}`);
  return ground(view.x, view.z);
}
