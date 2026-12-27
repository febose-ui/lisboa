import type { PlayerAction, PlayerMotion } from "./controller";

export type PlayerAnimationClip =
  "idle" | "walk" | "run" | "jump" | "fall" | "land" | "climb" | "slide" | PlayerAction;

export interface AnimationState {
  readonly clip: PlayerAnimationClip;
  readonly previous: PlayerAnimationClip;
  /** Weight of the current clip, 0 at the transition and 1 once settled. */
  readonly blend: number;
  /** Normalized locomotion cycle in [0, 1). */
  readonly phase: number;
  /** Ground covered per full cycle in metres. */
  readonly stride?: number;
  /** Multiplier for the clip playback rate. */
  readonly speedScale: number;
  /** Forward body lean in radians, positive leans into the movement. */
  readonly lean: number;
  /** Seconds spent in the current clip. */
  readonly elapsed: number;
  readonly impactSide?: number;
}

export interface AnimationSnapshot {
  readonly speed: number;
  readonly sprinting: boolean;
  readonly grounded: boolean;
  readonly verticalSpeed: number;
  readonly sliding: boolean;
  readonly climbing: boolean;
  readonly landed: boolean;
  readonly action?: PlayerAction | null;
  readonly impactSide?: number;
  /** Stepping backwards while facing a target: the stride plays in reverse. */
  readonly backward?: boolean;
}

export interface LocomotionAnimatorOptions {
  readonly walkSpeed?: number;
  readonly runSpeed?: number;
  readonly walkStride?: number;
  readonly runStride?: number;
  /** Seconds each transition takes to settle. */
  readonly blendTime?: number;
  /** Seconds the landing clip is held. */
  readonly landHold?: number;
}

const CLIP_BLEND: Readonly<Record<PlayerAnimationClip, number>> = {
  idle: 0.22,
  walk: 0.16,
  run: 0.14,
  jump: 0.1,
  fall: 0.12,
  land: 0.1,
  climb: 0.14,
  slide: 0.18,
  punch: 0.07,
  cover: 0.13,
  knockdown: 0.035,
};

const LOOPING = new Set<PlayerAnimationClip>(["idle", "walk", "run", "climb", "slide", "cover"]);

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

function wrapPhase(phase: number): number {
  const wrapped = phase % 1;
  return wrapped < 0 ? wrapped + 1 : wrapped;
}

/**
 * Pure animation state machine. The renderer decides how clips are expressed;
 * this class only picks the clip, blend weight, phase and lean from motion.
 */
export class LocomotionAnimator {
  private readonly walkSpeed: number;
  private readonly runSpeed: number;
  private readonly walkStride: number;
  private readonly runStride: number;
  private readonly blendTime: number;
  private readonly landHold: number;

  private clipValue: PlayerAnimationClip = "idle";
  private previousValue: PlayerAnimationClip = "idle";
  private blendValue = 1;
  private phaseValue = 0;
  private leanValue = 0;
  private elapsedValue = 0;
  private landTimer = 0;
  private smoothingSpeed = 0;
  private impactSide = 1;

  constructor(options: LocomotionAnimatorOptions = {}) {
    this.walkSpeed = options.walkSpeed ?? 2.4;
    this.runSpeed = options.runSpeed ?? 6.2;
    this.walkStride = options.walkStride ?? 1.45;
    this.runStride = options.runStride ?? 2.35;
    this.blendTime = options.blendTime ?? 0.16;
    this.landHold = options.landHold ?? 0.18;
  }

  get state(): AnimationState {
    return {
      clip: this.clipValue,
      previous: this.previousValue,
      blend: this.blendValue,
      phase: this.phaseValue,
      stride: this.clipValue === "run" ? this.runStride : this.walkStride,
      speedScale: this.speedScale(),
      lean: this.leanValue,
      elapsed: this.elapsedValue,
      impactSide: this.impactSide,
    };
  }

  reset(clip: PlayerAnimationClip = "idle"): void {
    this.clipValue = clip;
    this.previousValue = clip;
    this.blendValue = 1;
    this.phaseValue = 0;
    this.leanValue = 0;
    this.elapsedValue = 0;
    this.landTimer = 0;
    this.smoothingSpeed = 0;
    this.impactSide = 1;
  }

