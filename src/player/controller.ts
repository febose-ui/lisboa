import type {
  EventBus,
  PlayerController,
  PlayerInput,
  PlayerState,
  TerrainSampler,
  Vec3,
} from "../contracts";
import { createTerrainPhysics, type CharacterPhysics, type GroundSample } from "./physics";

export type PlayerMode = PlayerState["mode"];
export type PlayerAction = "punch" | "cover" | "knockdown";

export interface PlayerConfig {
  readonly walkSpeed: number;
  readonly runSpeed: number;
  readonly groundAcceleration: number;
  readonly groundDeceleration: number;
  readonly airAcceleration: number;
  readonly turnSpeed: number;
  readonly airTurnSpeed: number;
  /** Downward acceleration in m/s². */
  readonly gravity: number;
  readonly jumpSpeed: number;
  readonly maxFallSpeed: number;
  /** Walkable slope limit in radians. Steeper ground causes a slide. */
  readonly maxSlope: number;
  readonly stepHeight: number;
  /** Highest ledge the character can mantle, in metres. */
  readonly ledgeHeight: number;
  /** Horizontal reach of a mantle onto the ledge. */
  readonly ledgeForward: number;
  /** Maximum drop the character snaps to while grounded. */
  readonly groundSnap: number;
  readonly coyoteTime: number;
  readonly jumpBufferTime: number;
  readonly radius: number;
  readonly height: number;
  /** Downhill acceleration while sliding on ground above `maxSlope`. */
  readonly slideAcceleration: number;
  readonly maxSlideSpeed: number;
}

export const DEFAULT_PLAYER_CONFIG: PlayerConfig = {
  walkSpeed: 2.4,
  runSpeed: 6.2,
  groundAcceleration: 24,
  groundDeceleration: 30,
  airAcceleration: 9,
  turnSpeed: 12,
  airTurnSpeed: 5,
  gravity: 20,
  jumpSpeed: 6.2,
  maxFallSpeed: 40,
  maxSlope: (45 * Math.PI) / 180,
  stepHeight: 0.38,
  ledgeHeight: 1.35,
  ledgeForward: 0.45,
  groundSnap: 0.55,
  coyoteTime: 0.12,
  jumpBufferTime: 0.14,
  radius: 0.32,
  height: 1.78,
  slideAcceleration: 9,
  maxSlideSpeed: 7.5,
};

/** Read-only motion snapshot used by the camera, animation and debug HUD. */
export interface PlayerMotion {
  readonly position: Vec3;
  readonly heading: number;
  readonly velocity: Vec3;
  /** Horizontal speed in m/s. */
  readonly speed: number;
  readonly verticalSpeed: number;
  readonly grounded: boolean;
  readonly mode: PlayerMode;
  /** Ground slope in radians under the feet. */
  readonly slope: number;
  readonly slopeNormal: Vec3;
  readonly climbing: boolean;
  readonly sliding: boolean;
  readonly landedThisStep: boolean;
  /** Downward speed at the moment of the last landing. */
  readonly landingSpeed: number;
  readonly jumpedThisStep: boolean;
  readonly inputMagnitude: number;
  readonly sprinting: boolean;
  /** Heading used as the input basis for this step. */
  readonly moveYaw: number;
  readonly action: PlayerAction | null;
  readonly actionTime: number;
  readonly impactSide: number;
}

export interface PlayerControllerOptions {
  readonly position?: Vec3;
  readonly heading?: number;
  readonly config?: Partial<PlayerConfig>;
  /** Injected collision world. Defaults to terrain over the supplied sampler. */
  readonly physics?: CharacterPhysics;
  /** Terrain used only when `physics` is not supplied. */
  readonly terrain?: TerrainSampler;
  /** Camera-relative input basis, in radians. Defaults to the player heading. */
  readonly movementYaw?: () => number;
  readonly events?: EventBus;
}

export interface PlayerControllerHandle extends PlayerController {
  readonly motion: PlayerMotion;
  readonly config: Readonly<PlayerConfig>;
  setMovementYaw(getYaw: (() => number) | null): void;
  reset(position: Vec3, heading: number): void;
  punch(): boolean;
  toggleCover(): boolean;
  /** Keeps the body turned to `yaw` while it walks, or null to face the way it goes. */
  setFacing(yaw: number | null): void;
  knockDown(velocity: Vec3): boolean;
}

