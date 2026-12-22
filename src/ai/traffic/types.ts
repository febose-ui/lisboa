import type { SignalAspect } from "./signals";
import type {
  GameClock,
  RoadEdge,
  RoadGraph,
  Vec2,
  Vec3,
  VehicleSystem,
  VehicleType,
} from "../../contracts";

/** Travel direction relative to the serialized edge geometry. */
export type TrafficDirection = "forward" | "reverse";

/** Mapped motor lanes in each direction of a serialized two-way edge. */
export interface DirectionalLaneCounts {
  readonly forward: number;
  readonly reverse: number;
}

/** Why a vehicle is not at its cruise speed this tick. */
export type TrafficWaitReason =
  "none" | "leader" | "signal" | "roundabout" | "intersection" | "obstacle" | "person" | "transit";

export interface SignalTiming {
  /** Green time per phase, in seconds. */
  readonly greenSeconds: number;
  /** Amber time per phase, in seconds. */
  readonly amberSeconds: number;
  /** All-red clearance between phases, in seconds. */
  readonly allRedSeconds: number;
}

export const DEFAULT_SIGNAL_TIMING: SignalTiming = {
  greenSeconds: 9,
  amberSeconds: 3,
  allRedSeconds: 1,
};

export interface TrafficConfig {
  /** Upper bound on AI-controlled vehicles, before the time-of-day density applies. */
  readonly maxVehicles: number;
  /** Assumed lane width for lane-centre geometry when the graph carries no width. */
  readonly laneWidthM: number;
  /** Spawn candidates must sit inside this radius of the focus. */
  readonly spawnRadiusM: number;
  /** A vehicle further than this from the focus is removed. */
  readonly despawnRadiusM: number;
  /** Do not spawn closer than this to the focus, so nothing pops in front of the player. */
  readonly spawnClearanceM: number;
  /** Minimum bumper distance accepted between a new spawn and an existing vehicle. */
  readonly spawnMinGapM: number;
  /** Bumper-to-bumper gap the follower tries to keep when stationary. */
  readonly minGapM: number;
  /** Comfortable deceleration used by the following and stop models. */
  readonly followDecelMps2: number;
  /** Distance at which a car starts braking for a red light. */
  readonly signalLookaheadM: number;
  /** Distance at which a car starts yielding before a roundabout. */
  readonly roundaboutYieldDistanceM: number;
  /** Ring occupancy that blocks an entering car. */
  readonly roundaboutClearanceM: number;
  /** Distance at which an unsignalised intersection is claimed. */
  readonly intersectionClaimDistanceM: number;
  /** Success cap for spawning per update. */
  readonly spawnsPerUpdate: number;
  /** Removal cap per update, so a focus jump does not spike the frame. */
  readonly despawnsPerUpdate: number;
  /** A car below 0.1 m/s for this long is recycled. */
  readonly stuckSeconds: number;
  /** Base steering look-ahead distance. */
  readonly lookaheadBaseM: number;
  /** Extra look-ahead per metre per second. */
  readonly lookaheadPerSpeed: number;
  /** Proportional gain that converts heading error into normalized steering. */
  readonly steerGain: number;
  /** Throttle gain, per m/s of speed error. */
  readonly throttleGain: number;
  /** Brake gain, per m/s of speed error. */
  readonly brakeGain: number;
  readonly signalTiming: SignalTiming;
}

export const DEFAULT_TRAFFIC_CONFIG: TrafficConfig = {
  maxVehicles: 48,
  laneWidthM: 3.1,
  spawnRadiusM: 180,
  despawnRadiusM: 280,
  spawnClearanceM: 50,
  spawnMinGapM: 10,
  minGapM: 2.2,
  followDecelMps2: 3.4,
  signalLookaheadM: 30,
  roundaboutYieldDistanceM: 26,
  roundaboutClearanceM: 18,
  intersectionClaimDistanceM: 16,
  spawnsPerUpdate: 6,
  despawnsPerUpdate: 8,
  stuckSeconds: 24,
  lookaheadBaseM: 3.5,
  lookaheadPerSpeed: 0.55,
  steerGain: 1.7,
  throttleGain: 0.45,
  brakeGain: 1.2,
  signalTiming: DEFAULT_SIGNAL_TIMING,
};

/** Something on the road that traffic must not drive into. */
export interface TrafficObstacle {
  readonly position: Vec3;
  readonly radiusM: number;
  /**
   * Someone walking. Cars stop for them only on their own route ahead, not
   * beside it, and creep on if the person never moves. People just outside the
   * lane edge are treated as about to step in: cars slow for them.
   */
  readonly person?: boolean;
  /**
   * A transit vehicle on the street (the 28E tram, a funicular car). Cars give
   * way along their route with a larger margin and creep past once the transit
   * vehicle has stayed in the way past their patience.
   */
  readonly transit?: boolean;
}

