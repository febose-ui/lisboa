import type {
  EventBus,
  Vec3,
  Vehicle,
  VehicleInputs,
  VehicleSpawn,
  VehicleState,
} from "../contracts";
import {
  clamp,
  clamp01,
  dot,
  addScaled,
  quaternionFromAngles,
  forwardFromRotation,
  headingFromRotation,
  quaternionFromYaw,
  rightFromRotation,
  upFromRotation,
} from "./math";
import type {
  RigidBodyLike,
  RotationLike,
  VehiclePhysicsRuntime,
  VehicleWorldLike,
  WheelControllerLike,
} from "./physics";
import {
  brakedWheelTotal,
  chassisDensity,
  drivenWheelTotal,
  type VehicleSpec,
  type VehicleWheelSpec,
} from "./specs";

export interface WheelPose {
  readonly index: number;
  readonly spec: VehicleWheelSpec;
  readonly contact: boolean;
  readonly contactColliderHandle?: number;
  readonly suspensionLength: number;
  /** Raycast vehicle steering angle in radians. */
  readonly steering: number;
  /** Accumulated wheel spin in radians. */
  readonly rotation: number;
  readonly contactPoint: Vec3 | null;
  readonly contactNormal: Vec3 | null;
}

/**
 * Renderer-facing pose. `position` is the chassis centre (the physics body
 * origin); `groundPosition` is the contract `VehicleState.position`.
 */
export interface VehiclePose {
  readonly position: Vec3;
  readonly groundPosition: Vec3;
  readonly rotation: {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly w: number;
  };
  readonly forward: Vec3;
  readonly up: Vec3;
  readonly right: Vec3;
  readonly speedMps: number;
  readonly wheels: readonly WheelPose[];
}

/** A dent in chassis-local space (metres): where it hit and how deep. */
export interface VehicleDent {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Unit direction the panel is pushed in (local, horizontal). */
  readonly nx: number;
  readonly nz: number;
  readonly depth: number;
}

export interface VehicleImpact {
  /** Velocity change beyond normal driving in that step, m/s. */
  readonly speed: number;
  /** Simulated seconds since spawn when it happened. */
  readonly time: number;
  readonly local: { readonly x: number; readonly z: number };
}

/** Speed change in one step (m/s) above which a hit counts as an impact. */
export const IMPACT_THRESHOLD_MPS = 2.5;
/** Integrity lost per m/s of impact above the threshold, for a 1150 kg car. */
export const DAMAGE_PER_MPS = 0.035;
/** Below this integrity the engine loses power and smokes. */
export const SMOKE_INTEGRITY = 0.4;

export interface VehicleHandle extends Vehicle {
  readonly id: string;
  readonly type: VehicleSpec["type"];
  readonly spec: VehicleSpec;
  readonly pose: VehiclePose;
  readonly horn: boolean;
  /** True while the brakes are on, whichever control applied them. */
  readonly braking: boolean;
  readonly disposed: boolean;
  /** Suspend a parked chassis while its terrain colliders are streamed out. */
  setGroundLoaded(loaded: boolean): void;
  /** Reduces integrity by `amount`; returns the new 0..1 value. */
  damage(amount: number): number;
  repair(): void;
  /** Teleports the chassis and clears its velocity. `position` is a ground point. */
  reset(position: Vec3, heading: number): void;
  /**
   * Surface grip multiplier applied to every tyre: 1 for dry asphalt, about
   * 0.8 wet asphalt, 0.8 dry calçada, 0.55 wet calçada.
   */
  setGrip(scale: number): void;
  readonly grip: number;
  /** Sideways sliding speed at the chassis, m/s: drives skid marks and squeal. */
  readonly slipMps: number;
  /** Increments for every impact; compare against a stored count. */
  readonly impactCount: number;
  readonly lastImpact: VehicleImpact | undefined;
  readonly dents: readonly VehicleDent[];
  /** Integrity hit zero: the engine is dead. */
  readonly wrecked: boolean;
}

