import * as THREE from "three";
import type { PlayerState, TerrainSampler, Vec3 } from "../contracts";
import { stepCriticalSpring } from "../game/camera-spring";
import type { AabbObstacle } from "./physics";

/**
 * Returns the distance along a unit ray at which the camera would hit geometry,
 * or `undefined` when the path is clear. Implement it with Rapier, Three.js
 * raycasts or the box helper below; the camera only needs the distance.
 */
export type CameraObstacleProbe = (
  origin: Vec3,
  direction: Vec3,
  maxDistance: number,
) => number | undefined;

export interface ThirdPersonCameraOptions {
  readonly camera?: THREE.PerspectiveCamera;
  /** Enables the default terrain probe and ground clearance. */
  readonly sampler?: TerrainSampler;
  readonly obstacleProbe?: CameraObstacleProbe;
  /** Resting boom length in metres. */
  readonly distance?: number;
  readonly minDistance?: number;
  /** Height of the orbit pivot above the player's feet. */
  readonly pivotHeight?: number;
  /** Over-the-shoulder lateral offset. */
  readonly shoulder?: number;
  readonly pitch?: number;
  readonly yaw?: number;
  readonly fov?: number;
  /** Position smoothing rate. Higher is tighter. */
  readonly smoothing?: number;
  /** Seconds after the last manual look before the camera recentres. */
  readonly recenterDelay?: number;
  readonly recenterSpeed?: number;
  readonly collisionPadding?: number;
  readonly terrainClearance?: number;
  /** Distance ahead of the player that the camera aims at. */
  readonly lookAhead?: number;
  /** Radius of the swept boom; 0 keeps a single ray. */
  readonly probeRadius?: number;
}

const MIN_PITCH = -0.42;
const MAX_PITCH = 1.15;

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

function wrapAngle(angle: number): number {
  const wrapped = angle % (Math.PI * 2);
  if (wrapped > Math.PI) return wrapped - Math.PI * 2;
  if (wrapped < -Math.PI) return wrapped + Math.PI * 2;
  return wrapped;
}

function shortestAngle(from: number, to: number): number {
  return wrapAngle(to - from);
}

function rayAabbDistance(
  origin: Vec3,
  direction: Vec3,
  box: AabbObstacle,
  maxDistance: number,
): number | undefined {
  let near = 0;
  let far = maxDistance;
  const axes: readonly ["x" | "y" | "z", number, number][] = [
    ["x", box.min.x, box.max.x],
    ["y", box.min.y, box.max.y],
    ["z", box.min.z, box.max.z],
  ];
  for (const [axis, min, max] of axes) {
    const o = origin[axis];
    const d = direction[axis];
    if (Math.abs(d) < 1e-9) {
      if (o < min || o > max) return undefined;
      continue;
    }
    let t1 = (min - o) / d;
    let t2 = (max - o) / d;
    if (t1 > t2) {
      const swap = t1;
      t1 = t2;
      t2 = swap;
    }
    if (t1 > near) near = t1;
    if (t2 < far) far = t2;
    if (near > far) return undefined;
  }
  return near >= 0 && near <= maxDistance ? near : undefined;
}

/** Camera probe over static boxes, padded so the near plane never clips walls. */
export function createAabbCameraProbe(
  boxes: readonly AabbObstacle[],
  padding = 0.2,
): CameraObstacleProbe {
  const padded = boxes.map<AabbObstacle>((box) => ({
    min: { x: box.min.x - padding, y: box.min.y - padding, z: box.min.z - padding },
    max: { x: box.max.x + padding, y: box.max.y + padding, z: box.max.z + padding },
  }));
  return (origin, direction, maxDistance) => {
    let closest: number | undefined;
    for (const box of padded) {
      const hit = rayAabbDistance(origin, direction, box, maxDistance);
      if (hit !== undefined && (closest === undefined || hit < closest)) closest = hit;
    }
    return closest;
  };
}

/** Terrain-only camera probe. Buildings can be added with `composeCameraProbes`. */
export function createTerrainCameraProbe(terrain: TerrainSampler): CameraObstacleProbe {
  return (origin, direction, maxDistance) => {
    const hit = terrain.raycastGround(origin, direction, maxDistance);
    return hit ? hit.distance : undefined;
  };
}

