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
}

export interface VehicleInternals {
  readonly world: VehicleWorldLike;
  readonly physics: VehiclePhysicsRuntime;
  readonly events: EventBus;
  readonly stateEventIntervalSeconds: number;
  readonly onHorn?: (vehicle: VehicleHandle) => void;
}

/** Below this speed a car with no pedal pressed holds itself, in m/s. */
const HOLD_SPEED = 0.7;
/** Shoulder room someone needs to stand beside the car. */
const PERSON_RADIUS = 0.36;

const NEUTRAL_INPUTS: VehicleInputs = {
  throttle: 0,
  steering: 0,
  brake: 0,
  handbrake: false,
  horn: false,
};

function finite(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback;
}

function normalizeInputs(inputs: VehicleInputs): VehicleInputs {
  return {
    throttle: clamp(finite(inputs.throttle), -1, 1),
    steering: clamp(finite(inputs.steering), -1, 1),
    brake: clamp01(finite(inputs.brake)),
    handbrake: Boolean(inputs.handbrake),
    horn: Boolean(inputs.horn),
  };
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

  private inputs: VehicleInputs = NEUTRAL_INPUTS;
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
  private cachedState: VehicleState | null = null;
  private cachedPose: VehiclePose | null = null;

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
    const center = cloneVec3(translation);
    const groundPosition = {
      x: center.x - up.x * this.spec.rideHeight,
      y: center.y - up.y * this.spec.rideHeight,
      z: center.z - up.z * this.spec.rideHeight,
    };
    const wheels: WheelPose[] = [];
    for (let index = 0; index < this.spec.wheels.length; index++) {
      const wheelSpec = this.spec.wheels[index]!;
      const contactPoint = this.controller.wheelContactPoint(index);
      const contactNormal = this.controller.wheelContactNormal(index);
      wheels.push({
        index,
        spec: wheelSpec,
        contact: this.controller.wheelIsInContact(index),
        contactColliderHandle: this.controller.wheelGroundObject?.(index)?.handle,
        suspensionLength:
          this.controller.wheelSuspensionLength(index) ?? this.spec.suspension.restLength,
        steering: this.controller.wheelSteering(index) ?? 0,
        rotation: this.controller.wheelRotation(index) ?? 0,
        contactPoint: contactPoint ? cloneVec3(contactPoint) : null,
        contactNormal: contactNormal ? cloneVec3(contactNormal) : null,
      });
    }
    this.cachedPose = {
      position: center,
      groundPosition,
      rotation: { x: rotation.x, y: rotation.y, z: rotation.z, w: rotation.w },
      forward,
      up,
      right,
      speedMps: dot(this.body.linvel(), forward),
      wheels,
    };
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
    this.inputs = NEUTRAL_INPUTS;
    this.brakingFlag = false;
    this.events.emit("vehicle:exit", { actorId, vehicleId: this.spawnId });
    this.emitState();
    return this.exitPoint();
  }

  setInputs(inputs: VehicleInputs): void {
    const next = normalizeInputs(inputs);
    const hornStarted = next.horn && !this.inputs.horn;
    this.inputs = next;
    if (hornStarted) this.onHorn?.(this);
  }

  step(deltaSeconds: number): void {
    if (this.disposedFlag || this.suspended || !(deltaSeconds > 0)) return;
    // A long frame (tab restore) must not explode the raycast suspension. The
    // world owner should clamp its fixed step to the same range.
    const dt = Math.min(deltaSeconds, 0.05);
    const velocity = this.body.linvel();
    const rotation = this.body.rotation();
    const forward = forwardFromRotation(rotation);
    const speed = dot(velocity, forward);
    const inputs = this.inputs;

    let engineForce = 0;
    let brakeImpulse = inputs.brake * this.spec.brakeImpulse;
    if (inputs.throttle > 0) {
      if (speed < -0.4) {
        brakeImpulse = Math.max(brakeImpulse, inputs.throttle * this.spec.brakeImpulse);
      } else {
        const taper = 1 - clamp01(speed / this.spec.maxSpeed);
        engineForce = -inputs.throttle * this.spec.maxEngineForce * taper;
      }
    } else if (inputs.throttle < 0) {
      if (speed > 0.4) {
        brakeImpulse = Math.max(brakeImpulse, -inputs.throttle * this.spec.brakeImpulse);
      } else {
        const reverseCap = Math.max(1, this.spec.maxSpeed * 0.35);
        const taper = 1 - clamp01(-speed / reverseCap);
        engineForce = -inputs.throttle * this.spec.maxReverseForce * taper;
      }
    }

    const speedRatio = clamp01(Math.abs(speed) / this.spec.maxSpeed);
    const maxSteer =
      this.spec.maxSteerLowSpeed +
      (this.spec.maxSteerHighSpeed - this.spec.maxSteerLowSpeed) * speedRatio;
    this.lastSteerAngle = -inputs.steering * maxSteer;

    this.brakingFlag = inputs.handbrake || brakeImpulse > this.spec.brakeImpulse * 0.05;
    // Hold a car that has come to rest, or it rolls away on Lisbon's hills.
    if (inputs.throttle === 0 && Math.abs(speed) < HOLD_SPEED)
      brakeImpulse = Math.max(brakeImpulse, this.spec.brakeImpulse * 0.4);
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

  damage(amount: number): number {
    if (this.disposedFlag || !Number.isFinite(amount) || amount <= 0) return this.integrity;
    this.integrity = clamp01(this.integrity - amount);
    this.emitState();
    return this.integrity;
  }

  repair(): void {
    if (this.disposedFlag) return;
    this.integrity = 1;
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
    this.inputs = NEUTRAL_INPUTS;
    this.brakingFlag = false;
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
    const driveTotal = drivenWheelTotal(this.spec);
    const brakeTotal = brakedWheelTotal(this.spec);
    const rearBrakeTotal = this.spec.wheels.reduce(
      (total, wheel) => total + (wheel.z > 0 ? wheel.brake : 0),
      0,
    );
    for (let index = 0; index < this.spec.wheels.length; index++) {
      const wheel = this.spec.wheels[index]!;
      const driveShare = driveTotal > 0 ? wheel.drive / driveTotal : 0;
      const brakeShare = brakeTotal > 0 ? wheel.brake / brakeTotal : 0;
      let wheelBrake = brakeImpulse * brakeShare;
      if (handbrake && wheel.z > 0 && rearBrakeTotal > 0) {
        wheelBrake += this.spec.handbrakeImpulse * (wheel.brake / rearBrakeTotal);
      }
      this.controller.setWheelEngineForce(index, engineForce * driveShare);
      this.controller.setWheelBrake(index, wheelBrake);
      this.controller.setWheelSteering(index, wheel.steer ? this.lastSteerAngle : 0);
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
