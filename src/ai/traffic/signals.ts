import type { RoadGraph, RoadJunction } from "../../contracts";
import { DEFAULT_SIGNAL_TIMING, type SignalTiming } from "./types";

export type SignalAspect = "green" | "amber" | "red";

interface LightAssignment {
  readonly junctionId: string;
  readonly index: number;
  readonly count: number;
}

export interface SignalPlan {
  /** Junction lookup by node, for right-of-way checks at approach nodes. */
  readonly junctionsByNode: ReadonlyMap<string, readonly RoadJunction[]>;
  /** Light ids sorted within each junction, so phases are stable across runs. */
  readonly junctionLights: ReadonlyMap<string, readonly string[]>;
  /** Light id -> its phase slot. */
  readonly assignments: ReadonlyMap<string, LightAssignment>;
  /** `nodeId|edgeId` -> lights controlling that approach. */
  readonly approaches: ReadonlyMap<string, readonly string[]>;
  readonly timing: SignalTiming;
}

function key(nodeId: string, edgeId: string): string {
  return `${nodeId}\u0000${edgeId}`;
}

/**
 * Indexes the serialized traffic lights. A junction that lists several lights gets
 * alternating phases; a junction with one light keeps that single approach green most
 * of the cycle because the metadata cannot express more phases.
 */
export function buildSignalPlan(
  graph: RoadGraph,
  timing: SignalTiming = DEFAULT_SIGNAL_TIMING,
): SignalPlan {
  const junctionLights = new Map<string, readonly string[]>();
  const assignments = new Map<string, LightAssignment>();
  const junctionsByNode = new Map<string, RoadJunction[]>();
  const approaches = new Map<string, string[]>();

  for (const junction of graph.junctions.values()) {
    for (const nodeId of junction.nodeIds) {
      const bucket = junctionsByNode.get(nodeId);
      if (bucket) bucket.push(junction);
      else junctionsByNode.set(nodeId, [junction]);
    }

    const ids = junction.trafficLightIds
      .filter((lightId) => graph.trafficLights.has(lightId))
      .slice()
      .sort();
    junctionLights.set(junction.id, ids);
    ids.forEach((lightId, index) => {
      assignments.set(lightId, { junctionId: junction.id, index, count: ids.length });
    });
  }

  for (const light of graph.trafficLights.values()) {
    for (const edgeId of light.controlledEdgeIds) {
      const approachKey = key(light.nodeId, edgeId);
      const bucket = approaches.get(approachKey);
      if (bucket) bucket.push(light.id);
      else approaches.set(approachKey, [light.id]);
    }
  }
  for (const [approachKey, ids] of approaches) {
    ids.sort();
    approaches.set(approachKey, ids);
  }

  return { junctionsByNode, junctionLights, assignments, approaches, timing };
}

export function junctionAt(plan: SignalPlan, nodeId: string): readonly RoadJunction[] {
  return plan.junctionsByNode.get(nodeId) ?? [];
}

export function isRoundaboutNode(plan: SignalPlan, nodeId: string): boolean {
  return junctionAt(plan, nodeId).some((junction) => junction.kind === "roundabout");
}

export function isSignalisedNode(plan: SignalPlan, nodeId: string): boolean {
  return junctionAt(plan, nodeId).some((junction) => junction.trafficLightIds.length > 0);
}

/** Aspect of a single light at a simulation time. */
export function signalAspect(
  plan: SignalPlan,
  lightId: string,
  elapsedSeconds: number,
): SignalAspect {
  const assignment = plan.assignments.get(lightId);
  if (!assignment) return "green";
  const { greenSeconds, amberSeconds, allRedSeconds } = plan.timing;
  const phase = Math.max(0.1, greenSeconds + amberSeconds + allRedSeconds);
  const cycle = phase * Math.max(1, assignment.count);
  const elapsed = Number.isFinite(elapsedSeconds) ? elapsedSeconds : 0;
  const local = (((elapsed % cycle) + cycle) % cycle) - assignment.index * phase;
  if (local < 0) return "red";
  if (local < greenSeconds) return "green";
  if (local < greenSeconds + amberSeconds) return "amber";
  return "red";
}

const SEVERITY: Readonly<Record<SignalAspect, number>> = { green: 0, amber: 1, red: 2 };

/**
 * Aspect that governs a vehicle entering `nodeId` from `edgeId`. Multiple lights on
 * the same approach resolve to the most restrictive aspect. No controlling light
 * means the approach is free.
 */
export function approachAspect(
  plan: SignalPlan,
  nodeId: string,
  edgeId: string,
  elapsedSeconds: number,
): SignalAspect {
  const lightIds = plan.approaches.get(key(nodeId, edgeId));
  if (!lightIds || lightIds.length === 0) return "green";
  let worst: SignalAspect = "green";
  for (const lightId of lightIds) {
    const aspect = signalAspect(plan, lightId, elapsedSeconds);
    if (SEVERITY[aspect] > SEVERITY[worst]) worst = aspect;
  }
  return worst;
}
