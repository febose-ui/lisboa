export {
  RoadGraphError,
  canReach,
  createRoadGraph,
  findBridgeApproachGaps,
  parseRoadGraph,
  parseRoadGraphData,
  reachableNodes,
  validateRoadGraphData,
} from "./graph";
export type { BridgeApproachGap, RoadGraphDirection, RoadGraphIndex } from "./graph";
export { buildRoadMeshes, createRoadMaterials } from "./build";
export type { RoadMeshMetrics, RoadMeshOptions, RoadMeshes } from "./build";
export { laneBoundaries, isOneWay, roadProfile, traversesFrom } from "./profile";
export type { RoadProfile, SurfaceKind } from "./profile";
export { buildStreetNetwork, isElevated, sourceWayOf } from "./network";
export type { Street, StreetJunction, StreetNetwork } from "./network";
export { findRoundaboutRings, inferRoundaboutRings } from "./roundabouts";
export type { RoundaboutRing } from "./roundabouts";
export { validateLisbonLandmarks } from "./landmarks";
export type {
  BridgeLandmarkReport,
  LandmarkCheck,
  LisbonLandmarkReport,
  RoundaboutLandmarkReport,
} from "./landmarks";
export {
  createConstantTerrainSampler,
  createFixtureTerrainSampler,
  createTerrainHeights,
} from "./terrain";
export type { TerrainHeights } from "./terrain";
export {
  ROADS_FIXTURE_ID,
  ROADS_FIXTURE_SIZE,
  createLandmarkFixture,
  createLayerCrossingFixture,
  createRoadsFixture,
  roadsFixtureHeight,
  roadsFixtureTerrain,
} from "./fixtures";
export type { RoadsFixture } from "./fixtures";
