import type { Vec2, Vec3 } from "./coordinates";

export type RoadClass =
  | "motorway"
  | "trunk"
  | "primary"
  | "secondary"
  | "tertiary"
  | "residential"
  | "unclassified"
  | "service"
  | "living_street"
  | "pedestrian"
  | "path";

export type TravelDirection = "both" | "forward" | "reverse";

export interface RoadNode {
  readonly id: string;
  readonly position: Vec3;
}

export interface RoadEdge {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  /** Ordered from the start node to the end node, including both endpoints. */
  readonly points: readonly Vec3[];
  readonly class: RoadClass;
  /** Total marked lanes, zero for non-motor roads. */
  readonly lanes: number;
  readonly oneway: TravelDirection;
  readonly speedKph: number;
  readonly layer: number;
  readonly bridge: boolean;
  readonly tunnel: boolean;
  readonly name?: string;
}

export interface RoadJunction {
  readonly id: string;
  readonly nodeIds: readonly string[];
  readonly kind: "intersection" | "roundabout";
  readonly trafficLightIds: readonly string[];
}

export interface TrafficLight {
  readonly id: string;
  readonly nodeId: string;
  readonly controlledEdgeIds: readonly string[];
}

export interface RoadGraph {
  readonly nodes: ReadonlyMap<string, RoadNode>;
  readonly edges: ReadonlyMap<string, RoadEdge>;
  readonly junctions: ReadonlyMap<string, RoadJunction>;
  readonly trafficLights: ReadonlyMap<string, TrafficLight>;
  /** Edges that are traversable away from this node. */
  outgoing(nodeId: string): readonly RoadEdge[];
  nearestNode(point: Vec2, maxDistance?: number): RoadNode | undefined;
}

export interface RoadGraphData {
  readonly nodes: readonly RoadNode[];
  readonly edges: readonly RoadEdge[];
  readonly junctions: readonly RoadJunction[];
  readonly trafficLights: readonly TrafficLight[];
}
