/**
 * W05 buildings runtime.
 *
 * Round 1 is grey extruded massing from `WorldChunk.buildings`:
 * - `footprint` validates, orientates and triangulates outer rings and holes.
 * - `height` resolves `height`, `building:levels` and district fallbacks.
 * - `builder` creates one disposable draw call per 250 m chunk, with counters.
 * - `material` is the shared vertex-coloured grey massing material.
 * - `fixtures` contains original synthetic districts for tests and the demo.
 */
export {
  FOOTPRINT_EPSILON,
  MIN_FOOTPRINT_AREA,
  footprintCentroid,
  footprintSamplePoints,
  openRing,
  pointInRing,
  reverseRing,
  ringArea,
  ringSelfIntersects,
  ringsIntersect,
  samePoint,
  segmentsIntersect,
  signedArea,
  triangulateFootprint,
  validateFootprint,
} from "./footprint";
export type {
  FootprintRejectReason,
  FootprintTriangle,
  FootprintValidation,
  FootprintValidationOptions,
  NormalizedFootprint,
} from "./footprint";
export {
  DEFAULT_FOUNDATION_DEPTH,
  DEFAULT_MAX_BUILDING_HEIGHT,
  DEFAULT_MIN_BUILDING_HEIGHT,
  DISTRICT_PROFILES,
  classifyDistrict,
  parseLengthTag,
  parseLevelsTag,
  resolveBuildingHeight,
  tintForBuilding,
} from "./height";
export type {
  BuildingHeightInput,
  BuildingHeightOptions,
  DistrictName,
  DistrictProfile,
  ResolvedBuildingHeight,
  Tint,
} from "./height";
export {
  DEFAULT_ROOF_PITCH_DEGREES,
  MAX_PITCHED_ROOF_HEIGHT,
  MAX_ROOF_HEIGHT_FRACTION,
  MIN_PITCHED_ROOF_HEIGHT,
  RECTANGLE_COVERAGE,
  footprintRectangleCoverage,
  parseRoofAngle,
  parseRoofDirection,
  parseRoofOrientation,
  parseRoofShape,
  clipRoofFaces,
  planHippedRoof,
  planPitchedRoof,
  roofPlanArea,
} from "./roof";
export { roofSkeleton, type RoofSkeleton, type SkeletonPoint } from "./skeleton";
export type { ParsedRoofShape, PitchedRoofPlan, RoofFace, RoofRidge, RoofShape } from "./roof";
export { createBuildingMassingMaterial, disposeBuildingMassingMaterial } from "./material";
export {
  CHUNK_SEAM_EPSILON,
  buildBuildingsGroup,
  buildChunkBuildingGeometry,
  buildChunkBuildings,
  disposeBuildingGeometry,
  disposeBuildingsGroup,
} from "./builder";
export type {
  BuildingPaint,
  BuildingPainter,
  WholeBuilding,
  BuildingsBuildOptions,
  BuildingsGroupResult,
  BuildingsMeshStats,
  BuiltChunkBuildings,
  ChunkBuildingGeometry,
  ChunkBuildingsStats,
} from "./builder";
export {
  CELLS,
  FACADE_CELL_GLSL,
  FLAG_DECK,
  FLAG_SHEET,
  FLAG_SHOPS,
  FLAG_TILES,
  JOINERY,
  cellAt,
  joineryOf,
  layoutWall,
  streetStorey,
  type CellName,
  type FacadeCell,
  type WallLayout,
} from "./cells";
export {
  classifyBuilding,
  dressBuilding,
  hashId,
  inferStoreys,
  mappedStoreys,
  standsAboveGround,
  type BuildingKind,
  type Classified,
  type Storeyed,
} from "./looks";
export { TRADES, shopPlaces, signName, type ShopPlace, type ShopRun, type Trade } from "./places";
export type { BuildingDressing, FacadeFront, NameBoard, RoofItem, RoofPart } from "./styled";
export { createFixtureTerrainSampler, loadBuildingsFixture } from "./fixtures";
export type { BuildingsFixture, BuildingsFixtureName } from "./fixtures";