interface ClimbState {
  readonly from: Vec3;
  readonly to: Vec3;
  readonly duration: number;
  readonly top?: number;
  elapsed: number;
}

const FIXED_STEP = 1 / 120;
const MAX_STEPS = 12;
const MAX_FRAME_SECONDS = 0.1;
const PUNCH_CONTACT_SECONDS = 0.19;
const PUNCH_DURATION_SECONDS = 0.48;
const KNOCKDOWN_DURATION_SECONDS = 1.65;
const ZERO: Vec3 = { x: 0, y: 0, z: 0 };

const NEUTRAL_INPUT: PlayerInput = {
  forward: 0,
  right: 0,
  lookX: 0,
  lookY: 0,
  sprint: false,
  jump: false,
  interact: false,
};

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

function shortestAngle(from: number, to: number): number {
  let delta = (to - from) % (Math.PI * 2);
  if (delta > Math.PI) delta -= Math.PI * 2;
  if (delta < -Math.PI) delta += Math.PI * 2;
  return delta;
}

function turnTowards(from: number, to: number, maxRadians: number): number {
  const delta = shortestAngle(from, to);
  if (Math.abs(delta) <= maxRadians) return to;
  return from + Math.sign(delta) * maxRadians;
}

/**
 * Deterministic third-person locomotion.
 *
 * Collision comes from an injected `CharacterPhysics`; gravity, jumping, ledge
 * mantles and slope response live here. Simulation runs in fixed 1/120 s
 * substeps, so a frame-rate change never changes the distance travelled.
 */
class ThirdPersonPlayer implements PlayerControllerHandle {
  readonly config: Readonly<PlayerConfig>;

  private readonly physics: CharacterPhysics;
  private readonly events: EventBus | undefined;
  private movementYaw: (() => number) | null;
  private input: PlayerInput = NEUTRAL_INPUT;
  private previousJump = false;
  private jumpBuffer = 0;
  private coyote = 0;
  private accumulator = 0;
  private climb: ClimbState | null = null;
  private action: PlayerAction | null = null;
  private actionTime = 0;
  private coverNormal: Vec3 | undefined;
  private impactSide = 1;
  private facing: number | null = null;
  private frameLanded = false;
  private frameLandingSpeed = 0;
  private frameJumped = false;
  private stateValue: PlayerState;
  private motionValue: PlayerMotion;

  constructor(options: PlayerControllerOptions) {
    this.config = { ...DEFAULT_PLAYER_CONFIG, ...options.config };
    const physics =
      options.physics ?? (options.terrain ? createTerrainPhysics(options.terrain) : undefined);
    if (!physics) throw new Error("PlayerController requires a physics world or terrain sampler");
    this.physics = physics;
    this.events = options.events;
    this.movementYaw = options.movementYaw ?? null;

    const position = options.position ?? ZERO;
    const heading = options.heading ?? 0;
    const ground = this.physics.sampleGround(position.x, position.z, position.y);
    this.stateValue = {
      position: { ...position, y: ground ? ground.height : position.y },
      heading,
      velocity: ZERO,
      grounded: ground !== undefined,
      mode: "on-foot",
    };
    this.motionValue = this.buildMotion({
      ground,
      speed: 0,
      landed: false,
      landingSpeed: 0,
      jumped: false,
      climbing: false,
    });
  }

  get state(): PlayerState {
    return this.stateValue;
  }

  get motion(): PlayerMotion {
    return this.motionValue;
  }

  setInputs(inputs: PlayerInput): void {
    this.input = inputs;
  }

  setMovementYaw(getYaw: (() => number) | null): void {
    this.movementYaw = getYaw;
  }

  setFacing(yaw: number | null): void {
    this.facing = yaw;
  }

  punch(): boolean {
    if (this.action || this.climb || !this.stateValue.grounded) return false;
    this.action = "punch";
    this.actionTime = 0;
    return true;
  }

  toggleCover(): boolean {
    if (this.action === "cover") {
      this.action = null;
      this.coverNormal = undefined;
      return true;
    }
    if (this.action || this.climb || !this.stateValue.grounded) return false;
    const { position, heading } = this.stateValue;
    const wall = this.physics.coverNormal?.(position, {
      x: -Math.sin(heading),
      y: 0,
      z: -Math.cos(heading),
    });
    if (!wall) return false;
    this.coverNormal = wall;
    this.action = "cover";
    this.actionTime = 0;
    this.stateValue = { ...this.stateValue, heading: Math.atan2(-wall.x, -wall.z) };
    return true;
  }

