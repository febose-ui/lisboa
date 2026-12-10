/**
 * W06 landmarks runtime.
 *
 * - `survey` derives centre, yaw, oriented extents and injected ground from a
 *   surveyed footprint in the shared game frame.
 * - `anchors` holds the OSM (ODbL) footprints for the arch and Belém Tower.
 * - `arch` builds the original Rua Augusta arch on the real footprint.
 * - `belem` builds the original Torre de Belém.
 * - `arcade` builds reusable Pombaline arcade rows for the Praça wings.
 * - `fixtures` provides synthetic Praça and Belém terraces for tests/demo.
 * - `landmarks` is the one-call integration used by the lead's live view.
 */
export {
  pointInRing,
  frontageFromYaw,
  lengthXZ,
  localBasis,
  normalizeXZ,
  orientedExtents,
  polygonArea,
  polygonCentroid,
  resolveLandmarkGround,
  signedArea,
  surveyFootprint,
  toLocalXZ,
  yawFromFrontage,
} from "./survey";
export type {
  FootprintSurvey,
  FootprintSurveyOptions,
  GroundResolveOptions,
  LandmarkFrame,
  OrientedExtents,
} from "./survey";
export {
  ARCO_DA_RUA_AUGUSTA,
  ARCO_INSCRIPTION,
  LANDMARK_SURVEY_DEFINITIONS,
  OSM_LANDMARK_SOURCE,
  TORRE_DE_BELEM,
  surveyDefinition,
} from "./anchors";
export type { LandmarkSurveyDefinition } from "./anchors";
export {
  STONE,
  CarvedStone,
  addReliefText,
  countMeshes,
  createLandmarkMaterials,
  disposeLandmarkMaterials,
  disposeObject3D,
  enableShadows,
} from "./stone";
export type { LandmarkMaterials, MeshCounts, PartTransform, ReliefTextOptions } from "./stone";
export { buildArcoDaRuaAugusta, disposeLandmark } from "./arch";
export type { ArcoDaRuaAugustaOptions, BuiltLandmark, LandmarkMeshStats } from "./arch";
export { buildTorreDeBelem } from "./belem";
export type { TorreDeBelemOptions } from "./belem";
export { buildArcadeRow, buildPracaArcades, disposePracaArcades } from "./arcade";
export type {
  ArcadeRowOptions,
  BuiltArcadeRow,
  BuiltPracaArcades,
  PracaArcadesOptions,
} from "./arcade";
export { LANDMARK_ANCHORS, buildLisbonLandmarks, disposeLisbonLandmarks } from "./landmarks";
export type { BuiltLisbonLandmarks, LisbonLandmarksOptions } from "./landmarks";
export { PRACA_PLAZA, loadLandmarksFixture } from "./fixtures";
export type { LandmarksFixture, LandmarksFixtureName } from "./fixtures";
