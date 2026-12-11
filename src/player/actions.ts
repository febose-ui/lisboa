/**
 * On-foot actions layered over locomotion: punch, cover, stagger, a toppling
 * knock-down and getting up, plus health. Pure and deterministic: the caller
 * supplies held buttons, landing speed and the nearest wall, then reads the
 * state, pose and one-frame events. Movement stays with the controller; this
 * only scales or locks it.
 */

export type OnFootAction = "free" | "punch" | "cover" | "stagger" | "down" | "getup";

export interface WallProbe {
  /** Unit normal pointing from the wall towards the player. */
  readonly normalX: number;
  readonly normalZ: number;
  readonly distance: number;
}

export interface ActionInput {
  readonly punch: boolean;
  readonly cover: boolean;
  readonly jump: boolean;
  /** World-space movement intent, length ≤ 1. */
  readonly moveX: number;
  readonly moveZ: number;
}

export interface ActionContext {
  readonly grounded: boolean;
  /** Downward speed on the frame the player landed, otherwise 0. */
  readonly landingSpeed: number;
  readonly wall?: WallProbe | undefined;
}

export interface ActionEvents {
  /** The punch reached full extension this frame (apply the hit now). */
  readonly struck: boolean;
  readonly knockedDown: boolean;
  readonly damage: number;
  readonly enteredCover: boolean;
  readonly leftCover: boolean;
  readonly recovered: boolean;
}

export interface ActionPose {
  /** 0..1 extension of the punching arm. */
  readonly punch: number;
  /** −1 left hand, +1 right hand. */
  readonly punchHand: number;
  /** 0..1 crouch for cover and landing. */
  readonly crouch: number;
  /** Body pitch in radians: positive falls backwards, negative forwards. */
  readonly fallAngle: number;
  /** 0..1 guard pose with the fists raised. */
  readonly guard: number;
}

export const ACTION_TUNING = {
  punchStrikeAt: 0.13,
  punchDuration: 0.36,
  /** A press after this point of the punch queues the other hand. */
  punchComboAfter: 0.2,
  coverReach: 1.05,
  coverMoveScale: 0.45,
  punchMoveScale: 0.25,
  staggerSeconds: 0.55,
  /** Landing faster than this hurts (≈ 3 m drop). */
  hurtLandingSpeed: 11,
  /** Landing faster than this knocks the player down (≈ 5 m drop). */
  fallLandingSpeed: 14,
  landingDamagePerMps: 7,
  lieSeconds: 1.5,
  getupSeconds: 0.8,
  /** Toppling as a rigid 1.8 m body: θ'' = (3g / 2L) sin θ. */
  toppleRate: (3 * 9.81) / (2 * 1.8),
  regenDelay: 8,
  regenPerSecond: 2,
  maxHealth: 100,
} as const;

const NO_EVENTS: ActionEvents = {
  struck: false,
  knockedDown: false,
  damage: 0,
  enteredCover: false,
  leftCover: false,
  recovered: false,
};

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

export class OnFootActions {
  private stateValue: OnFootAction = "free";
  private elapsedValue = 0;
  private healthValue: number = ACTION_TUNING.maxHealth;
  private sinceDamage = Number.POSITIVE_INFINITY;
  private hand = 1;
  private queued = false;
  private struckThisPunch = false;
  private previousPunch = false;
  private previousCover = false;
  private coverWall: WallProbe | undefined;
  private wallLost = 0;
  private angle = 0;
  private angularVelocity = 0;
  private fallSign = 1;
  private settled = false;
  private lying = 0;
  private getupFrom = 0;
  private pendingKnock: { sign: number; speed: number; damage: number } | undefined;

  get state(): OnFootAction {
    return this.stateValue;
  }

  get elapsed(): number {
    return this.elapsedValue;
  }

  get health(): number {
    return this.healthValue;
  }

  get dead(): boolean {
    return this.healthValue <= 0;
  }

  /** Wall the player is in cover against, if any. */
  get cover(): WallProbe | undefined {
    return this.stateValue === "cover" ? this.coverWall : undefined;
  }

  /** Multiplier for walking speed; 0 means locomotion input is ignored. */
  get moveScale(): number {
    switch (this.stateValue) {
      case "free":
        return 1;
      case "punch":
        return ACTION_TUNING.punchMoveScale;
      case "cover":
        return ACTION_TUNING.coverMoveScale;
      case "stagger":
        return 0.2;
      default:
        return 0;
    }
  }