  knockDown(velocity: Vec3): boolean {
    const speed = Math.hypot(velocity.x, velocity.z);
    if (this.action === "knockdown" || !Number.isFinite(speed) || speed < 0.01) return false;
    const { heading } = this.stateValue;
    this.action = "knockdown";
    this.actionTime = 0;
    this.coverNormal = undefined;
    this.climb = null;
    this.jumpBuffer = this.coyote = 0;
    this.impactSide =
      Math.sign(velocity.x * Math.cos(heading) - velocity.z * Math.sin(heading)) || 1;
    const scale = Math.min(7, speed * 0.55) / speed;
    this.stateValue = {
      ...this.stateValue,
      grounded: false,
      velocity: { x: velocity.x * scale, y: clamp(speed * 0.19, 0.85, 3.3), z: velocity.z * scale },
    };
    this.refreshMotion(undefined, speed * scale, false, 0, false, false);
    return true;
  }

  teleport(position: Vec3, heading: number): void {
    const ground = this.physics.sampleGround(position.x, position.z, position.y);
    this.stateValue = {
      position: { x: position.x, y: ground ? ground.height : position.y, z: position.z },
      heading,
      velocity: ZERO,
      grounded: ground !== undefined,
      mode: "on-foot",
    };
    this.climb = null;
    this.action = null;
    this.actionTime = 0;
    this.coverNormal = undefined;
    this.accumulator = 0;
    this.jumpBuffer = 0;
    this.coyote = 0;
    this.previousJump = false;
    this.input = NEUTRAL_INPUT;
    this.refreshMotion(ground, 0, false, 0, false, false);
    this.emitMove();
  }

  reset(position: Vec3, heading: number): void {
    this.teleport(position, heading);
  }

  step(deltaSeconds: number): void {
    if (!(deltaSeconds > 0) || !Number.isFinite(deltaSeconds)) return;
    const frameSeconds = Math.min(deltaSeconds, MAX_FRAME_SECONDS);

    if (this.input.jump && !this.previousJump) this.jumpBuffer = this.config.jumpBufferTime;
    this.previousJump = this.input.jump;

    this.accumulator += frameSeconds;
    this.frameLanded = false;
    this.frameLandingSpeed = 0;
    this.frameJumped = false;
    let steps = 0;
    while (this.accumulator >= FIXED_STEP && steps < MAX_STEPS) {
      this.simulate(FIXED_STEP);
      this.accumulator -= FIXED_STEP;
      steps++;
    }
    if (steps === MAX_STEPS) this.accumulator = 0;
    if (steps > 0 && (this.frameLanded || this.frameJumped)) {
      const state = this.stateValue;
      const ground = this.physics.sampleGround(
        state.position.x,
        state.position.z,
        state.position.y,
      );
      const speed = this.climb
        ? this.config.walkSpeed * 0.6
        : Math.hypot(state.velocity.x, state.velocity.z);
      this.refreshMotion(
        ground,
        speed,
        this.frameLanded,
        this.frameLandingSpeed,
        this.frameJumped,
        this.climb !== null,
      );
    }
    this.emitMove();
  }