/**
 * Approximates a sphere cast of `radius` with the centre ray plus four rays
 * offset perpendicular to the boom (R13.2). The camera then stops a radius
 * short of a corner it would otherwise graze with the edge of its near plane.
 */
export function createSphereCameraProbe(
  probe: CameraObstacleProbe,
  radius: number,
): CameraObstacleProbe {
  const scratch = { x: 0, y: 0, z: 0 };
  return (origin, direction, maxDistance) => {
    let closest = probe(origin, direction, maxDistance);
    // Two unit vectors perpendicular to the ray: u = d × helper, v = d × u,
    // with world up as the helper unless the ray is nearly vertical.
    const vertical = Math.abs(direction.y) >= 0.9;
    let ux = vertical ? 0 : -direction.z;
    let uy = vertical ? direction.z : 0;
    let uz = vertical ? -direction.y : direction.x;
    const ul = Math.hypot(ux, uy, uz) || 1;
    ux /= ul;
    uy /= ul;
    uz /= ul;
    const vx = direction.y * uz - direction.z * uy;
    const vy = direction.z * ux - direction.x * uz;
    const vz = direction.x * uy - direction.y * ux;
    for (const [a, b] of SPHERE_OFFSETS) {
      scratch.x = origin.x + (ux * a + vx * b) * radius;
      scratch.y = origin.y + (uy * a + vy * b) * radius;
      scratch.z = origin.z + (uz * a + vz * b) * radius;
      const hit = probe(scratch, direction, maxDistance);
      if (hit !== undefined && (closest === undefined || hit < closest)) closest = hit;
    }
    return closest;
  };
}
const SPHERE_OFFSETS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

/** Vertical head-bob offset for a walk of `distance` metres (R13.3, off by default). */
export function headBobOffset(distance: number, speed: number) {
  const stride = 0.7 + Math.min(1, speed / 6) * 0.55;
  const amplitude = 0.028 * Math.min(1, speed / 2.5);
  return amplitude * Math.sin((distance / stride) * Math.PI * 2);
}

export function composeCameraProbes(
  ...probes: readonly (CameraObstacleProbe | undefined)[]
): CameraObstacleProbe | undefined {
  const active = probes.filter((probe): probe is CameraObstacleProbe => probe !== undefined);
  if (active.length === 0) return undefined;
  return (origin, direction, maxDistance) => {
    let closest: number | undefined;
    for (const probe of active) {
      const hit = probe(origin, direction, maxDistance);
      if (hit !== undefined && Number.isFinite(hit) && (closest === undefined || hit < closest))
        closest = hit;
    }
    return closest;
  };
}

/** Shorten the actual smoothed eye position when the boom crosses geometry. */
export function constrainCameraBoom(
  eye: THREE.Vector3,
  pivot: Vec3,
  probe: CameraObstacleProbe | undefined,
  padding = 0.24,
): boolean {
  if (!probe) return false;
  const x = eye.x - pivot.x;
  const y = eye.y - pivot.y;
  const z = eye.z - pivot.z;
  const distance = Math.hypot(x, y, z);
  if (distance < 0.01) return false;
  const direction = { x: x / distance, y: y / distance, z: z / distance };
  const contact = probe(pivot, direction, distance);
  if (contact === undefined) return false;
  const allowed = Math.max(0.08, contact - padding);
  eye.set(
    pivot.x + direction.x * allowed,
    pivot.y + direction.y * allowed,
    pivot.z + direction.z * allowed,
  );
  return true;
}

/**
 * Collision-aware orbit/chase camera.
 *
 * `yaw` is the view heading (0 faces -Z) and doubles as the player's movement
 * basis. Mouse/gamepad look is applied through `look()`; the camera slowly
 * recentres behind the player once manual look stops and the player is moving.
 */
export class ThirdPersonCamera {
  readonly camera: THREE.PerspectiveCamera;
  yaw: number;
  pitch: number;
  /** Current smoothed boom length after collision. */
  distance: number;

