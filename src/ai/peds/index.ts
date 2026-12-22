/**
 * W11 pedestrians: bounded local crowds over injected `NavData`.
 *
 * - `nav` validates and indexes one chunk's walk graph, with nearest-node,
 *   shortest-path and deterministic random-walk queries.
 * - `system` implements the contract `PedestrianSystem` plus crowd updates,
 *   hazard reactions, rider hand-off and optional deterministic wandering.
 * - `batch` turns the crowd into one instanced draw call for efficient rendering.
 * - `fixtures` contains original synthetic plaza and chunk data for tests/demo.
 */
export { LocalNavError, createLocalNavGraph } from "./nav";
export type { LocalNavEdge, LocalNavGraph, LocalNavNode, LocalNavOptions } from "./nav";
export {
  createPedestrianSystem,
  type PedestrianMetrics,
  type PedestrianSimulation,
  type PedestrianSystemOptions,
} from "./system";
export { createFigureBatch, poseFiguresIn, readFigureModels, type FigureModels } from "./figures";
export {
  PEDESTRIAN_PALETTE,
  hashId,
  createPedestrianBatch,
  createPedestrianGeometry,
} from "./batch";
export type {
  PedestrianBatch,
  PedestrianBatchMetrics,
  PedestrianBatchOptions,
  PedestrianSource,
} from "./batch";
export type { StreetCar } from "./walkers";
export { createPedestrianChunkFixture, createPlazaFixture, takeSpawnPoints } from "./fixtures";
export type { PlazaFixture, PlazaFixtureOptions } from "./fixtures";
export { createSeededRandom, randomRange } from "./random";