export interface VehicleInternals {
  readonly world: VehicleWorldLike;
  readonly physics: VehiclePhysicsRuntime;
  readonly events: EventBus;
  readonly stateEventIntervalSeconds: number;
  readonly onHorn?: (vehicle: VehicleHandle) => void;
}

/** Shoulder room someone needs to stand beside the car. */
const PERSON_RADIUS = 0.36;

interface MutableVec3 {
  x: number;
  y: number;
  z: number;
}

interface MutableWheelPose {
  index: number;
  spec: VehicleWheelSpec;
  contact: boolean;
  contactColliderHandle: number | undefined;
  suspensionLength: number;
  steering: number;
  rotation: number;
  contactPoint: MutableVec3 | null;
  contactNormal: MutableVec3 | null;
}

interface MutablePose {
  position: MutableVec3;
  groundPosition: MutableVec3;
  rotation: { x: number; y: number; z: number; w: number };
  forward: MutableVec3;
  up: MutableVec3;
  right: MutableVec3;
  speedMps: number;
  wheels: MutableWheelPose[];
}

interface MutableInputs {
  throttle: number;
  steering: number;
  brake: number;
  handbrake: boolean;
  horn: boolean;
}

const NEUTRAL_INPUTS: MutableInputs = {
  throttle: 0,
  steering: 0,
  brake: 0,
  handbrake: false,
  horn: false,
};

function finite(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback;
}

function cloneVec3(vector: { x: number; y: number; z: number }): Vec3 {
  return { x: vector.x, y: vector.y, z: vector.z };
}

export class RapierVehicle implements VehicleHandle {
  readonly spec: VehicleSpec;
  private readonly spawnId: string;
  private readonly world: VehicleWorldLike;
  private readonly physics: VehiclePhysicsRuntime;
  private readonly events: EventBus;
  private readonly body: RigidBodyLike;
  private readonly controller: WheelControllerLike;
  private readonly onHorn?: (vehicle: VehicleHandle) => void;
  private readonly stateEventInterval: number;

