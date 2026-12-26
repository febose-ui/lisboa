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
  forwardFromRotation,
  headingFromRotation,
  quaternionFromYaw,
  rightFromRotation,
  scaleVector,
  upFromRotation,
} from "./math";
import type {
  RigidBodyLike,
  VehiclePhysicsRuntime,
  VehicleWorldLike,
  WheelControllerLike,
} from "./physics";
import { FLAT_TYRE } from "./gunfire";
import {
  brakedWheelTotal,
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
  readonly disposed: boolean;
  readonly dents: Readonly<Record<ImpactSide, number>>;
  /** Which tyres have burst, by wheel index. */
  readonly flats: readonly boolean[];
  /** Counts repairs, so a drawn car knows when to look new again. */
  readonly repairs: number;
  /** Lets the air out of one tyre. False when it is already flat. */
  burstTyre(index: number): boolean;
  setActive(active: boolean): void;
  setEngineTune(tuned: boolean): void;
  /** Reduces integrity by `amount`; returns the new 0..1 value. */
  damage(amount: number): number;
  repair(): void;
  /** Teleports the chassis and clears its velocity. `position` is a ground point. */
  reset(position: Vec3, heading: number, speedMps?: number): void;
}

export interface VehicleInternals {
  readonly world: VehicleWorldLike;
  readonly physics: VehiclePhysicsRuntime;
  readonly events: EventBus;
  readonly stateEventIntervalSeconds: number;
  readonly onHorn?: (vehicle: VehicleHandle) => void;
  readonly gripAt?: (point: Vec3, collider: number | undefined) => number;
}

