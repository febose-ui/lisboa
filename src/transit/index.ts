/**
 * W11 transit: recoverable tram/funicular route following with boarding.
 *
 * - `createTransitPath` resamples an alignment by arc length.
 * - `createTransitRoute` validates stops, loop/shuttle mode and provenance.
 * - `routeFromGeoLine` converts an injected contract `GeoLine` (lead integration).
 * - `createTransitFollower` runs the deterministic stop -> boarding -> depart state
 *   machine and can recover from a teleport, NaN delta or bad save snapshot.
 * - `sources` separates real-route candidate records from synthetic fixtures.
 */
export {
  createTransitPath,
  pointsFromGeoLine,
  type GeoLineProjectionOptions,
  type TransitPath,
  type TransitPathNearest,
  type TransitPathSample,
} from "./path";
export {
  createTransitRoute,
  describeRoute,
  routeFromGeoLine,
  type RouteLoopMode,
  type RouteProvenance,
  type StopMode,
  type TransitMode,
  type TransitRoute,
  type TransitRouteOptions,
  type TransitStop,
  type TransitStopInput,
} from "./route";
export {
  createTransitFollower,
  type TransitDirection,
  type TransitFollower,
  type TransitFollowerOptions,
  type TransitFollowerSnapshot,
  type TransitFollowerState,
  type TransitFollowerStatus,
} from "./follower";
export {
  FIXTURE_SOURCE,
  ROUTE_SOURCES,
  describeSource,
  sourceByKey,
  type SourceVerification,
  type TransitRouteSource,
} from "./sources";
export {
  createFunicularFixtures,
  createTram28Fixture,
  createTransitFixtureSet,
  type TransitFixtureSet,
} from "./fixtures";