  private simulate(dt: number): void {
    const config = this.config;
    const state = this.stateValue;
    const input = this.input;
    this.advanceAction(dt);
    const knockingDown = this.action === "knockdown";
    let jumped = false;
    let landed = false;
    let landingSpeed = 0;

    this.jumpBuffer = Math.max(0, this.jumpBuffer - dt);
    this.coyote = state.grounded ? config.coyoteTime : Math.max(0, this.coyote - dt);

    if (this.climb) {
      this.advanceClimb(dt);
      return;
    }

    let right = clamp(input.right, -1, 1);
    let forward = clamp(input.forward, -1, 1);
    let magnitude = Math.hypot(right, forward);
    if (magnitude > 1) {
      right /= magnitude;
      forward /= magnitude;
      magnitude = 1;
    }

    const basisYaw = this.movementYaw ? this.movementYaw() : state.heading;
    // Heading 0 faces -Z; +X is east. Input is camera- or heading-relative.
    let dirX = Math.cos(basisYaw) * right - Math.sin(basisYaw) * forward;
    let dirZ = -Math.sin(basisYaw) * right - Math.cos(basisYaw) * forward;
    if (this.coverNormal) {
      const intoWall = dirX * this.coverNormal.x + dirZ * this.coverNormal.z;
      dirX -= intoWall * this.coverNormal.x;
      dirZ -= intoWall * this.coverNormal.z;
    }

    const ground = this.physics.sampleGround(state.position.x, state.position.z, state.position.y);
    const slope = ground ? Math.acos(clamp(ground.normal.y, 0, 1)) : 0;
    const sliding = state.grounded && ground !== undefined && slope > config.maxSlope;

    let heading = state.heading;
    if (this.facing !== null && !this.action) {
      heading = turnTowards(heading, this.facing, config.turnSpeed * 2.5 * dt);
    } else if (!knockingDown && this.action !== "punch" && Math.hypot(dirX, dirZ) > 0.05) {
      const targetHeading = Math.atan2(-dirX, -dirZ);
      const turnRate = state.grounded ? config.turnSpeed : config.airTurnSpeed;
      heading = turnTowards(heading, targetHeading, turnRate * dt * Math.max(0.35, magnitude));
    }

    const actionScale = this.action === "cover" ? 0.46 : this.action === "punch" ? 0.22 : 1;
    const targetSpeed =
      (input.sprint && !this.action && this.facing === null ? config.runSpeed : config.walkSpeed) *
      magnitude *
      actionScale;
    let targetX = dirX * targetSpeed;
    let targetZ = dirZ * targetSpeed;

    if (sliding && ground) {
      const upLength = Math.hypot(ground.normal.x, ground.normal.z);
      if (upLength > 1e-4) {
        const uphillX = -ground.normal.x / upLength;
        const uphillZ = -ground.normal.z / upLength;
        const uphill = magnitude > 0 ? dirX * uphillX + dirZ * uphillZ : 0;
        if (uphill > 0) {
          targetX *= 1 - uphill;
          targetZ *= 1 - uphill;
        }
        targetX -= uphillX * config.maxSlideSpeed * 0.55;
        targetZ -= uphillZ * config.maxSlideSpeed * 0.55;
      }
    }

    let velocityX = state.velocity.x;
    let velocityZ = state.velocity.z;
    const acceleration = state.grounded
      ? magnitude > 0.02
        ? config.groundAcceleration
        : config.groundDeceleration
      : config.airAcceleration;
    const deltaX = targetX - velocityX;
    const deltaZ = targetZ - velocityZ;
    const deltaLength = Math.hypot(deltaX, deltaZ);
    const maxDelta = acceleration * dt;
    if (knockingDown) {
      const drag = Math.exp(-(state.grounded ? 6 : 1.4) * dt);
      velocityX *= drag;
      velocityZ *= drag;
    } else if (deltaLength <= maxDelta) {
      velocityX = targetX;
      velocityZ = targetZ;
    } else if (deltaLength > 1e-6) {
      velocityX += (deltaX / deltaLength) * maxDelta;
      velocityZ += (deltaZ / deltaLength) * maxDelta;
    }
    if (!knockingDown && sliding && ground) {
      velocityX += ground.normal.x * config.slideAcceleration * dt;
      velocityZ += ground.normal.z * config.slideAcceleration * dt;
    }

    let vertical = state.velocity.y;
    let grounded = state.grounded;

    if (!this.action && this.jumpBuffer > 0 && (grounded || this.coyote > 0)) {
      vertical = config.jumpSpeed;
      grounded = false;
      this.jumpBuffer = 0;
      this.coyote = 0;
      jumped = true;
      this.frameJumped = true;
    }

    const desiredX = velocityX * dt;
    const desiredZ = velocityZ * dt;
    let positionX = state.position.x;
    let positionZ = state.position.z;
    let positionY = state.position.y;

    if (Math.hypot(desiredX, desiredZ) > 1e-6) {
      const result = this.physics.move(
        state.position,
        { x: desiredX, y: 0, z: desiredZ },
        {
          radius: config.radius,
          height: config.height,
          stepHeight: config.stepHeight,
          grounded,
        },
      );
      positionX = result.position.x;
      positionZ = result.position.z;

      if (result.blocked) {
        const block = result.block;
        const wantsForward = !this.action && magnitude > 0.15;
        if (block?.kind === "obstacle" && grounded && wantsForward) {
          const length = Math.hypot(dirX, dirZ);
          const vault =
            length > 0
              ? this.physics.vault?.(
                  state.position,
                  { x: dirX / length, y: 0, z: dirZ / length },
                  config.ledgeHeight,
                )
              : undefined;
          if (vault) {
            this.climb = {
              from: state.position,
              to: vault.landing,
              top: vault.top,
              elapsed: 0,
              duration: 0.65,
            };
            this.stateValue = { ...state, heading, velocity: ZERO, grounded: false };
            this.refreshMotion(ground, config.walkSpeed * 0.6, false, 0, false, true);
            return;
          }
        }
        if (
          block?.kind === "terrain" &&
          grounded &&
          wantsForward &&
          block.height > config.stepHeight &&
          block.height <= config.ledgeHeight
        ) {
          const length = Math.max(1e-6, Math.hypot(dirX, dirZ));
          const stepX = dirX / length;
          const stepZ = dirZ / length;
          const top = this.physics.sampleGround(
            positionX + stepX * config.ledgeForward,
            positionZ + stepZ * config.ledgeForward,
            state.position.y + block.height,
          );
          if (top) {
            this.climb = {
              from: { x: state.position.x, y: state.position.y, z: state.position.z },
              to: {
                x: positionX + stepX * config.ledgeForward,
                y: top.height + 0.02,
                z: positionZ + stepZ * config.ledgeForward,
              },
              elapsed: 0,
              duration: clamp(0.22 + block.height * 0.24, 0.25, 0.72),
            };
            this.stateValue = {
              ...state,
              heading,
              velocity: { x: velocityX, y: 0, z: velocityZ },
              grounded: false,
            };
            this.refreshMotion(ground, magnitude * config.walkSpeed, false, 0, false, true);
            return;
          }
        }

        if (positionX === state.position.x && positionZ === state.position.z) {
          velocityX = 0;
          velocityZ = 0;
        } else {
          // A collision correction moves the body without being locomotion:
          // keep the planar velocity within what the player could walk or slide.
          const movedX = (positionX - state.position.x) / dt;
          const movedZ = (positionZ - state.position.z) / dt;
          const limit =
            Math.max(
              Math.hypot(velocityX, velocityZ),
              Math.hypot(state.velocity.x, state.velocity.z),
              targetSpeed,
            ) + 0.5;
          const scale = Math.min(1, limit / Math.hypot(movedX, movedZ));
          velocityX = movedX * scale;
          velocityZ = movedZ * scale;
        }
      }
    }

    let support =
      positionX === state.position.x && positionZ === state.position.z
        ? ground
        : this.physics.sampleGround(positionX, positionZ, positionY);
    // Airborne movement must not carry the body into a terrain column that is
    // above the feet: a jump against a cliff or embankment stops at its face.
    if (!grounded && support !== ground && support && support.height > positionY + 0.08) {
      positionX = state.position.x;
      positionZ = state.position.z;
      velocityX = 0;
      velocityZ = 0;
      support = ground;
    }
    if (grounded) {
      if (!support) {
        grounded = false;
      } else if (positionY - support.height > config.groundSnap) {
        grounded = false;
      } else {
        positionY = support.height;
        vertical = 0;
      }
    }

    if (!grounded) {
      vertical = Math.max(vertical - config.gravity * dt, -config.maxFallSpeed);
      positionY += vertical * dt;
      if (support && positionY <= support.height) {
        positionY = support.height;
        if (!state.grounded) {
          landed = true;
          landingSpeed = -vertical;
          if (landingSpeed > this.frameLandingSpeed) this.frameLandingSpeed = landingSpeed;
          this.frameLanded = true;
        }
        grounded = true;
        vertical = 0;
      }
    }

    this.stateValue = {
      position: { x: positionX, y: positionY, z: positionZ },
      heading,
      velocity: { x: velocityX, y: vertical, z: velocityZ },
      grounded,
      mode: "on-foot",
    };
    this.refreshMotion(
      support,
      Math.hypot(velocityX, velocityZ),
      landed,
      landingSpeed,
      jumped,
      false,
    );
  }

