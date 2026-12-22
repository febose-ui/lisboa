import type { RoadEdge, Vec2 } from "../../contracts";
import { roadProfile, sourceWayOf } from "../roads";

/**
 * Street furniture stands beside a road and looks at it. The city data has
 * bare points, so these helpers recover the missing heading, and for signals
 * the missing kerb as well: the map puts them on the centre line.
 */
export interface RoadsidePose extends Vec2 {
  /** Radians about +Y; local +Z faces this way. */
  readonly heading: number;
}

interface NearestRoad {
  readonly edge: RoadEdge;
  readonly point: Vec2;
  /** Unit direction from the first to the last point of the edge. */
  readonly along: Vec2;
  readonly distance: number;
}

const footways = new Set(["path", "pedestrian"]);

export function isCarriageway(edge: RoadEdge): boolean {
  return !edge.tunnel && !footways.has(edge.class);
}

function widthOf(edge: RoadEdge, mappedWidths?: ReadonlyMap<string, number>): number {
  const way = sourceWayOf(edge);
  return roadProfile(edge, way === undefined ? undefined : mappedWidths?.get(way)).width;
}

export function nearestRoad(
  at: Vec2,
  roads: readonly RoadEdge[],
  reach: number,
): NearestRoad | undefined {
  let best: NearestRoad | undefined;
  for (const edge of roads) {
    if (!isCarriageway(edge)) continue;
    for (let index = 1; index < edge.points.length; index++) {
      const a = edge.points[index - 1]!;
      const b = edge.points[index]!;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const length = Math.hypot(dx, dz);
      if (length < 1e-6) continue;
      const t = ((at.x - a.x) * dx + (at.z - a.z) * dz) / (length * length);
      const clamped = Math.max(0, Math.min(1, t));
      const point = { x: a.x + dx * clamped, z: a.z + dz * clamped };
      const distance = Math.hypot(at.x - point.x, at.z - point.z);
      if (distance > reach || (best && distance >= best.distance)) continue;
      best = { edge, point, along: { x: dx / length, z: dz / length }, distance };
    }
  }
  return best;
}

/** Heading that swings a lamp's arm over the nearest carriageway. */
export function headingToRoad(
  at: Vec2,
  roads: readonly RoadEdge[],
  reach = 16,
): number | undefined {
  const road = nearestRoad(at, roads, reach);
  if (!road) return undefined;
  // On the centre line (a median lamp) either side will do.
  return road.distance < 0.05
    ? Math.atan2(-road.along.z, road.along.x)
    : Math.atan2(road.point.x - at.x, road.point.z - at.z);
}

/** Which way arriving traffic travels past a signal: +1 along the edge, -1 against it. */
function arrivingSense(road: NearestRoad, roads: readonly RoadEdge[]): 1 | -1 {
  if (road.edge.oneway === "forward") return 1;
  if (road.edge.oneway === "reverse") return -1;
  const byNode = new Map<string, RoadEdge[]>();
  for (const edge of roads) {
    if (!isCarriageway(edge)) continue;
    for (const node of [edge.from, edge.to]) {
      const known = byNode.get(node);
      if (known) known.push(edge);
      else byNode.set(node, [edge]);
    }
  }
  // Follow the street both ways; the nearer junction is the one it controls.
  const reach = (first: string, start: number) => {
    let node = first;
    let previous = road.edge;
    let distance = start;
    while (distance < 80) {
      const edges = byNode.get(node) ?? [];
      if (edges.length > 2) return distance;
      const next = edges.find((edge) => edge !== previous);
      if (!next) return Infinity;
      const a = next.points[0]!;
      const b = next.points.at(-1)!;
      distance += Math.hypot(b.x - a.x, b.z - a.z);
      node = next.from === node ? next.to : next.from;
      previous = next;
    }
    return Infinity;
  };
  const start = road.edge.points[0]!;
  const end = road.edge.points.at(-1)!;
  const ahead = reach(road.edge.to, Math.hypot(end.x - road.point.x, end.z - road.point.z));
  const behind = reach(road.edge.from, Math.hypot(start.x - road.point.x, start.z - road.point.z));
  return behind < ahead ? -1 : 1;
}

export interface SignalApproach {
  readonly road: NearestRoad;
  /** +1 when the traffic it stops travels along the edge, -1 against it. */
  readonly sense: 1 | -1;
  /** Unit direction of the traffic it stops. */
  readonly travel: Vec2;
}

/** The traffic a mapped signal speaks to. */
export function signalApproach(at: Vec2, roads: readonly RoadEdge[]): SignalApproach | undefined {
  const road = nearestRoad(at, roads, 12);
  if (!road) return undefined;
  const sense = arrivingSense(road, roads);
  return { road, sense, travel: { x: road.along.x * sense, z: road.along.z * sense } };
}

/** Stands a mapped signal on the right-hand kerb, looking at arriving traffic. */
export function signalPose(
  at: Vec2,
  roads: readonly RoadEdge[],
  mappedWidths?: ReadonlyMap<string, number>,
): RoadsidePose {
  const approach = signalApproach(at, roads);
  if (!approach) return { x: at.x, z: at.z, heading: 0 };
  const { road, travel } = approach;
  const heading = Math.atan2(-travel.x, -travel.z);
  const clearance = widthOf(road.edge, mappedWidths) / 2 + 0.55;
  if (road.distance >= clearance) return { x: at.x, z: at.z, heading };
  const kerb = (side: 1 | -1) => ({
    x: road.point.x - travel.z * clearance * side,
    z: road.point.z + travel.x * clearance * side,
  });
  const onTarmac = (point: Vec2) =>
    roads.some((edge) => {
      if (!isCarriageway(edge)) return false;
      const near = nearestRoad(point, [edge], 14);
      return near !== undefined && near.distance < widthOf(edge, mappedWidths) / 2 + 0.2;
    });
  // Beside a junction the right-hand kerb can be another street's tarmac.
  const right = kerb(1);
  const left = kerb(-1);
  return { ...(onTarmac(right) && !onTarmac(left) ? left : right), heading };
}
