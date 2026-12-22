import type { RoadEdge, Vec2 } from "../../contracts";
import { isDrivableRoad } from "./model";
import type { TrafficDirection } from "./types";

/** A sharper turn than this is a U-turn, which cars cannot make in a street. */
const SHARPEST_TURN = 2.3;

interface Arc {
  readonly key: string;
  readonly entry: string;
  readonly exit: string;
  readonly bearingIn: number;
  readonly bearingOut: number;
  /** Ways on from here that do not end in a U-turn. */
  onward: number;
  readonly feeders: Arc[];
}

export function arcKey(edge: RoadEdge, direction: TrafficDirection): string {
  return `${edge.id}|${direction}`;
}

function bearing(from: Vec2, to: Vec2): number {
  return Math.atan2(-(to.x - from.x), -(to.z - from.z));
}

function turnBetween(a: number, b: number): number {
  return Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a)));
}

/** True when a car can drive from the end of one street into the next. */
export function canTurn(headingOut: number, headingIn: number): boolean {
  return turnBetween(headingOut, headingIn) <= SHARPEST_TURN;
}

/**
 * Directions of travel that can only end in a U-turn: cul-de-sacs, streets that
 * run into a one-way coming the other way, and everything that leads only there.
 */
export function findDeadEnds(edges: Iterable<RoadEdge>): ReadonlySet<string> {
  const arcs: Arc[] = [];
  const byEntry = new Map<string, Arc[]>();
  for (const edge of edges) {
    if (!isDrivableRoad(edge.class)) continue;
    const { points } = edge;
    const first = points[0];
    const last = points.at(-1);
    if (!first || !last || points.length < 2) continue;
    const add = (direction: TrafficDirection) => {
      const forward = direction === "forward";
      const arc: Arc = {
        key: arcKey(edge, direction),
        entry: forward ? edge.from : edge.to,
        exit: forward ? edge.to : edge.from,
        bearingIn: forward ? bearing(first, points[1]!) : bearing(last, points.at(-2)!),
        bearingOut: forward ? bearing(points.at(-2)!, last) : bearing(points[1]!, first),
        onward: 0,
        feeders: [],
      };
      arcs.push(arc);
      const leaving = byEntry.get(arc.entry);
      if (leaving) leaving.push(arc);
      else byEntry.set(arc.entry, [arc]);
    };
    if (edge.oneway !== "reverse") add("forward");
    if (edge.oneway !== "forward") add("reverse");
  }
  for (const arc of arcs) {
    for (const next of byEntry.get(arc.exit) ?? []) {
      if (!canTurn(arc.bearingOut, next.bearingIn)) continue;
      arc.onward += 1;
      next.feeders.push(arc);
    }
  }
  const dead = new Set<string>();
  const queue = arcs.filter(({ onward }) => onward === 0);
  for (let arc = queue.pop(); arc; arc = queue.pop()) {
    dead.add(arc.key);
    for (const feeder of arc.feeders) {
      feeder.onward -= 1;
      if (feeder.onward === 0) queue.push(feeder);
    }
  }
  return dead;
}