/** A signal at the end of one direction of a street. */
export interface TrafficSignalAhead {
  readonly aspect: SignalAspect;
  /** Stop line, in metres before the end of the edge. */
  readonly setbackM: number;
}

export interface TrafficSystemOptions {
  /** Navigation graph from the data pipeline. Traffic never mutates or fetches it. */
  readonly graph: RoadGraph;
  /** Optional directional lane counts. Return undefined when a mapped split is unavailable. */
  readonly directionalLanes?: (edge: RoadEdge) => DirectionalLaneCounts | undefined;
  /** Width of one lane where the street is narrower than usual, in metres. */
  readonly laneWidth?: (edge: RoadEdge) => number | undefined;
  /** Vehicle factory and registry owned by the game. */
  readonly vehicles: VehicleSystem;
  /** Shared clock. Traffic reads `state`; the caller owns ticking. */
  readonly clock: GameClock;
  /** People and cars outside the traffic system, read once per update. */
  readonly obstacles?: () => readonly TrafficObstacle[];
  /**
   * Live signals from outside the graph, for streets that stream in and out.
   * Read every update, so aspects and loaded streets may change at any time.
   */
  readonly signalAt?: (
    edge: RoadEdge,
    direction: TrafficDirection,
  ) => TrafficSignalAhead | undefined;
  /** Streets to stay out of in this direction, such as cul-de-sacs. */
  readonly avoid?: (edge: RoadEdge, direction: TrafficDirection) => boolean;
  /** True where the player would see a car appear or vanish. */
  readonly visible?: (position: Vec3) => boolean;
  /** PRNG seed. The same seed and input sequence produce the same run. */
  readonly seed?: number;
  /** Prefix for generated vehicle ids, to keep them visible in diagnostics. */
  readonly idPrefix?: string;
  readonly config?: Partial<TrafficConfig>;
}

export interface TrafficSpawnRequest {
  readonly edgeId: string;
  readonly direction?: TrafficDirection;
  readonly lane?: number;
  readonly distanceM?: number;
  readonly type?: VehicleType;
}

export interface TrafficVehicleSnapshot {
  readonly id: string;
  readonly type: VehicleType;
  readonly edgeId: string;
  readonly direction: TrafficDirection;
  readonly lane: number;
  readonly laneCount: number;
  /** Distance travelled along the current lane path, in metres from its start node. */
  readonly distanceM: number;
  readonly edgeLengthM: number;
  /** Distance left before the edge exit node. */
  readonly remainingM: number;
  readonly targetSpeedMps: number;
  readonly speedMps: number;
  readonly position: Vec3;
  readonly heading: number;
  readonly waitReason: TrafficWaitReason;
}

export interface TrafficState {
  readonly vehicles: readonly TrafficVehicleSnapshot[];
  readonly activeCount: number;
  readonly targetCount: number;
  /** Normalized demand: time-of-day density times the manual multiplier, clamped to [0, 1]. */
  readonly density: number;
  readonly timeOfDay: number;
}

export interface TrafficUpdateReport {
  readonly activeCount: number;
  readonly targetCount: number;
  readonly density: number;
  readonly timeOfDay: number;
  readonly spawned: number;
  readonly despawned: number;
}

/**
 * Lifecycle and update surface. `createTrafficSystem` builds one instance; `update`
 * advances it around a focus point; `dispose` releases every spawned vehicle.
 * Traffic steps the contract vehicles it owns, so the game loop must not step them
 * a second time.
 */
export interface TrafficSystem {
  readonly state: TrafficState;
  /** Advances signals, planning, control and despawn/respawn. `focus` is the player position. */
  update(deltaSeconds: number, focus: Vec2): TrafficUpdateReport;
  /** Places a specific vehicle, for tests, missions or staged gameplay. */
  spawn(request: TrafficSpawnRequest): string | undefined;
  /** Removes a traffic vehicle by id. Returns false when this system does not own it. */
  remove(id: string): boolean;
  /**
   * Stops driving a vehicle but leaves it on the road, for a player who takes
   * it. The caller steps and despawns it from then on.
   */
  release(id: string): boolean;
  /** Manual demand multiplier applied on top of the time-of-day curve. */
  setDensityMultiplier(multiplier: number): void;
  /** Removes all managed vehicles. Idempotent. */
  dispose(): void;
}