  private readonly sampler: TerrainSampler | undefined;
  private readonly probe: CameraObstacleProbe | undefined;
  private readonly desiredDistance: number;
  private readonly minDistance: number;
  private readonly pivotHeight: number;
  private readonly shoulder: number;
  private readonly smoothing: number;
  private readonly recenterDelay: number;
  private readonly recenterSpeed: number;
  private readonly collisionPadding: number;
  private readonly terrainClearance: number;
  private readonly lookAhead: number;
  private sinceLook = 0;
  private initialized = false;
  private paused = false;
  private readonly lookTarget = new THREE.Vector3();
  private readonly desiredPosition = new THREE.Vector3();
  private readonly pivot = new THREE.Vector3();
  /** R13.3: +1 over the right shoulder, -1 over the left. */
  private shoulderSide = 1;
  private readonly shoulderSpring = { value: 1, velocity: 0 };
  /** R13.3: 0 in the normal boom, 1 when aiming over the shoulder. */
  private aimTarget = 0;
  private readonly aimSpring = { value: 0, velocity: 0 };
  /** R13.3: filtered pivot height, so single steps and stairs do not jolt. */
  private readonly heightSpring = { value: 0, velocity: 0 };
  private walked = 0;
  /** R13.3: gentle head-bob, off unless the player turns it on. */
  headBob = false;

  constructor(options: ThirdPersonCameraOptions = {}) {
    this.camera = options.camera ?? new THREE.PerspectiveCamera(options.fov ?? 58, 1, 0.08, 1200);
    this.sampler = options.sampler;
    this.yaw = options.yaw ?? 0;
    this.pitch = clamp(options.pitch ?? 0.22, MIN_PITCH, MAX_PITCH);
    this.desiredDistance = options.distance ?? 4.6;
    this.distance = this.desiredDistance;
    this.minDistance = options.minDistance ?? 0.85;
    this.pivotHeight = options.pivotHeight ?? 1.5;
    this.shoulder = options.shoulder ?? 0.42;
    this.smoothing = options.smoothing ?? 16;
    this.recenterDelay = options.recenterDelay ?? 1.1;
    this.recenterSpeed = options.recenterSpeed ?? 2.2;
    this.collisionPadding = options.collisionPadding ?? 0.22;
    this.terrainClearance = options.terrainClearance ?? 0.35;
    this.lookAhead = options.lookAhead ?? 1.35;

    const terrainProbe = this.sampler ? createTerrainCameraProbe(this.sampler) : undefined;
    const probe = composeCameraProbes(options.obstacleProbe, terrainProbe);
    const radius = options.probeRadius ?? 0.16;
    this.probe = probe && radius > 0 ? createSphereCameraProbe(probe, radius) : probe;
  }

  /** Moves the camera to the other shoulder with a short spring. */
  swapShoulder(): void {
    this.shoulderSide = -this.shoulderSide;
  }

  get side(): number {
    return this.shoulderSide;
  }

  /** Holds the over-the-shoulder aim view while `aiming` is true. */
  setAim(aiming: boolean): void {
    this.aimTarget = aiming ? 1 : 0;
  }

  /** 0..1 progress of the aim transition, for the caller's field of view. */
  get aimBlend(): number {
    return Math.max(0, Math.min(1, this.aimSpring.value));
  }

