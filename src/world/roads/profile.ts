import type { RoadClass, RoadEdge, TravelDirection } from "../../contracts";

export type SurfaceKind = "asphalt" | "calcada" | "path";

export interface RoadProfile {
  /** Full carriageway width in metres, including every marked lane. */
  readonly width: number;
  readonly laneWidth: number;
  readonly laneCount: number;
  /** Lanes are only meaningful when at least one is marked. */
  readonly marked: boolean;
  readonly surface: SurfaceKind;
  readonly hasKerbs: boolean;
}

const LANE_WIDTHS: Readonly<Record<RoadClass, number>> = {
  motorway: 3.6,
  trunk: 3.4,
  primary: 3.25,
  secondary: 3.1,
  tertiary: 3.0,
  residential: 2.9,
  unclassified: 2.8,
  service: 2.6,
  living_street: 2.9,
  pedestrian: 2.6,
  path: 1.3,
};

const DEFAULT_LANES: Readonly<Record<RoadClass, number>> = {
  motorway: 4,
  trunk: 4,
  primary: 2,
  secondary: 2,
  tertiary: 2,
  residential: 2,
  unclassified: 2,
  service: 1,
  living_street: 1,
  pedestrian: 1,
  path: 1,
};

const MAX_WIDTHS: Readonly<Record<RoadClass, number>> = {
  motorway: 26,
  trunk: 22,
  primary: 20,
  secondary: 18,
  tertiary: 16,
  residential: 13,
  unclassified: 12,
  service: 9,
  living_street: 8,
  pedestrian: 7,
  path: 3,
};

/** Broad surface colours; variation is added per vertex by the mesh builder. */
export const SURFACE_COLORS: Readonly<Record<RoadClass, number>> = {
  motorway: 0x3f4245,
  trunk: 0x404347,
  primary: 0x43464a,
  secondary: 0x46494d,
  tertiary: 0x494c50,
  residential: 0x4d5054,
  unclassified: 0x505357,
  service: 0x53565a,
  living_street: 0x6b665f,
  pedestrian: 0x777068,
  path: 0x6d6355,
};

export function roadProfile(edge: RoadEdge, mappedWidth?: number): RoadProfile {
  const laneWidth = LANE_WIDTHS[edge.class];
  const mappedCount = Number.isFinite(edge.lanes) ? Math.floor(edge.lanes) : 0;
  const laneCount = mappedCount > 0 ? mappedCount : DEFAULT_LANES[edge.class];
  const rawWidth =
    edge.class === "pedestrian" || edge.class === "path"
      ? laneWidth * (edge.class === "path" ? 1 : 1.8)
      : laneCount * laneWidth;
  const width = mappedWidth ?? Math.min(MAX_WIDTHS[edge.class], Math.max(laneWidth, rawWidth));
  return {
    width,
    laneWidth,
    laneCount,
    marked: edge.class !== "path" && edge.class !== "pedestrian" && edge.class !== "living_street",
    surface:
      edge.class === "path"
        ? "path"
        : edge.class === "pedestrian" || edge.class === "living_street"
          ? "calcada"
          : "asphalt",
    hasKerbs: edge.class !== "path",
  };
}

/** True when traffic may enter the edge from the given node. */
export function traversesFrom(edge: RoadEdge, nodeId: string): boolean {
  if (edge.from === nodeId && edge.oneway !== "reverse") return true;
  if (edge.to === nodeId && edge.oneway !== "forward") return true;
  return false;
}

/** Lane boundary offsets from the centreline, in metres, left to right. */
export function laneBoundaries(width: number, lanes: number): number[] {
  if (lanes < 2) return [];
  const laneWidth = width / lanes;
  const offsets: number[] = [];
  for (let lane = 1; lane < lanes; lane += 1) {
    offsets.push(-width / 2 + lane * laneWidth);
  }
  return offsets;
}

/** True for directions that only permit one traversal sense. */
export function isOneWay(direction: TravelDirection): boolean {
  return direction !== "both";
}
