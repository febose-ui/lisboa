/**
 * W09 vehicles.
 *
 * The caller creates and initialises Rapier (0.21) and injects both the module
 * namespace and the `World` instance. This module never imports a physics
 * package at runtime, so integrating with the lead's `@dimforge/rapier3d`
 * runtime cannot start a second engine or WASM instance.
 *
 * Step order per fixed tick:
 *
 * ```ts
 * vehicle.setInputs(inputs);
 * vehicle.step(dt);   // or system.step(dt) for every vehicle once
 * world.timestep = dt;
 * world.step();       // the lead-owned world integrates the chassis
 * syncVehicleVisual(visual, vehicle.pose);
 * ```
 */
export { createVehicleSystem } from "./system";
export type { VehicleSystemHandle, VehicleSystemOptions } from "./system";

export type { VehicleDent, VehicleHandle, VehicleImpact, VehiclePose, WheelPose } from "./vehicle";
export { IMPACT_THRESHOLD_MPS, SMOKE_INTEGRITY } from "./vehicle";
export { createSmokeEmitter, type SmokeEmitter } from "./smoke";
export {
  createSurfaceGrid,
  stepWetness,
  surfaceGrip,
  type RoadSurface,
  type SurfaceGrid,
  type SurfaceGridData,
} from "./surface";

export { registerVehicleModel } from "./models";
export {
  VEHICLE_TYPES,
  brakedWheelTotal,
  chassisDensity,
  drivenWheelTotal,
  resolveVehicleSpec,
  vehicleSpec,
  vehicleSpecs,
} from "./specs";
export type {
  VehicleSpec,
  VehicleSpecOverride,
  VehicleSuspensionSpec,
  VehicleWheelSpec,
} from "./specs";

export { VEHICLE_FIXTURE_NAMES, createVehicleFixtureWorld, vehicleFixtureLayout } from "./fixtures";
export type {
  VehicleFixtureBox,
  VehicleFixtureLayout,
  VehicleFixtureName,
  VehicleFixtureWorld,
} from "./fixtures";

export {
  chaseCameraTargets,
  createVehicleVisual,
  setVehicleEnvironment,
  setVehicleReflections,
  syncVehicleVisual,
} from "./visual";
export type {
  ChaseCameraOptions,
  ChaseCameraTargets,
  VehicleVisual,
  VehicleVisualOptions,
  VehicleVisualWheel,
} from "./visual";

export {
  clamp,
  clamp01,
  dot,
  forwardFromRotation,
  headingFromRotation,
  quaternionFromYaw,
  rightFromRotation,
  rotateVector,
  upFromRotation,
} from "./math";

export type {
  ColliderDescLike,
  ColliderLike,
  RayHitLike,
  RayLike,
  RigidBodyDescLike,
  RigidBodyLike,
  RotationLike,
  Vec3Like,
  VehiclePhysicsRuntime,
  VehicleWorldLike,
  WheelControllerLike,
} from "./physics";
