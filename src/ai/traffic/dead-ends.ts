import type { RoadEdge, RoadGraph } from "../../contracts";
import { isDrivableRoad, wrapAngle } from "./model";
import type { TrafficDirection, TrafficSystemOptions } from "./types";

/** A sharper turn than this is a U-turn, which cars cannot make in a street. */
export const SHARPEST_TURN = 1.9;

interface Arc {
  readonly key: string;
  readonly edge: RoadEdge;
  readonly entry: string;
  readonly exit: string;
  readonly headingIn: number;
  readonly headingOut: number;
}

interface Link {
  readonly edge: RoadEdge;
  /** The street is driven from its `from` node when the chain is followed. */
  readonly along: boolean;
}

export function arcKey(edge: RoadEdge, direction: TrafficDirection): string {
  return `${edge.id}|${direction}`;
}

/** Both directions of these streets run down the same line, so two cars cannot pass. */
function isSharedLane(edge: RoadEdge): boolean {
  return edge.oneway === "both" && edge.lanes <= 1;
}

function arcsOf(edges: Iterable<RoadEdge>): Arc[] {
  const arcs: Arc[] = [];
  for (const edge of edges) {
    const { points } = edge;
    if (!isDrivableRoad(edge.class) || points.length < 2) continue;
    const heading = (from: number, to: number) => {
      const a = points.at(from)!;
      const b = points.at(to)!;
      return Math.atan2(a.x - b.x, a.z - b.z);
    };
    if (edge.oneway !== "reverse")
      arcs.push({
        key: arcKey(edge, "forward"),
        edge,
        entry: edge.from,
        exit: edge.to,
        headingIn: heading(0, 1),
        headingOut: heading(-2, -1),
      });
    if (edge.oneway !== "forward")
      arcs.push({
        key: arcKey(edge, "reverse"),
        edge,
        entry: edge.to,
        exit: edge.from,
        headingIn: heading(-1, -2),
        headingOut: heading(1, 0),
      });
  }
  return arcs;
}

/** Arcs that lead only to a U-turn: cul-de-sacs, and everything that leads only there. */
function deadEnds(
  arcs: readonly Arc[],
  closed: ReadonlySet<string>,
  open: (nodeId: string) => boolean,
): Set<string> {
  const usable = arcs.filter(({ key }) => !closed.has(key));
  const byEntry = new Map<string, Arc[]>();
  for (const arc of usable) {
    const leaving = byEntry.get(arc.entry);
    if (leaving) leaving.push(arc);
    else byEntry.set(arc.entry, [arc]);
  }
  const onward = new Map<Arc, number>();
  const feeders = new Map<Arc, Arc[]>();
  for (const arc of usable) {
    let ways = open(arc.exit) ? 1 : 0;
    for (const next of byEntry.get(arc.exit) ?? []) {
      if (next.edge === arc.edge) continue;
      if (Math.abs(wrapAngle(next.headingIn - arc.headingOut)) >= SHARPEST_TURN) continue;
      ways += 1;
      const list = feeders.get(next);
      if (list) list.push(arc);
      else feeders.set(next, [arc]);
    }
    onward.set(arc, ways);
  }
  const dead = new Set<string>();
  const queue = usable.filter((arc) => onward.get(arc) === 0);
  for (let arc = queue.pop(); arc; arc = queue.pop()) {
    dead.add(arc.key);
    for (const feeder of feeders.get(arc) ?? []) {
      const left = onward.get(feeder)! - 1;
      onward.set(feeder, left);
      if (left === 0) queue.push(feeder);
    }
  }
  return dead;
}

/** Shared-lane streets joined end to end where nothing else meets them. */
function sharedChains(arcs: readonly Arc[]): Link[][] {
  const incident = new Map<string, Set<RoadEdge>>();
  for (const { edge } of arcs)
    for (const id of [edge.from, edge.to]) {
      const list = incident.get(id);
      if (list) list.add(edge);
      else incident.set(id, new Set([edge]));
    }
  const chains: Link[][] = [];
  const used = new Set<RoadEdge>();
  const extend = (chain: Link[], start: string) => {
    for (let node = start; ;) {
      const meeting = incident.get(node)!;
      const next = [...meeting].find((edge) => !used.has(edge));
      if (meeting.size !== 2 || !next || !isSharedLane(next)) return;
      used.add(next);
      const along = next.from === node;
      chain.push({ edge: next, along });
      node = along ? next.to : next.from;
    }
  };
  for (const { edge } of arcs) {
    if (!isSharedLane(edge) || used.has(edge)) continue;
    used.add(edge);
    const chain: Link[] = [];
    extend(chain, edge.from);
    chain.reverse();
    for (const [index, link] of chain.entries()) chain[index] = { ...link, along: !link.along };
    chain.push({ edge, along: true });
    extend(chain, edge.to);
    chains.push(chain);
  }
  return chains;
}

const length = ({ points }: RoadEdge) =>
  points.reduce((sum, point, index) => {
    const last = points[index - 1];
    return last ? sum + Math.hypot(point.x - last.x, point.z - last.z) : 0;
  }, 0);

export interface TrafficNetwork {
  /** The way ordinary traffic does not take along a street with one shared lane. */
  readonly closed: ReadonlySet<string>;
  /** Ways that only end in a U-turn. Empty unless `openEnd` tells them from unloaded streets. */
  readonly dead: ReadonlySet<string>;
}

/**
 * Two cars cannot pass where both directions share a single lane, so traffic
 * keeps to one: the direction the street is mapped in, unless only the other
 * leads anywhere.
 */
export function surveyNetwork(
  graph: RoadGraph,
  openEnd?: TrafficSystemOptions["openEnd"],
): TrafficNetwork {
  const arcs = arcsOf(graph.edges.values());
  const open = (id: string) => {
    const node = graph.nodes.get(id);
    return node !== undefined && openEnd?.(node) === true;
  };
  const closed = new Set<string>();
  const stuck = deadEnds(arcs, closed, open);
  for (const chain of sharedChains(arcs)) {
    const last = chain.at(-1)!;
    const first = chain[0]!;
    const ahead = !stuck.has(arcKey(last.edge, last.along ? "forward" : "reverse"));
    const back = !stuck.has(arcKey(first.edge, first.along ? "reverse" : "forward"));
    const mapped = chain.reduce((sum, { edge, along }) => sum + (along ? 1 : -1) * length(edge), 0);
    const keep = ahead === back ? mapped >= 0 : ahead;
    for (const { edge, along } of chain)
      closed.add(arcKey(edge, along === keep ? "reverse" : "forward"));
  }
  return { closed, dead: openEnd ? deadEnds(arcs, closed, open) : new Set() };
}
