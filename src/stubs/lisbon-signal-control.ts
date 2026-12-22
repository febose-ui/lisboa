import type { SignalAspect, TrafficDirection, TrafficSignalAhead } from "../ai/traffic";
import type { RoadEdge, Vec2 } from "../contracts";
import { isCarriageway, signalApproach } from "../world/props";

const GREEN = 13;
const AMBER = 3;
const ALL_RED = 2;
const PHASE = GREEN + AMBER + ALL_RED;
const CYCLE = PHASE * 2;
/** A signal with no cross street alternates with people crossing instead. */
const LONE_GREEN = 22;
/** Signals this close to each other belong to one junction. */
const JUNCTION_REACH = 35;

interface Junction {
  /** Where in its cycle this junction starts, so the city does not change in step. */
  readonly offset: number;
  readonly sites: Set<SignalSite>;
  axis: number;
  lone: boolean;
}

interface SignalSite {
  readonly position: Vec2;
  readonly order: number;
  readonly junction: Junction;
  /** Bearing of the street it controls, folded so both directions match. */
  axis: number | undefined;
}

/** Smallest angle between two undirected lines. */
function lineAngle(a: number, b: number): number {
  const turn = Math.abs(a - b) % Math.PI;
  return Math.min(turn, Math.PI - turn);
}

/** Time within a cycle to aspect, for a phase that starts green at zero. */
function aspectAt(local: number, green: number): SignalAspect {
  return local < green ? "green" : local < green + AMBER ? "amber" : "red";
}

/**
 * Runs every mapped signal on one clock. The map has bare points, so signals
 * within 35 m of each other are taken as one junction, and streets that cross at
 * more than 45 degrees take turns. The lenses and the traffic both ask here, so a
 * car always obeys the light the player sees.
 */
export function createSignalControl(signals: Readonly<Record<string, readonly Vec2[]>>) {
  const byTile = new Map<string, SignalSite[]>();
  const positions = Object.entries(signals).flatMap(([tile, points]) =>
    points
      .filter(({ x, z }) => Number.isFinite(x) && Number.isFinite(z))
      .map((position) => ({ tile, position })),
  );
  const parent = positions.map((_, index) => index);
  const root = (index: number): number => {
    let at = index;
    while (parent[at] !== at) at = parent[at] = parent[parent[at]!]!;
    return at;
  };
  // Sorted by x, only a short run of neighbours can be within reach.
  const sorted = positions
    .map((_, index) => index)
    .sort((a, b) => positions[a]!.position.x - positions[b]!.position.x);
  sorted.forEach((a, index) => {
    const from = positions[a]!.position;
    for (let next = index + 1; next < sorted.length; next++) {
      const b = sorted[next]!;
      const to = positions[b]!.position;
      if (to.x - from.x > JUNCTION_REACH) break;
      if (Math.hypot(to.x - from.x, to.z - from.z) <= JUNCTION_REACH) parent[root(b)] = root(a);
    }
  });
  const junctions = new Map<number, Junction>();
  positions.forEach(({ tile, position }, order) => {
    const id = root(order);
    let junction = junctions.get(id);
    if (!junction) {
      const offset = (Math.abs(position.x * 0.73 + position.z * 0.41) * 7) % CYCLE;
      junction = { offset, sites: new Set(), axis: 0, lone: true };
      junctions.set(id, junction);
    }
    const site: SignalSite = { position, order, junction, axis: undefined };
    const known = byTile.get(tile);
    if (known) known.push(site);
    else byTile.set(tile, [site]);
  });

  const byPosition = new Map([...byTile.values()].flat().map((site) => [site.position, site]));
  const controlled = new Map<string, { site: SignalSite; setbackM: number }>();
  const keysByTile = new Map<string, string[]>();
  const keyOf = (edge: RoadEdge, direction: TrafficDirection) => `${edge.id}|${direction}`;
  let seconds = 0;

  function settle(junction: Junction) {
    const sites = [...junction.sites].sort((a, b) => a.order - b.order);
    junction.axis = sites[0]?.axis ?? 0;
    junction.lone = sites.every(({ axis }) => lineAngle(axis!, junction.axis) <= Math.PI / 4);
  }

  function removeTile(tile: string) {
    for (const key of keysByTile.get(tile) ?? []) controlled.delete(key);
    keysByTile.delete(tile);
    for (const site of byTile.get(tile) ?? []) {
      if (!site.junction.sites.delete(site)) continue;
      site.axis = undefined;
      settle(site.junction);
    }
  }

  /** Works out which streets a loaded tile's signals control. */
  function addTile(tile: string, roads: readonly RoadEdge[]) {
    removeTile(tile);
    const sites = byTile.get(tile) ?? [];
    const keys: string[] = [];
    const control = (
      edge: RoadEdge,
      direction: TrafficDirection,
      site: SignalSite,
      setbackM: number,
    ) => {
      const key = keyOf(edge, direction);
      controlled.set(key, { site, setbackM });
      keys.push(key);
    };
    for (const site of sites) {
      const approach = signalApproach(site.position, roads);
      if (!approach) continue;
      const { travel, road, sense } = approach;
      site.axis = Math.atan2(travel.x, travel.z);
      site.junction.sites.add(site);
      settle(site.junction);
      let found = false;
      for (const edge of roads) {
        if (!isCarriageway(edge)) continue;
        for (const direction of ["forward", "reverse"] as const) {
          if (edge.oneway !== "both" && edge.oneway !== direction) continue;
          const points = direction === "forward" ? edge.points : [...edge.points].reverse();
          const end = points.at(-1)!;
          const before = points.at(-2)!;
          if (Math.hypot(end.x - site.position.x, end.z - site.position.z) > 0.7) continue;
          const length = Math.hypot(end.x - before.x, end.z - before.z) || 1;
          const agrees =
            ((end.x - before.x) * travel.x + (end.z - before.z) * travel.z) / length > 0.5;
          if (!agrees) continue;
          control(edge, direction, site, 0);
          found = true;
        }
      }
      if (found) continue;
      // Between two nodes: the stop line is part-way along the street.
      const end = sense > 0 ? road.edge.points.at(-1)! : road.edge.points[0]!;
      const setback = Math.hypot(end.x - road.point.x, end.z - road.point.z);
      control(road.edge, sense > 0 ? "forward" : "reverse", site, setback);
    }
    keysByTile.set(tile, keys);
  }

  function aspect(site: SignalSite): SignalAspect {
    const { junction, axis } = site;
    const local = (seconds + junction.offset) % CYCLE;
    if (junction.lone) return aspectAt(local, LONE_GREEN);
    const crossing = axis !== undefined && lineAngle(axis, junction.axis) > Math.PI / 4;
    return aspectAt(crossing ? (local + PHASE) % CYCLE : local, GREEN);
  }

  return {
    addTile,
    removeTile,
    /** What the signal at one of the given positions shows now. */
    aspectOf(position: Vec2): SignalAspect {
      const site = byPosition.get(position);
      return site ? aspect(site) : "red";
    },
    /** Simulation time, shared with the traffic. */
    setTime(elapsedSeconds: number) {
      seconds = Math.max(0, elapsedSeconds);
    },
    signalAt(edge: RoadEdge, direction: TrafficDirection): TrafficSignalAhead | undefined {
      const entry = controlled.get(keyOf(edge, direction));
      return entry && { aspect: aspect(entry.site), setbackM: entry.setbackM };
    },
  };
}

export type SignalControl = ReturnType<typeof createSignalControl>;