type ImpactSide = "front" | "rear" | "left" | "right";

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
  private readonly chassis: ReturnType<VehicleWorldLike["createCollider"]>;
  private readonly controller: WheelControllerLike;
  private readonly onHorn?: (vehicle: VehicleHandle) => void;
  private readonly stateEventInterval: number;
  private readonly gripAt?: VehicleInternals["gripAt"];
  readonly dents = { front: 0, rear: 0, left: 0, right: 0 };
  readonly flats: boolean[];
  repairs = 0;

  private inputs: VehicleInputs = NEUTRAL_INPUTS;
  private driverId: string | null = null;
  private integrity = 1;
  private stateAccumulator = 0;
  private disposedFlag = false;
  private active = true;
  private engineScale = 1;

  setEngineTune(tuned: boolean) {
    this.engineScale = tuned ? 1.15 : 1;
  }
  private lastSteerAngle = 0;
  private hillHold = 0;
  private beforeWorldStep: Vec3 | undefined;
  private cachedState: VehicleState | null = null;
  private cachedPose: VehiclePose | null = null;

  constructor(spawn: VehicleSpawn, spec: VehicleSpec, internals: VehicleInternals) {
    this.spawnId = spawn.id;
    this.spec = spec;
    this.flats = spec.wheels.map(() => false);
    this.world = internals.world;
    this.physics = internals.physics;
    this.events = internals.events;
    this.onHorn = internals.onHorn;
    this.gripAt = internals.gripAt;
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
    const { x, y, z } = spec.halfExtents;
    const colliderDesc = this.physics.ColliderDesc.cuboid(x, y, z)
      .setMassProperties(
        spec.mass,
        { x: 0, y: -Math.min(0.12, y * 0.32), z: spec.wheels[0]?.drive ? -0.12 : 0 },
        {
          x: (spec.mass * (y * y + z * z)) / 3,
          y: (spec.mass * (x * x + z * z)) / 3,
          z: (spec.mass * (x * x + y * y)) / 3,
        },
        quaternionFromYaw(0),
      )
      .setFriction(0.55)
      .setRestitution(0.14);
    this.chassis = this.world.createCollider(colliderDesc, this.body);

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
    const position = this.body.translation();
    const rotation = this.body.rotation();
    const up = upFromRotation(rotation);
    const velocity = cloneVec3(this.body.linvel());
    this.cachedState = {
      id: this.spawnId,
      type: this.spec.type,
      position: {
        x: position.x - up.x * this.spec.rideHeight,
        y: position.y - up.y * this.spec.rideHeight,
        z: position.z - up.z * this.spec.rideHeight,
      },
      heading: headingFromRotation(rotation),
      speedMps: dot(velocity, forwardFromRotation(rotation)),
      velocity,
      integrity: this.integrity,
      driverId: this.driverId,
    };
    return this.cachedState;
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

  enter(actorId: string): boolean {
    if (this.disposedFlag || this.driverId !== null || this.integrity === 0) return false;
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

  setActive(active: boolean): void {
    if (this.disposedFlag || active === this.active) return;
    this.active = active;
    this.body.setEnabled(active);
    this.beforeWorldStep = undefined;
  }

  step(deltaSeconds: number): void {
    if (this.disposedFlag || !this.active || !(deltaSeconds > 0)) return;
    // A long frame (tab restore) must not explode the raycast suspension. The
    // world owner should clamp its fixed step to the same range.
    const dt = Math.min(deltaSeconds, 0.05);
    const velocity = this.body.linvel();
    const rotation = this.body.rotation();
    const forward = forwardFromRotation(rotation);
    const right = rightFromRotation(rotation);
    this.checkImpact(velocity, forward, right);
    const speed = dot(velocity, forward);
    const inputs = this.inputs;
    const uphill =
      Math.abs(forward.y) > 0.07 &&
      this.spec.wheels.some((_, index) => this.controller.wheelIsInContact(index));
    if (uphill && Math.abs(speed) < 0.65 && inputs.brake > 0.5) this.hillHold = 0.65;
    else this.hillHold = Math.max(0, this.hillHold - dt);
    const holding = uphill && this.hillHold > 0 && Math.abs(inputs.throttle) < 0.1;

    let engineForce = 0;
    let brakeImpulse = Math.max(inputs.brake, Number(holding)) * this.spec.brakeImpulse;
    if (inputs.throttle > 0 && !inputs.brake) {
      if (speed < -0.4) {
        brakeImpulse = Math.max(brakeImpulse, inputs.throttle * this.spec.brakeImpulse);
      } else {
        const taper = 1 - clamp01(speed / this.spec.maxSpeed);
        engineForce = -inputs.throttle * this.spec.maxEngineForce * this.engineScale * taper;
      }
    } else if (inputs.throttle < 0 && !inputs.brake) {
      if (speed > 0.4) {
        brakeImpulse = Math.max(brakeImpulse, -inputs.throttle * this.spec.brakeImpulse);
      } else {
        const reverseCap = Math.max(1, this.spec.maxSpeed * 0.35);
        const taper = 1 - clamp01(-speed / reverseCap);
        engineForce = -inputs.throttle * this.spec.maxReverseForce * taper;
      }
    }

    if (this.integrity === 0) brakeImpulse = this.spec.brakeImpulse * 0.45;
    engineForce *= this.integrity === 0 ? 0 : 0.55 + 0.45 * this.integrity;

    const speedRatio = 1 / (1 + (speed / 9) ** 2);
    const maxSteer =
      this.spec.maxSteerHighSpeed +
      (this.spec.maxSteerLowSpeed - this.spec.maxSteerHighSpeed) * speedRatio;
    this.lastSteerAngle +=
      (-inputs.steering * maxSteer - this.lastSteerAngle) *
      (1 - Math.exp(-(inputs.handbrake ? 18 : 9) * dt));

    if (this.type === "motorbike" && this.integrity > 0) {
      const up = upFromRotation(rotation);
      const lean = inputs.steering * 0.37 * clamp01(Math.abs(speed) / 10);
      const rollError = Math.atan2(-right.y, up.y) - lean;
      const rollRate = dot(this.body.angvel(), forward);
      this.body.applyTorqueImpulse(
        scaleVector(forward, -(rollError * 1250 + rollRate * 190) * dt),
        true,
      );
    }

    this.applyWheelForces(engineForce, brakeImpulse * dt * 60, inputs.handbrake, dt * 60);
    this.controller.updateVehicle(dt);
    this.beforeWorldStep = cloneVec3(this.body.linvel());

    this.stateAccumulator += dt;
    if (this.stateEventInterval === 0 || this.stateAccumulator >= this.stateEventInterval) {
      this.stateAccumulator = 0;
      this.emitState();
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
    this.dents.front = this.dents.rear = this.dents.left = this.dents.right = 0;
    this.repairs++;
    for (const [index, wheel] of this.spec.wheels.entries()) {
      this.flats[index] = false;
      this.controller.setWheelRadius(index, wheel.radius);
    }
    this.emitState();
  }

  burstTyre(index: number): boolean {
    const wheel = this.spec.wheels[index];
    if (this.disposedFlag || !wheel || this.flats[index]) return false;
    this.flats[index] = true;
    this.controller.setWheelRadius(index, wheel.radius * FLAT_TYRE.radius);
    this.body.wakeUp();
    this.emitState();
    return true;
  }

  reset(position: Vec3, heading: number, speedMps = 0): void {
    if (this.disposedFlag) return;
    this.body.setTranslation(
      { x: position.x, y: position.y + this.spec.rideHeight, z: position.z },
      true,
    );
    this.body.setRotation(quaternionFromYaw(heading), true);
    this.body.setLinvel(
      scaleVector(forwardFromRotation(quaternionFromYaw(heading)), speedMps),
      true,
    );
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.inputs = NEUTRAL_INPUTS;
    this.beforeWorldStep = undefined;
    this.lastSteerAngle = 0;
    this.hillHold = 0;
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

  private checkImpact(velocity: Vec3, forward: Vec3, right: Vec3): void {
    const before = this.beforeWorldStep;
    if (!before || this.integrity === 0) return;
    const lost = { x: before.x - velocity.x, y: before.y - velocity.y, z: before.z - velocity.z };
    const change = Math.hypot(lost.x, lost.z, lost.y * 0.55);
    if (change < 4.1) return;
    let collided = false;
    this.world.contactPairsWith(this.chassis, () => {
      collided = true;
    });
    if (!collided) return;
    const along = dot(lost, forward);
    const across = dot(lost, right);
    const side =
      Math.abs(along) >= Math.abs(across)
        ? along >= 0
          ? "front"
          : "rear"
        : across >= 0
          ? "right"
          : "left";
    const severity = clamp01((change - 4) / 27);
    // A flat landing hurts the car but does not push in a panel.
    if (Math.hypot(along, across) > 0.25)
      this.dents[side] = clamp01(this.dents[side] + severity * 1.65);
    this.damage(severity);
    this.events.emit("vehicle:impact", {
      vehicleId: this.id,
      position: cloneVec3(this.body.translation()),
      severity,
    });
  }

  private applyWheelForces(
    engineForce: number,
    brakeImpulse: number,
    handbrake: boolean,
    frameScale = 1,
  ): void {
    const driveTotal = drivenWheelTotal(this.spec);
    const brakeTotal = brakedWheelTotal(this.spec);
    const rearBrakeTotal = this.spec.wheels.reduce(
      (total, wheel) => total + (wheel.z > 0 ? wheel.brake : 0),
      0,
    );
    for (let index = 0; index < this.spec.wheels.length; index++) {
      const wheel = this.spec.wheels[index]!;
      const driveShare = driveTotal > 0 ? wheel.drive / driveTotal : 0;
      const brakeShare =
        brakeTotal > 0 ? (wheel.brake / brakeTotal) * (wheel.steer ? 1.2 : 0.8) : 0;
      const contact = this.controller.wheelIsInContact(index)
        ? this.controller.wheelContactPoint(index)
        : null;
      const flat = this.flats[index];
      const road = contact
        ? clamp(
            finite(
              this.gripAt?.(contact, this.controller.wheelGroundObject?.(index)?.handle) ?? 1,
              1,
            ),
            0.2,
            1.25,
          )
        : 1;
      const grip = road * (flat ? FLAT_TYRE.grip : 1);
      let wheelBrake = brakeImpulse * brakeShare;
      if (flat) wheelBrake += frameScale * this.spec.brakeImpulse * FLAT_TYRE.drag;
      const lockedRear = handbrake && wheel.z > 0 && rearBrakeTotal > 0;
      if (lockedRear) {
        wheelBrake += frameScale * this.spec.handbrakeImpulse * (wheel.brake / rearBrakeTotal);
      }
      this.controller.setWheelFrictionSlip(index, this.spec.suspension.frictionSlip * grip);
      this.controller.setWheelSideFrictionStiffness(
        index,
        this.spec.suspension.sideFriction * grip * (lockedRear ? 0.16 : 1),
      );
      this.controller.setWheelEngineForce(
        index,
        engineForce * driveShare * grip * (lockedRear ? 0 : 1),
      );
      this.controller.setWheelBrake(index, wheelBrake * grip);
      this.controller.setWheelSteering(index, wheel.steer ? this.lastSteerAngle : 0);
    }
  }

  private emitState(): void {
    this.events.emit("vehicle:state", this.state);
  }

  private exitPoint(): Vec3 {
    const pose = this.pose;
    const offset = this.spec.halfExtents.x + 1;
    const x = pose.groundPosition.x + pose.right.x * offset;
    const z = pose.groundPosition.z + pose.right.z * offset;
    const originY = pose.groundPosition.y + 2;
    const ray = new this.physics.Ray({ x, y: originY, z }, { x: 0, y: -1, z: 0 });
    const hit = this.world.castRay(ray, 4, true);
    return {
      x,
      y: hit ? originY - hit.timeOfImpact : pose.groundPosition.y,
      z,
    };
  }
}