  get isPaused(): boolean {
    return this.paused;
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) this.sinceLook = 0;
  }

  /** Applies a per-frame look delta in radians. */
  look(deltaYaw: number, deltaPitch: number): void {
    if (this.paused) return;
    if (!Number.isFinite(deltaYaw) || !Number.isFinite(deltaPitch)) return;
    this.yaw = wrapAngle(this.yaw - deltaYaw);
    this.pitch = clamp(this.pitch + deltaPitch, MIN_PITCH, MAX_PITCH);
    this.sinceLook = 0;
  }

  /** Jumps straight to the current target without smoothing, e.g. after teleport. */
  snap(state: PlayerState): void {
    const paused = this.paused;
    this.paused = false;
    this.initialized = false;
    this.distance = this.desiredDistance;
    this.update(1 / 60, state);
    this.paused = paused;
  }

  update(deltaSeconds: number, state: PlayerState): void {
    if (this.paused || !(deltaSeconds > 0) || !Number.isFinite(deltaSeconds)) return;
    const { position, velocity, heading } = state;
    if (
      ![position.x, position.y, position.z, velocity.x, velocity.z, heading].every(Number.isFinite)
    )
      return;
    const dt = Math.min(deltaSeconds, 0.1);
    this.sinceLook += dt;

    const speed = Math.hypot(state.velocity.x, state.velocity.z);
    const headingDelta = shortestAngle(this.yaw, state.heading);
    // Only settle small offsets. Chasing a side-on or reversed character would
    // rotate the camera-relative movement basis and make strafing curve.
    if (speed > 0.35 && this.sinceLook > this.recenterDelay && Math.abs(headingDelta) < 1.2) {
      const weight = 1 - Math.exp(-this.recenterSpeed * dt * clamp(speed / 3, 0, 1));
      this.yaw = wrapAngle(this.yaw + headingDelta * weight);
    }

    const sinYaw = Math.sin(this.yaw);
    const cosYaw = Math.cos(this.yaw);
    const rightX = cosYaw;
    const rightZ = -sinYaw;
    stepCriticalSpring(this.shoulderSpring, this.shoulderSide, 9, dt);
    stepCriticalSpring(this.aimSpring, this.aimTarget, 11, dt);
    const aim = this.aimBlend;
    // Stairs and kerbs move the feet in steps; the camera follows a filtered
    // height so it climbs smoothly, but a fall or a teleport is not delayed.
    const feet = state.position.y;
    if (!this.initialized || Math.abs(feet - this.heightSpring.value) > 1.2) {
      this.heightSpring.value = feet;
      this.heightSpring.velocity = 0;
    } else stepCriticalSpring(this.heightSpring, feet, state.grounded ? 12 : 30, dt);
    this.walked += speed * dt;
    const bob = this.headBob && state.grounded ? headBobOffset(this.walked, speed) : 0;
    const shoulder = this.shoulder * (1 + aim * 0.5) * this.shoulderSpring.value;
    this.pivot.set(
      state.position.x + rightX * shoulder,
      this.heightSpring.value + this.pivotHeight + aim * 0.08 + bob,
      state.position.z + rightZ * shoulder,
    );
    const desiredDistance = this.desiredDistance + (2.1 - this.desiredDistance) * aim;

    const cosPitch = Math.cos(this.pitch);
    const offset = {
      x: sinYaw * cosPitch,
      y: Math.sin(this.pitch),
      z: cosYaw * cosPitch,
    };

    let allowed = desiredDistance;
    if (this.probe) {
      const hit = this.probe(
        { x: this.pivot.x, y: this.pivot.y, z: this.pivot.z },
        offset,
        desiredDistance,
      );
      if (hit !== undefined) {
        allowed = clamp(hit - this.collisionPadding, this.minDistance, desiredDistance);
      }
    }

    const toward = allowed < this.distance ? 26 : 4.5;
    this.distance += (allowed - this.distance) * (1 - Math.exp(-toward * dt));
    this.distance = clamp(this.distance, this.minDistance, desiredDistance);

    this.desiredPosition.set(
      this.pivot.x + offset.x * this.distance,
      this.pivot.y + offset.y * this.distance,
      this.pivot.z + offset.z * this.distance,
    );
    this.applyTerrainClearance(this.desiredPosition);

    if (!this.initialized) {
      this.camera.position.copy(this.desiredPosition);
      this.initialized = true;
    } else {
      const weight = 1 - Math.exp(-this.smoothing * dt);
      this.camera.position.lerp(this.desiredPosition, weight);
    }
    if (
      this.camera.position.distanceToSquared(this.desiredPosition) > 0.0004 ||
      allowed < desiredDistance
    )
      constrainCameraBoom(this.camera.position, this.pivot, this.probe, this.collisionPadding);

    this.lookTarget.set(
      this.pivot.x - sinYaw * this.lookAhead,
      this.pivot.y + 0.05,
      this.pivot.z - cosYaw * this.lookAhead,
    );
    this.camera.lookAt(this.lookTarget);
  }

  private applyTerrainClearance(position: THREE.Vector3): void {
    if (!this.sampler) return;
    const ground = this.sampler.getHeightAt(position.x, position.z);
    if (ground !== undefined && position.y < ground + this.terrainClearance) {
      position.y = ground + this.terrainClearance;
    }
  }
}

export function createThirdPersonCamera(options: ThirdPersonCameraOptions = {}): ThirdPersonCamera {
  return new ThirdPersonCamera(options);
}