  private advanceAction(dt: number): void {
    if (!this.action) return;
    const previous = this.actionTime;
    this.actionTime += dt;
    if (this.action === "punch") {
      if (previous < PUNCH_CONTACT_SECONDS && this.actionTime >= PUNCH_CONTACT_SECONDS)
        this.events?.emit("player:punch", {
          position: this.stateValue.position,
          heading: this.stateValue.heading,
        });
      if (this.actionTime >= PUNCH_DURATION_SECONDS) this.action = null;
    } else if (this.action === "knockdown") {
      if (this.actionTime >= KNOCKDOWN_DURATION_SECONDS && this.stateValue.grounded)
        this.action = null;
    } else if (this.coverNormal) {
      const { x, z } = this.coverNormal;
      if (
        this.input.jump ||
        !this.physics.coverNormal?.(this.stateValue.position, { x: -x, y: 0, z: -z })
      ) {
        this.action = null;
        this.coverNormal = undefined;
      }
    }
  }

  private advanceClimb(dt: number): void {
    const climb = this.climb;
    if (!climb) return;
    climb.elapsed += dt;
    const t = clamp(climb.elapsed / climb.duration, 0, 1);
    const travel = climb.top === undefined ? t : clamp((t - 0.22) / 0.55, 0, 1);
    const ease = travel * travel * (3 - 2 * travel);
    const arc = Math.sin(Math.PI * t) * 0.12;
    const finished = t >= 1;
    let y = climb.from.y + (climb.to.y - climb.from.y) * ease + arc;
    if (climb.top !== undefined) {
      const rise = clamp(t / 0.22, 0, 1);
      const descend = clamp((t - 0.77) / 0.23, 0, 1);
      y = climb.from.y + (climb.top - climb.from.y) * rise + (climb.to.y - climb.top) * descend;
    }
    const position = finished
      ? { ...climb.to }
      : {
          x: climb.from.x + (climb.to.x - climb.from.x) * ease,
          y,
          z: climb.from.z + (climb.to.z - climb.from.z) * ease,
        };
    const support = this.physics.sampleGround(position.x, position.z, position.y);
    if (finished) position.y = support?.height ?? climb.to.y;

    this.stateValue = {
      position,
      heading: this.stateValue.heading,
      velocity: {
        x: (climb.to.x - climb.from.x) / climb.duration,
        y: 0,
        z: (climb.to.z - climb.from.z) / climb.duration,
      },
      grounded: finished,
      mode: "on-foot",
    };
    if (finished) this.climb = null;
    this.refreshMotion(support, this.config.walkSpeed * 0.6, false, 0, false, !finished);
  }