  private readonly inputs: MutableInputs = { ...NEUTRAL_INPUTS };
  private brakingFlag = false;
  private driverId: string | null = null;
  private integrity = 1;
  private stateAccumulator = 0;
  private disposedFlag = false;
  private suspended = false;
  private lastSteerAngle = 0;
  private leanAngle = 0;
  /** Wheels in a single line have nothing to stop them toppling, except a rider. */
  private readonly balances: boolean;
  /** Smoothed steering input, −1..1. */
  private steerState = 0;
  private gripScale = 1;
  private longitudinalAccel = 0;
  private previousSpeed = 0;
  private readonly previousVelocity: MutableVec3 = { x: 0, y: 0, z: 0 };
  private hasPreviousVelocity = false;
  private slip = 0;
  private time = 0;
  private impacts = 0;
  private impact: VehicleImpact | undefined;
  private dentList: VehicleDent[] = [];
  private cachedState: VehicleState | null = null;
  private cachedPose: VehiclePose | null = null;
  private readonly poseValue: MutablePose = {
    position: { x: 0, y: 0, z: 0 },
    groundPosition: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0, w: 1 },
    forward: { x: 0, y: 0, z: -1 },
    up: { x: 0, y: 1, z: 0 },
    right: { x: 1, y: 0, z: 0 },
    speedMps: 0,
    wheels: [],
  };
  private readonly poseWheels: MutableWheelPose[] = [];
  private readonly poseContactPoints: MutableVec3[] = [];
  private readonly poseContactNormals: MutableVec3[] = [];
  private readonly driveShares: Float64Array;
  private readonly brakeShares: Float64Array;
  private readonly rearBrakeShares: Float64Array;
  private readonly lastSlip: Float64Array;
  private readonly lastSide: Float64Array;
  private readonly lastEngine: Float64Array;
  private readonly lastBrake: Float64Array;
  private readonly lastSteer: Float64Array;

  constructor(spawn: VehicleSpawn, spec: VehicleSpec, internals: VehicleInternals) {
    this.spawnId = spawn.id;
    this.spec = spec;
    this.balances = spec.wheels.every((wheel) => wheel.x === 0);
    this.world = internals.world;
    this.physics = internals.physics;
    this.events = internals.events;
    this.onHorn = internals.onHorn;
    this.stateEventInterval = Math.max(0, internals.stateEventIntervalSeconds);

    const center = {
      x: spawn.position.x,
      y: spawn.position.y + spec.rideHeight,
      z: spawn.position.z,
    };
    const bodyDesc = this.physics.RigidBodyDesc.dynamic()
      .setTranslation(center.x, center.y, center.z)
      .setRotation(quaternionFromYaw(spawn.heading))
      .setLinearDamping(0.02)
      .setAngularDamping(0.4)
      .setCanSleep(false)
      .setCcdEnabled(true);
    this.body = this.world.createRigidBody(bodyDesc);
    const colliderDesc = this.physics.ColliderDesc.cuboid(
      spec.halfExtents.x,
      spec.halfExtents.y,
      spec.halfExtents.z,
    )
      .setDensity(chassisDensity(spec))
      .setFriction(0.55)
      .setRestitution(0.05);
    this.world.createCollider(colliderDesc, this.body);

    this.controller = this.world.createVehicleController(this.body);
    // Rapier defaults the forward axis to X. Its +Z axis is the contract -Z.
    // The setter is exposed as a writable property in 0.21.
    (this.controller as unknown as { setIndexForwardAxis: number }).setIndexForwardAxis = 2;

    for (const wheel of spec.wheels) {
      this.controller.addWheel(
        { x: wheel.x, y: wheel.y, z: wheel.z },
        { x: 0, y: -1, z: 0 },
        { x: -1, y: 0, z: 0 },
        spec.suspension.restLength,
        wheel.radius,
      );
    }
    const wheelCount = spec.wheels.length;
    this.driveShares = new Float64Array(wheelCount);
    this.brakeShares = new Float64Array(wheelCount);
    this.rearBrakeShares = new Float64Array(wheelCount);
    const driveTotal = drivenWheelTotal(spec);
    const brakeTotal = brakedWheelTotal(spec);
    let rearBrakeTotal = 0;
    for (const wheel of spec.wheels) if (wheel.z > 0) rearBrakeTotal += wheel.brake;
    for (let index = 0; index < wheelCount; index++) {
      const wheel = spec.wheels[index]!;
      this.driveShares[index] = driveTotal > 0 ? wheel.drive / driveTotal : 0;
      this.brakeShares[index] = brakeTotal > 0 ? wheel.brake / brakeTotal : 0;
      this.rearBrakeShares[index] =
        wheel.z > 0 && rearBrakeTotal > 0 ? wheel.brake / rearBrakeTotal : 0;
    }
    this.lastSlip = new Float64Array(wheelCount).fill(Number.NaN);
    this.lastSide = new Float64Array(wheelCount).fill(Number.NaN);
    this.lastEngine = new Float64Array(wheelCount).fill(Number.NaN);
    this.lastBrake = new Float64Array(wheelCount).fill(Number.NaN);
    this.lastSteer = new Float64Array(wheelCount).fill(Number.NaN);
    for (let index = 0; index < spec.wheels.length; index++) {
      this.controller.setWheelSuspensionStiffness(index, spec.suspension.stiffness);
      this.controller.setWheelSuspensionCompression(index, spec.suspension.compression);
      this.controller.setWheelSuspensionRelaxation(index, spec.suspension.relaxation);
      this.controller.setWheelMaxSuspensionForce(index, spec.suspension.maxForce);
      this.controller.setWheelMaxSuspensionTravel(index, spec.suspension.maxTravel);
      this.controller.setWheelFrictionSlip(index, spec.suspension.frictionSlip);
      this.controller.setWheelSideFrictionStiffness(index, spec.suspension.sideFriction);
    }
    this.applyWheelForces(0, 0, false);
  }

  get id(): string {
    return this.spawnId;
  }

  get type(): VehicleSpec["type"] {
    return this.spec.type;
  }

  get state(): VehicleState {
    if (this.disposedFlag && this.cachedState) return this.cachedState;
    // State is queried on every physics tick by traffic AI. Wheel contacts
    // are only needed by the renderer and should not be read across WASM here.
    const center = this.body.translation();
    const rotation = this.body.rotation();
    const velocity = cloneVec3(this.body.linvel());
    const up = upFromRotation(rotation);
    this.cachedState = {
      id: this.spawnId,
      type: this.spec.type,
      position: {
        x: center.x - up.x * this.spec.rideHeight,
        y: center.y - up.y * this.spec.rideHeight,
        z: center.z - up.z * this.spec.rideHeight,
      },
      heading: headingFromRotation(rotation),
      speedMps: dot(velocity, forwardFromRotation(rotation)),
      velocity,
      integrity: this.integrity,
      driverId: this.driverId,
    };
    return this.cachedState;
  }

  get braking(): boolean {
    return this.brakingFlag;
  }

  get pose(): VehiclePose {
    if (this.disposedFlag && this.cachedPose) return this.cachedPose;
    const translation = this.body.translation();
    const rotation = this.body.rotation();
    const forward = forwardFromRotation(rotation);
    const up = upFromRotation(rotation);
    const right = rightFromRotation(rotation);
    const pose = this.poseValue;
    pose.position.x = translation.x;
    pose.position.y = translation.y;
    pose.position.z = translation.z;
    pose.groundPosition.x = translation.x - up.x * this.spec.rideHeight;
    pose.groundPosition.y = translation.y - up.y * this.spec.rideHeight;
    pose.groundPosition.z = translation.z - up.z * this.spec.rideHeight;
    pose.rotation.x = rotation.x;
    pose.rotation.y = rotation.y;
    pose.rotation.z = rotation.z;
    pose.rotation.w = rotation.w;
    pose.forward.x = forward.x;
    pose.forward.y = forward.y;
    pose.forward.z = forward.z;
    pose.up.x = up.x;
    pose.up.y = up.y;
    pose.up.z = up.z;
    pose.right.x = right.x;
    pose.right.y = right.y;
    pose.right.z = right.z;
    pose.speedMps = dot(this.body.linvel(), forward);
    const wheels = pose.wheels;
    for (let index = 0; index < this.spec.wheels.length; index++) {
      const wheelSpec = this.spec.wheels[index]!;
      let wheel = this.poseWheels[index];
      if (!wheel) {
        wheel = {
          index,
          spec: wheelSpec,
          contact: false,
          contactColliderHandle: undefined,
          suspensionLength: 0,
          steering: 0,
          rotation: 0,
          contactPoint: null,
          contactNormal: null,
        };
        this.poseWheels[index] = wheel;
      }
      const contact = this.controller.wheelIsInContact(index);
      const pointTarget = (this.poseContactPoints[index] ??= { x: 0, y: 0, z: 0 });
      const normalTarget = (this.poseContactNormals[index] ??= { x: 0, y: 1, z: 0 });
      const point = contact ? this.controller.wheelContactPoint(index, pointTarget) : null;
      const normal = contact ? this.controller.wheelContactNormal(index, normalTarget) : null;
      wheel.contact = contact;
      wheel.contactColliderHandle = contact
        ? this.controller.wheelGroundObject?.(index)?.handle
        : undefined;
      wheel.suspensionLength =
        this.controller.wheelSuspensionLength(index) ?? this.spec.suspension.restLength;
      wheel.steering = this.controller.wheelSteering(index) ?? 0;
      wheel.rotation = this.controller.wheelRotation(index) ?? 0;
      wheel.contactPoint = point ? pointTarget : null;
      wheel.contactNormal = normal ? normalTarget : null;
      wheels[index] = wheel;
    }
    wheels.length = this.spec.wheels.length;
    this.cachedPose = pose as unknown as VehiclePose;
    return this.cachedPose;
  }

  get horn(): boolean {
    return this.inputs.horn;
  }

  get disposed(): boolean {
    return this.disposedFlag;
  }

  setGroundLoaded(loaded: boolean): void {
    if (this.disposedFlag || loaded === !this.suspended || (!loaded && this.driverId !== null))
      return;
    this.suspended = !loaded;
    this.body.setEnabled(loaded);
    if (loaded) this.body.wakeUp();
  }

  enter(actorId: string): boolean {
    if (this.disposedFlag || this.suspended || this.driverId !== null) return false;
    this.driverId = actorId;
    this.body.wakeUp();
    this.events.emit("vehicle:enter", { actorId, vehicleId: this.spawnId });
    this.emitState();
    return true;
  }

  exit(actorId: string): Vec3 | undefined {
    if (this.disposedFlag || this.driverId !== actorId) return undefined;
    this.driverId = null;
    this.inputs.throttle = 0;
    this.inputs.steering = 0;
    this.inputs.brake = 0;
    this.inputs.handbrake = false;
    this.inputs.horn = false;
    this.brakingFlag = false;
    this.events.emit("vehicle:exit", { actorId, vehicleId: this.spawnId });
    this.emitState();
    return this.exitPoint();
  }

  setInputs(inputs: VehicleInputs): void {
    const hornStarted = Boolean(inputs.horn) && !this.inputs.horn;
    this.inputs.throttle = clamp(finite(inputs.throttle), -1, 1);
    this.inputs.steering = clamp(finite(inputs.steering), -1, 1);
    this.inputs.brake = clamp01(finite(inputs.brake));
    this.inputs.handbrake = Boolean(inputs.handbrake);
    this.inputs.horn = Boolean(inputs.horn);
    if (hornStarted) this.onHorn?.(this);
  }

  step(deltaSeconds: number): void {
    if (this.disposedFlag || this.suspended || !(deltaSeconds > 0)) return;
    // A long frame (tab restore) must not explode the raycast suspension. The
    // world owner should clamp its fixed step to the same range.
    const dt = Math.min(deltaSeconds, 0.05);
    this.time += dt;
    const velocity = this.body.linvel();
    const rotation = this.body.rotation();
    const forward = forwardFromRotation(rotation);
    const right = rightFromRotation(rotation);
    const speed = dot(velocity, forward);
    const inputs = this.inputs;
    this.detectImpact(velocity, rotation, dt);
    this.slip = dot(velocity, right);
    // Low-passed longitudinal acceleration drives the weight transfer.
    const accel = (speed - this.previousSpeed) / dt;
    this.previousSpeed = speed;
    this.longitudinalAccel +=
      (clamp(accel, -15, 15) - this.longitudinalAccel) * Math.min(1, dt * 8);

    const wrecked = this.integrity <= 0;
    // A damaged engine loses power; a wreck has none.
    const power = wrecked ? 0 : this.integrity < SMOKE_INTEGRITY ? 0.45 + this.integrity : 1;
    let engineForce = 0;
    let brakeImpulse = inputs.brake * this.spec.brakeImpulse;
    if (inputs.throttle > 0) {
      if (speed < -0.4) {
        brakeImpulse = Math.max(brakeImpulse, inputs.throttle * this.spec.brakeImpulse);
      } else {
        const taper = 1 - clamp01(speed / this.spec.maxSpeed);
        engineForce = -inputs.throttle * this.spec.maxEngineForce * taper * power;
      }
    } else if (inputs.throttle < 0) {
      if (speed > 0.4) {
        brakeImpulse = Math.max(brakeImpulse, -inputs.throttle * this.spec.brakeImpulse);
      } else {
        const reverseCap = Math.max(1, this.spec.maxSpeed * 0.35);
        const taper = 1 - clamp01(-speed / reverseCap);
        engineForce = -inputs.throttle * this.spec.maxReverseForce * taper * power;
      }
    }
    // Rapier's raycast wheels never lock, so braking is limited here: the
    // pedal gives about 7.5 m/s² on dry asphalt and proportionally less on
    // wet stone. Hill hold and the handbrake are not grip-scaled.
    brakeImpulse *= Math.min(1, this.gripScale);
    // Hill hold: with no pedal pressed at a near standstill the brakes hold
    // the car, so it neither rolls back on a Lisbon hill nor creeps away.
    // Pressing the throttle releases it in the same step, so starts are clean.
    if (inputs.throttle === 0 && Math.abs(speed) < 0.6 && !inputs.handbrake) {
      brakeImpulse = Math.max(brakeImpulse, this.spec.brakeImpulse * 0.6);
    }
    // Wrecks keep rolling slowly to a halt rather than skating.
    if (wrecked) brakeImpulse = Math.max(brakeImpulse, this.spec.brakeImpulse * 0.15);

    const speedRatio = clamp01(Math.abs(speed) / this.spec.maxSpeed);
    // Steering winds on progressively, slower at speed, and self-centres faster.
    const target = inputs.steering;
    const centring = Math.abs(target) < Math.abs(this.steerState) || target * this.steerState < 0;
    const rate = (centring ? 6 : 4.2) * (1 - 0.45 * speedRatio);
    const delta = target - this.steerState;
    // AI drivers already plan smooth steering; only a human's keys are eased.
    this.steerState =
      this.driverId === null ? target : this.steerState + clamp(delta, -rate * dt, rate * dt);
    const maxSteer =
      this.spec.maxSteerLowSpeed +
      (this.spec.maxSteerHighSpeed - this.spec.maxSteerLowSpeed) * speedRatio;
    this.lastSteerAngle = -this.steerState * maxSteer;

    this.brakingFlag = inputs.handbrake || brakeImpulse > this.spec.brakeImpulse * 0.05;
    this.applyGrip(inputs.handbrake && Math.abs(speed) > 1.5);
    this.applyWheelForces(engineForce, brakeImpulse, inputs.handbrake);
    this.controller.updateVehicle(dt);
    if (this.balances) this.balance(dt, speed);

    this.stateAccumulator += dt;
    if (this.stateEventInterval === 0 || this.stateAccumulator >= this.stateEventInterval) {
      this.stateAccumulator = 0;
      this.emitState();
    }
  }

  /** The rider's job: hold the bike up, and lean it into the turn. */
  private balance(dt: number, speed: number): void {
    const forward = forwardFromRotation(this.body.rotation());
    const spin = this.body.angvel();
    const lean = clamp(Math.atan((speed * spin.y) / 9.81), -0.55, 0.55);
    this.leanAngle += (lean - this.leanAngle) * Math.min(1, dt * 6);
    const heading = Math.atan2(-forward.x, -forward.z);
    const pitch = clamp(Math.asin(clamp(forward.y, -1, 1)), -0.6, 0.6);
    this.body.setRotation(quaternionFromAngles(heading, pitch, this.leanAngle), true);
    // Drop the spin about the direction of travel; keep steering and pitch.
    const roll = dot(spin, forward);
    this.body.setAngvel(addScaled(spin, forward, -roll), true);
  }

  get grip(): number {
    return this.gripScale;
  }

  setGrip(scale: number): void {
    if (Number.isFinite(scale)) this.gripScale = clamp(scale, 0.2, 1.5);
  }

  get slipMps(): number {
    return this.slip;
  }

  get impactCount(): number {
    return this.impacts;
  }

  get lastImpact(): VehicleImpact | undefined {
    return this.impact;
  }

  get dents(): readonly VehicleDent[] {
    return this.dentList;
  }

  get wrecked(): boolean {
    return this.integrity <= 0;
  }

  /**
   * An impact is a change in velocity in one step that braking, the engine
   * and gravity cannot explain. It costs integrity scaled by mass (a van
   * shrugs off what crumples a hatchback) and leaves a dent where it hit.
   */
  private detectImpact(velocity: Vec3, rotation: RotationLike, dt: number): void {
    const previous = this.previousVelocity;
    const hadPrevious = this.hasPreviousVelocity;
    const dx = hadPrevious ? velocity.x - previous.x : 0;
    const dz = hadPrevious ? velocity.z - previous.z : 0;
    // Landings count for less than walls: suspension absorbs most of them.
    const dy = hadPrevious ? Math.max(0, velocity.y - previous.y) * 0.3 : 0;
    previous.x = velocity.x;
    previous.y = velocity.y;
    previous.z = velocity.z;
    this.hasPreviousVelocity = true;
    if (!hadPrevious) return;
    const change = Math.hypot(dx, dz, dy) - 14 * dt;
    if (change < IMPACT_THRESHOLD_MPS) return;
    const forward = forwardFromRotation(rotation);
    const right = rightFromRotation(rotation);
    // The hit pushes the car away from the contact, so the dent faces −Δv.
    const lx = -(dx * right.x + dz * right.z);
    // Local +Z is backwards, so the contact side along Z is +Δv·forward.
    const lz = dx * forward.x + dz * forward.z;
    const length = Math.hypot(lx, lz);
    const nx = length > 0.25 ? lx / length : 0;
    const nz = length > 0.25 ? lz / length : 0;
    this.impacts++;
    this.impact = { speed: change, time: this.time, local: { x: nx, z: nz } };
    const massScale = clamp(1150 / this.spec.mass, 0.25, 1.5);
    this.damage((change - IMPACT_THRESHOLD_MPS) * DAMAGE_PER_MPS * massScale + 0.01);
    if (length > 0.25) {
      const h = this.spec.halfExtents;
      // Project the hit direction onto the chassis box surface.
      const scale = Math.min(
        h.x / Math.max(1e-3, Math.abs(nx)),
        h.z / Math.max(1e-3, Math.abs(nz)),
      );
      this.dentList.push({
        x: nx * scale,
        y: 0,
        z: nz * scale,
        nx: -nx,
        nz: -nz,
        depth: clamp(change * 0.012, 0.03, 0.22),
      });
      if (this.dentList.length > 12) this.dentList.shift();
    }
  }

  /**
   * Tyre grip per wheel: the surface, then weight transfer (braking loads the
   * front and lightens the rear, so lifting mid-corner tucks the nose in),
   * then the handbrake, which lets the rear slide.
   */
  private applyGrip(handbrakeSlide: boolean): void {
    const load = clamp(-this.longitudinalAccel / 9.81, -0.35, 0.6);
    const base = this.spec.suspension;
    for (let index = 0; index < this.spec.wheels.length; index++) {
      const wheel = this.spec.wheels[index]!;
      const rear = wheel.z > 0;
      const transfer = rear ? 1 - 0.45 * load : 1 + 0.45 * load;
      let slipScale = this.gripScale * transfer;
      let sideScale = this.gripScale * transfer;
      if (rear && handbrakeSlide) {
        slipScale *= 0.6;
        sideScale *= 0.3;
      }
      const slip = base.frictionSlip * slipScale;
      const side = base.sideFriction * sideScale;
      if (this.lastSlip[index] !== slip) {
        this.lastSlip[index] = slip;
        this.controller.setWheelFrictionSlip(index, slip);
      }
      if (this.lastSide[index] !== side) {
        this.lastSide[index] = side;
        this.controller.setWheelSideFrictionStiffness(index, side);
      }
    }
  }

  damage(amount: number): number {
    if (this.disposedFlag || !Number.isFinite(amount) || amount <= 0) return this.integrity;
    this.integrity = clamp01(this.integrity - amount);
    this.emitState();
    return this.integrity;
  }

  repair(): void {
    if (this.disposedFlag) return;
    this.integrity = 1;
    this.dentList = [];
    this.emitState();
  }

  reset(position: Vec3, heading: number): void {
    if (this.disposedFlag) return;
    this.setGroundLoaded(true);
    this.body.setTranslation(
      { x: position.x, y: position.y + this.spec.rideHeight, z: position.z },
      true,
    );
    this.body.setRotation(quaternionFromYaw(heading), true);
    this.leanAngle = 0;
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.inputs.throttle = 0;
    this.inputs.steering = 0;
    this.inputs.brake = 0;
    this.inputs.handbrake = false;
    this.inputs.horn = false;
    this.brakingFlag = false;
    this.steerState = 0;
    this.hasPreviousVelocity = false;
    this.previousSpeed = 0;
    this.longitudinalAccel = 0;
    this.body.wakeUp();
    this.emitState();
  }

  /** Called by the system. Removes the controller before the chassis body. */
  dispose(): void {
    if (this.disposedFlag) return;
    if (this.driverId !== null) {
      this.events.emit("vehicle:exit", { actorId: this.driverId, vehicleId: this.spawnId });
      this.driverId = null;
    }
    // Keep the last readable snapshot for callers that still hold the handle.
    this.cachedState = this.state;
    this.cachedPose = this.pose;
    this.disposedFlag = true;
    this.world.removeVehicleController(this.controller);
    this.world.removeRigidBody(this.body);
  }

  private applyWheelForces(engineForce: number, brakeImpulse: number, handbrake: boolean): void {
    for (let index = 0; index < this.spec.wheels.length; index++) {
      const wheel = this.spec.wheels[index]!;
      let wheelBrake = brakeImpulse * this.brakeShares[index]!;
      if (handbrake && wheel.z > 0)
        wheelBrake += this.spec.handbrakeImpulse * this.rearBrakeShares[index]!;
      const force = engineForce * this.driveShares[index]!;
      const steer = wheel.steer ? this.lastSteerAngle : 0;
      if (this.lastEngine[index] !== force) {
        this.lastEngine[index] = force;
        this.controller.setWheelEngineForce(index, force);
      }
      if (this.lastBrake[index] !== wheelBrake) {
        this.lastBrake[index] = wheelBrake;
        this.controller.setWheelBrake(index, wheelBrake);
      }
      if (this.lastSteer[index] !== steer) {
        this.lastSteer[index] = steer;
        this.controller.setWheelSteering(index, steer);
      }
    }
  }

  private emitState(): void {
    this.events.emit("vehicle:state", this.state);
  }

  /** A free spot beside the car: right, left, behind, then in front. */
  private exitPoint(): Vec3 {
    const { groundPosition: from, right, forward } = this.pose;
    const { x: halfWidth, z: halfLength } = this.spec.halfExtents;
    const level = (axis: Vec3, sign: number) => {
      const length = Math.hypot(axis.x, axis.z);
      return length < 0.3
        ? undefined
        : { x: (sign * axis.x) / length, y: 0, z: (sign * axis.z) / length };
    };
    const spots = [
      { direction: level(right, 1), offset: halfWidth + 1 },
      { direction: level(right, -1), offset: halfWidth + 1 },
      { direction: level(forward, -1), offset: halfLength + 0.8 },
      { direction: level(forward, 1), offset: halfLength + 0.8 },
    ];
    const free = spots.find(
      ({ direction, offset }) => direction && this.isClear(from, direction, offset),
    );
    const direction = free?.direction ?? spots[0]!.direction ?? { x: 1, y: 0, z: 0 };
    const offset = free?.offset ?? spots[0]!.offset;
    const x = from.x + direction.x * offset;
    const z = from.z + direction.z * offset;
    const originY = from.y + 2;
    const ray = new this.physics.Ray({ x, y: originY, z }, { x: 0, y: -1, z: 0 });
    const hit = this.world.castRay(ray, 4, true);
    return { x, y: hit ? originY - hit.timeOfImpact : from.y, z };
  }

  /** True when nothing solid stands between the car and a spot next to it. */
  private isClear(from: Vec3, direction: Vec3, offset: number): boolean {
    const reach = offset + PERSON_RADIUS;
    for (const height of [0.7, 1.5]) {
      for (const aside of [-PERSON_RADIUS, 0, PERSON_RADIUS]) {
        const origin = {
          x: from.x - direction.z * aside,
          y: from.y + height,
          z: from.z + direction.x * aside,
        };
        const ray = new this.physics.Ray(origin, direction);
        if (
          this.world.castRay(ray, reach, true, undefined, undefined, undefined, this.body) !== null
        )
          return false;
      }
    }
    return true;
  }
}