  get canJump(): boolean {
    return this.stateValue === "free" || this.stateValue === "cover";
  }

  /** True when the player may enter a car or interact. */
  get canInteract(): boolean {
    return this.stateValue === "free" || this.stateValue === "cover";
  }

  /**
   * Projects movement intent for the current state: along the wall in cover,
   * scaled while punching or staggering, zero while down.
   */
  constrainMove(moveX: number, moveZ: number): { x: number; z: number } {
    const scale = this.moveScale;
    if (scale === 0) return { x: 0, z: 0 };
    const wall = this.cover;
    if (wall) {
      const tangentX = -wall.normalZ;
      const tangentZ = wall.normalX;
      const along = moveX * tangentX + moveZ * tangentZ;
      return { x: tangentX * along * scale, z: tangentZ * along * scale };
    }
    return { x: moveX * scale, z: moveZ * scale };
  }

  /**
   * Knocks the player over (a car, a heavy fall). `dirX/dirZ` is the push in
   * world space, `facingX/facingZ` the player's facing; damage is in health points.
   */
  knockDown(
    dirX: number,
    dirZ: number,
    facingX: number,
    facingZ: number,
    speed: number,
    damage: number,
  ): void {
    if (this.stateValue === "down" && !this.settled) return;
    // Pushed from the front (against facing) the body falls backwards.
    const sign = dirX * facingX + dirZ * facingZ > 0 ? -1 : 1;
    this.pendingKnock = { sign, speed, damage };
  }

  hurt(damage: number): void {
    if (damage <= 0) return;
    this.healthValue = Math.max(0, this.healthValue - damage);
    this.sinceDamage = 0;
  }

  /** Full health, standing, no pending events (respawn or mission restart). */
  revive(): void {
    this.healthValue = ACTION_TUNING.maxHealth;
    this.sinceDamage = Number.POSITIVE_INFINITY;
    this.enter("free");
    this.angle = 0;
    this.angularVelocity = 0;
    this.pendingKnock = undefined;
    this.coverWall = undefined;
  }

  pose(): ActionPose {
    const t = this.elapsedValue;
    let punch = 0;
    if (this.stateValue === "punch") {
      const strike = ACTION_TUNING.punchStrikeAt;
      punch =
        t < strike
          ? (t / strike) ** 2
          : clamp(1 - (t - strike) / (ACTION_TUNING.punchDuration - strike), 0, 1);
    }
    let crouch = 0;
    if (this.stateValue === "cover") crouch = clamp(t / 0.18, 0, 1) * 0.32;
    if (this.stateValue === "stagger")
      crouch = Math.sin((t / ACTION_TUNING.staggerSeconds) * Math.PI) * 0.22;
    const guard = this.stateValue === "punch" ? 1 : 0;
    return { punch, punchHand: this.hand, crouch, fallAngle: this.angle * this.fallSign, guard };
  }