  private buildMotion(snapshot: {
    ground: GroundSample | undefined;
    speed: number;
    landed: boolean;
    landingSpeed: number;
    jumped: boolean;
    climbing: boolean;
  }): PlayerMotion {
    const state = this.stateValue;
    const slope = snapshot.ground ? Math.acos(clamp(snapshot.ground.normal.y, 0, 1)) : 0;
    return {
      position: state.position,
      heading: state.heading,
      velocity: state.velocity,
      speed: snapshot.speed,
      verticalSpeed: state.velocity.y,
      grounded: state.grounded,
      mode: state.mode,
      slope,
      slopeNormal: snapshot.ground?.normal ?? { x: 0, y: 1, z: 0 },
      climbing: snapshot.climbing,
      sliding: state.grounded && slope > this.config.maxSlope,
      landedThisStep: snapshot.landed,
      landingSpeed: snapshot.landingSpeed,
      jumpedThisStep: snapshot.jumped,
      inputMagnitude: Math.hypot(this.input.forward, this.input.right),
      sprinting: this.input.sprint,
      moveYaw: this.movementYaw ? this.movementYaw() : state.heading,
      action: this.action,
      actionTime: this.action ? this.actionTime : 0,
      impactSide: this.impactSide,
    };
  }

  private refreshMotion(
    ground: GroundSample | undefined,
    speed: number,
    landed: boolean,
    landingSpeed: number,
    jumped: boolean,
    climbing: boolean,
  ): void {
    this.motionValue = this.buildMotion({
      ground,
      speed,
      landed,
      landingSpeed,
      jumped,
      climbing: climbing || this.climb !== null,
    });
  }

  private emitMove(): void {
    if (!this.events) return;
    this.events.emit("player:move", {
      position: this.stateValue.position,
      heading: this.stateValue.heading,
    });
  }
}

export function createPlayerController(options: PlayerControllerOptions): PlayerControllerHandle {
  return new ThirdPersonPlayer(options);
}