  update(deltaSeconds: number, motion: AnimationSnapshot): void {
    if (!(deltaSeconds > 0) || !Number.isFinite(deltaSeconds)) return;
    const dt = Math.min(deltaSeconds, 0.1);
    this.impactSide = motion.impactSide ?? 1;
    this.elapsedValue += dt;

    if (motion.landed) this.landTimer = this.landHold;
    else this.landTimer = Math.max(0, this.landTimer - dt);

    const next = this.selectClip(motion);
    if (next !== this.clipValue) {
      this.previousValue = this.clipValue;
      this.clipValue = next;
      this.blendValue = 0;
      this.elapsedValue = 0;
      if (!LOOPING.has(next)) this.phaseValue = 0;
    }
    const blendSeconds = CLIP_BLEND[this.clipValue] * (this.blendTime / 0.16);
    this.blendValue = clamp(this.blendValue + dt / Math.max(1e-4, blendSeconds), 0, 1);

    const speed = Math.max(0, motion.speed);
    this.smoothingSpeed += (speed - this.smoothingSpeed) * Math.min(1, dt * 12);
    this.updatePhase(dt, motion, next);
    this.leanValue = this.targetLean(motion);
  }

  private selectClip(motion: AnimationSnapshot): PlayerAnimationClip {
    if (motion.action) return motion.action;
    if (motion.climbing) return "climb";
    if (motion.sliding) return "slide";
    if (!motion.grounded) {
      if (motion.verticalSpeed > 1.2) return "jump";
      if (motion.verticalSpeed < -1.5) return "fall";
      return "jump";
    }
    if (this.landTimer > 0) return "land";
    if (motion.speed < 0.18) return "idle";
    if (motion.sprinting || motion.speed > this.walkSpeed * 1.35) return "run";
    return "walk";
  }

  private updatePhase(dt: number, motion: AnimationSnapshot, clip: PlayerAnimationClip): void {
    const speed = Math.max(0, motion.speed);
    switch (clip) {
      case "idle":
        this.phaseValue = wrapPhase(this.phaseValue + dt * 0.22);
        break;
      case "walk":
        this.phaseValue = wrapPhase(
          this.phaseValue + (speed / this.walkStride) * dt * (motion.backward ? -1 : 1),
        );
        break;
      case "run":
        this.phaseValue = wrapPhase(this.phaseValue + (speed / this.runStride) * dt);
        break;
      case "jump":
      case "fall":
        this.phaseValue = wrapPhase(this.phaseValue + dt * 1.4);
        break;
      case "land":
        this.phaseValue = wrapPhase(this.phaseValue + dt * 3.2);
        break;
      case "climb":
        this.phaseValue = wrapPhase(this.phaseValue + dt * 1.15);
        break;
      case "slide":
        this.phaseValue = wrapPhase(this.phaseValue + dt * (0.8 + speed * 0.18));
        break;
      case "cover":
        this.phaseValue = wrapPhase(this.phaseValue + speed * dt * 1.15);
        break;
      case "punch":
      case "knockdown":
        break;
    }
  }

  private speedScale(): number {
    if (this.clipValue === "walk") return clamp(this.smoothingSpeed / this.walkSpeed, 0.55, 1.35);
    if (this.clipValue === "run") return clamp(this.smoothingSpeed / this.runSpeed, 0.7, 1.2);
    if (this.clipValue === "slide")
      return clamp(0.8 + this.smoothingSpeed / this.runSpeed, 0.8, 1.5);
    return 1;
  }

  private targetLean(motion: AnimationSnapshot): number {
    if (motion.climbing) return -0.12;
    if (motion.sliding) return -0.28;
    if (!motion.grounded) return motion.verticalSpeed > 0 ? 0.08 : 0.16;
    return clamp((this.smoothingSpeed / this.runSpeed) * 0.24, 0, 0.24);
  }
}

/** `stature` scales the stride with the body, so shorter legs step faster. */
export function animationSnapshotFromMotion(
  motion: PlayerMotion,
  stature = 1,
  backward = false,
): AnimationSnapshot {
  return {
    speed: motion.speed / stature,
    ...(backward ? { backward } : {}),
    sprinting: motion.sprinting,
    grounded: motion.grounded,
    verticalSpeed: motion.verticalSpeed,
    sliding: motion.sliding,
    climbing: motion.climbing,
    landed: motion.landedThisStep,
    action: motion.action,
    impactSide: motion.impactSide,
  };
}