  update(dt: number, input: ActionInput, context: ActionContext): ActionEvents {
    if (!(dt > 0)) return NO_EVENTS;
    const punchPressed = input.punch && !this.previousPunch;
    const coverPressed = input.cover && !this.previousCover;
    this.previousPunch = input.punch;
    this.previousCover = input.cover;
    this.elapsedValue += dt;
    this.sinceDamage += dt;
    let struck = false;
    let knockedDown = false;
    let damage = 0;
    let enteredCover = false;
    let leftCover = false;
    let recovered = false;

    if (
      this.sinceDamage > ACTION_TUNING.regenDelay &&
      this.healthValue > 0 &&
      this.healthValue < ACTION_TUNING.maxHealth
    ) {
      this.healthValue = Math.min(
        ACTION_TUNING.maxHealth,
        this.healthValue + ACTION_TUNING.regenPerSecond * dt,
      );
    }

    if (context.landingSpeed > ACTION_TUNING.hurtLandingSpeed && this.stateValue !== "down") {
      const landingDamage =
        (context.landingSpeed - ACTION_TUNING.hurtLandingSpeed) * ACTION_TUNING.landingDamagePerMps;
      if (context.landingSpeed > ACTION_TUNING.fallLandingSpeed) {
        this.pendingKnock = {
          sign: -1,
          speed: context.landingSpeed * 0.15,
          damage: landingDamage,
        };
      } else {
        this.hurt(landingDamage);
        damage += landingDamage;
        if (this.stateValue === "cover") leftCover = true;
        this.enter("stagger");
      }
    }

    if (this.pendingKnock) {
      const knock = this.pendingKnock;
      this.pendingKnock = undefined;
      if (this.stateValue === "cover") leftCover = true;
      this.hurt(knock.damage);
      damage += knock.damage;
      this.fallSign = knock.sign;
      this.angle = Math.max(this.angle, 0.02);
      this.angularVelocity = Math.max(1.2, knock.speed * 0.35);
      this.settled = false;
      this.lying = 0;
      this.enter("down");
      knockedDown = true;
    }

    switch (this.stateValue) {
      case "free": {
        if (punchPressed && context.grounded) {
          this.startPunch();
        } else if (
          coverPressed &&
          context.wall &&
          context.wall.distance <= ACTION_TUNING.coverReach
        ) {
          this.coverWall = context.wall;
          this.wallLost = 0;
          this.enter("cover");
          enteredCover = true;
        }
        break;
      }
      case "punch": {
        if (punchPressed && this.elapsedValue >= ACTION_TUNING.punchComboAfter) this.queued = true;
        if (!this.struckThisPunch && this.elapsedValue >= ACTION_TUNING.punchStrikeAt) {
          this.struckThisPunch = true;
          struck = true;
        }
        if (this.elapsedValue >= ACTION_TUNING.punchDuration) {
          if (this.queued) {
            this.hand = -this.hand;
            this.startPunch();
          } else this.enter("free");
        }
        break;
      }
      case "cover": {
        const wall = context.wall;
        if (wall && wall.distance <= ACTION_TUNING.coverReach + 0.25) {
          this.coverWall = wall;
          this.wallLost = 0;
        } else this.wallLost += dt;
        const away =
          this.coverWall !== undefined
            ? input.moveX * this.coverWall.normalX + input.moveZ * this.coverWall.normalZ
            : 0;
        if (coverPressed || input.jump || this.wallLost > 0.2 || away > 0.7) {
          this.enter("free");
          leftCover = true;
        } else if (punchPressed) {
          this.startPunch();
          leftCover = true;
        }
        break;
      }
      case "stagger": {
        if (this.elapsedValue >= ACTION_TUNING.staggerSeconds) {
          this.enter("free");
          recovered = true;
        }
        break;
      }
      case "down": {
        if (!this.settled) {
          this.angularVelocity += ACTION_TUNING.toppleRate * Math.sin(this.angle) * dt;
          this.angle += this.angularVelocity * dt;
          if (this.angle >= Math.PI / 2) {
            this.angle = Math.PI / 2;
            if (this.angularVelocity > 1.4) this.angularVelocity *= -0.22;
            else {
              this.angularVelocity = 0;
              this.settled = true;
            }
          } else if (this.angularVelocity < 0 && this.angle < 1.2) {
            this.angularVelocity = Math.abs(this.angularVelocity) * 0.2;
          }
        } else {
          this.lying += dt;
          if (this.lying >= ACTION_TUNING.lieSeconds && !this.dead) {
            this.getupFrom = this.angle;
            this.enter("getup");
          }
        }
        break;
      }
      case "getup": {
        const progress = clamp(this.elapsedValue / ACTION_TUNING.getupSeconds, 0, 1);
        const eased = progress * progress * (3 - 2 * progress);
        this.angle = this.getupFrom * (1 - eased);
        if (progress >= 1) {
          this.angle = 0;
          this.enter("free");
          recovered = true;
        }
        break;
      }
    }

    if (!struck && !knockedDown && damage === 0 && !enteredCover && !leftCover && !recovered)
      return NO_EVENTS;
    return { struck, knockedDown, damage, enteredCover, leftCover, recovered };
  }

  private startPunch(): void {
    this.queued = false;
    this.struckThisPunch = false;
    this.enter("punch");
  }

  private enter(state: OnFootAction): void {
    this.stateValue = state;
    this.elapsedValue = 0;
    if (state !== "cover") this.coverWall = undefined;
  }
}
