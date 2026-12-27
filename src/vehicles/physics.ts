/**
 * Structural Rapier 0.21 boundary.
 *
 * Nothing in `src/vehicles` imports a Rapier package at runtime. The shared
 * engine is created and initialised by the caller (the lead's entry point uses
 * `@dimforge/rapier3d` with its own WASM module, this branch's fixtures use
 * `@dimforge/rapier3d-compat`). Both expose the same 0.21 API, so the module
 * namespace and the `World` instance are injected as the structural types
 * below. That keeps the boundary explicit and means integration cannot start a
 * second engine or a second WASM instance.
 */

export interface Vec3Like {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface RotationLike {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly w: number;
}

/** Only the descriptor calls this module performs. */
export interface RigidBodyDescLike {
  setTranslation(x: number, y: number, z: number): RigidBodyDescLike;
  setRotation(rotation: RotationLike): RigidBodyDescLike;
  setLinearDamping(damping: number): RigidBodyDescLike;
  setAngularDamping(damping: number): RigidBodyDescLike;
  setCanSleep(canSleep: boolean): RigidBodyDescLike;
  setCcdEnabled(enabled: boolean): RigidBodyDescLike;
}

export interface ColliderDescLike {
  setDensity(density: number): ColliderDescLike;
  setFriction(friction: number): ColliderDescLike;
  setRestitution(restitution: number): ColliderDescLike;
  setTranslation(x: number, y: number, z: number): ColliderDescLike;
  setMassProperties(
    mass: number,
    centerOfMass: Vec3Like,
    principalAngularInertia: Vec3Like,
    frame: RotationLike,
  ): ColliderDescLike;
}

export interface ColliderLike {
  readonly handle: number;
}

export interface RigidBodyLike {
  translation(): Vec3Like;
  rotation(): RotationLike;
  linvel(): Vec3Like;
  angvel(): Vec3Like;
  mass(): number;
  setTranslation(position: Vec3Like, wakeUp: boolean): void;
  setRotation(rotation: RotationLike, wakeUp: boolean): void;
  setLinvel(velocity: Vec3Like, wakeUp: boolean): void;
  setAngvel(velocity: Vec3Like, wakeUp: boolean): void;
  setEnabled(enabled: boolean): void;
  applyTorqueImpulse(impulse: Vec3Like, wakeUp: boolean): void;
  wakeUp(): void;
  isSleeping(): boolean;
}

/** The subset of `DynamicRayCastVehicleController` used here. */
export interface WheelControllerLike {
  updateVehicle(deltaSeconds: number): void;
  currentVehicleSpeed(): number;
  addWheel(
    chassisConnection: Vec3Like,
    direction: Vec3Like,
    axle: Vec3Like,
    suspensionRestLength: number,
    radius: number,
  ): void;
  numWheels(): number;
  setWheelEngineForce(index: number, force: number): void;
  setWheelBrake(index: number, impulse: number): void;
  setWheelSteering(index: number, angle: number): void;
  setWheelRadius(index: number, radius: number): void;
  setWheelSuspensionStiffness(index: number, stiffness: number): void;
  setWheelSuspensionCompression(index: number, damping: number): void;
  setWheelSuspensionRelaxation(index: number, damping: number): void;
  setWheelMaxSuspensionForce(index: number, force: number): void;
  setWheelMaxSuspensionTravel(index: number, travel: number): void;
  setWheelFrictionSlip(index: number, slip: number): void;
  setWheelSideFrictionStiffness(index: number, stiffness: number): void;
  wheelIsInContact(index: number): boolean;
  wheelGroundObject?(index: number): ColliderLike | null;
  wheelSuspensionLength(index: number): number | null;
  wheelRotation(index: number): number | null;
  wheelSteering(index: number): number | null;
  wheelContactPoint(index: number, target?: Vec3Like): Vec3Like | null;
  wheelContactNormal(index: number, target?: Vec3Like): Vec3Like | null;
}

export interface RayLike {
  readonly origin: Vec3Like;
  readonly dir: Vec3Like;
}

export interface RayHitLike {
  readonly timeOfImpact: number;
}

/** The subset of `RAPIER.World` used here. The caller steps the world. */
export interface VehicleWorldLike {
  timestep: number;
  createRigidBody(desc: RigidBodyDescLike): RigidBodyLike;
  createCollider(desc: ColliderDescLike, parent?: RigidBodyLike): ColliderLike;
  createVehicleController(chassis: RigidBodyLike): WheelControllerLike;
  removeVehicleController(controller: WheelControllerLike): void;
  removeRigidBody(body: RigidBodyLike): void;
  castRay(ray: RayLike, maxToi: number, solid: boolean): RayHitLike | null;
  contactPairsWith(collider: ColliderLike, callback: (other: ColliderLike) => void): void;
  step(): void;
  /** Present on a real Rapier world; used by the local fixture teardown. */
  free?(): void;
}

/** The Rapier module namespace, injected once by the caller. */
export interface VehiclePhysicsRuntime {
  readonly RigidBodyDesc: {
    dynamic(): RigidBodyDescLike;
    fixed(): RigidBodyDescLike;
  };
  readonly ColliderDesc: {
    cuboid(halfX: number, halfY: number, halfZ: number): ColliderDescLike;
  };
  readonly Ray: new (origin: Vec3Like, direction: Vec3Like) => RayLike;
  readonly World: new (gravity: Vec3Like) => VehicleWorldLike;
}
