/**
 * W10 traffic runtime.
 *
 * Deterministic AI traffic driven by the shared contracts only:
 * - `graph` supplies lanes, one-way direction, class speeds, lights and roundabouts.
 * - `vehicles` is the factory/registry; traffic steps the vehicles it owns.
 * - `clock` supplies elapsed time for signals and civil time for demand density.
 *
 * The module never fetches or parses world data; a streamed road graph is injected.
 */
export { arcKey, canTurn, findDeadEnds } from "./dead-ends";
export { CLEAR_METRES, createWallIndex, type WallIndex } from "./clearance";
export { createSeededRandom, createTrafficSystem } from "./system";
export {
  ROAD_CLASS_SPEED_KPH,
  TRAFFIC_TYPE_MIX,
  TRAFFIC_VEHICLE_PROFILES,
  cruiseSpeedMps,
  densityForTimeOfDay,
  followingSpeedMps,
  isDrivableRoad,
  stopSpeedMps,
  targetVehicleCount,
  vehicleProfile,
  weatherSpeedFactor,
  wrapAngle,
} from "./model";
export type { TrafficVehicleProfile } from "./model";
export {
  createLanePath,
  laneCountFor,
  laneKey,
  laneOffsetFor,
  projectOnLane,
  sampleLane,
} from "./lane";
export type { LanePath, LaneProjection, LaneSample } from "./lane";
export {
  approachAspect,
  buildSignalPlan,
  isRoundaboutNode,
  isSignalisedNode,
  junctionAt,
  signalAspect,
} from "./signals";
export { createPursuit } from "./pursuit";
export type { PursuitOptions, PursuitState, PursuitSystem, PursuitTarget } from "./pursuit";
export type { SignalAspect, SignalPlan } from "./signals";
export { DEFAULT_SIGNAL_TIMING, DEFAULT_TRAFFIC_CONFIG } from "./types";
export type {
  SignalTiming,
  TrafficConfig,
  TrafficDirection,
  TrafficObstacle,
  TrafficSignalAhead,
  TrafficSpawnRequest,
  TrafficState,
  TrafficSystem,
  TrafficSystemOptions,
  TrafficUpdateReport,
  TrafficVehicleSnapshot,
  TrafficWaitReason,
} from "./types";
