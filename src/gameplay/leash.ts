import { Vector3 } from "three";
import type { Vec3 } from "../contracts";

export const radius = 0.21;
export const reach = 4;
const dt = 1 / 60;
type Sweep = (origin: Vec3, delta: Vec3) => { time_of_impact: number; normal1: Vec3 } | null;

export class Leash {
  readonly anchor = new Vector3();
  readonly position = new Vector3();
  readonly velocity = new Vector3();
  private readonly delta = new Vector3();
  private readonly normal = new Vector3();
  floor = 0;
  impact = 0;
  private readonly previousPlayer = new Vector3();
  private readonly previousBall = new Vector3();
  private readonly carry = new Vector3();
  private recallTicks = 0;
  private returning = false;
  private cooldown = 0;
  private queuedKick = false;
  private get closeEnough() {
    return (
      this.position.distanceToSquared(this.previousPlayer) < 1.55 &&
      this.position.y - this.previousPlayer.y < 0.65
    );
  }

  constructor(
    private height: (x: number, z: number) => number | undefined,
    private sweep?: Sweep,
  ) {}
  get kickPose() {
    return Math.sin(Math.PI * Math.min(1, (24 - this.cooldown) / 20));
  }
  private grip(p: Vec3, h: number) {
    this.anchor.set(p.x, p.y + 0.99, p.z);
    const arm = this.delta.set(
      0.42 * Math.cos(h) - 0.25 * Math.sin(h),
      0,
      -0.42 * Math.sin(h) - 0.25 * Math.cos(h),
    );
    const hit = this.sweep?.(this.anchor, arm);
    this.anchor.addScaledVector(arm, hit ? Math.max(0, hit.time_of_impact - 0.02) : 1);
  }
  private rest(out: Vector3, p: Vec3, h: number) {
    return out.set(
      p.x - 0.74 * Math.sin(h) + 0.46 * Math.cos(h),
      p.y + radius,
      p.z - 0.74 * Math.cos(h) - 0.46 * Math.sin(h),
    );
  }
  get state() {
    if (this.returning) return "Recalling";
    if (this.position.distanceTo(this.anchor) > reach * 0.9) return "Taut";
    return this.cooldown ? "In flight" : this.closeEnough ? "Ready" : "Returning";
  }
  reset(p: Vec3, h: number) {
    this.grip(p, h);
    this.previousPlayer.copy(p);
    this.rest(this.position, p, h);
    this.velocity.setScalar(0);
    this.cooldown = this.impact = 0;
    this.returning = this.queuedKick = false;
    this.resolve(p);
  }
  kick(h: number) {
    if (this.cooldown || this.queuedKick) return;
    if (!this.closeEnough) {
      this.recall();
      this.queuedKick = true;
      return;
    }
    this.velocity.set(-13 * Math.sin(h), 4.6, -13 * Math.cos(h));
    this.cooldown = 24;
    this.returning = false;
    this.impact = 1;
  }
  recall() {
    this.queuedKick = false;
    this.recallTicks = 0;
    this.returning = true;
    this.cooldown = 0;
  }
  private bounce(normal: Vector3, restitution: number) {
    const speed = this.velocity.dot(normal);
    if (speed < 0) {
      this.velocity.addScaledVector(normal, -(1 + restitution) * speed);
      this.impact = Math.max(this.impact, Math.min(1, -speed / 6));
    }
  }
  private sweepBall(origin: Vector3, delta: Vector3) {
    const hit = this.sweep?.(origin, delta);
    if (!hit) return;
    const normal = this.normal.copy(hit.normal1);
    this.bounce(normal, 0.56);
    let fraction = Math.max(0, hit.time_of_impact - 0.002);
    if (delta.y < 0 && Math.abs(normal.y) < 0.2) {
      delta.addScaledVector(normal, -(1 - fraction) * Math.min(0, delta.dot(normal)));
      const slide = this.sweep?.(origin, delta);
      fraction = slide ? Math.max(0, slide.time_of_impact - 0.002) : 1;
    }
    this.position.copy(origin).addScaledVector(delta, fraction);
  }
  private resolve(p: Vec3) {
    const b = this.position,
      v = this.velocity,
      d = this.delta;
    d.subVectors(b, this.anchor);
    if (d.lengthSq() > reach * reach) {
      d.normalize();
      b.copy(this.anchor).addScaledVector(d, reach);
      this.normal.copy(d).negate();
      this.bounce(this.normal, 0.48);
    }
    // Sweep from the grip so even a recall or a turn around a corner cannot thread through a wall.
    d.subVectors(b, this.anchor);
    this.sweepBall(this.anchor, d);
    this.floor = this.height(b.x, b.z) ?? p.y;
    if (this.floor + radius > this.anchor.y || !Number.isFinite(this.floor)) {
      b.set(p.x, p.y + radius, p.z);
      v.setScalar(0);
      this.floor = p.y;
    }
    if (b.y <= this.floor + radius) {
      b.y = this.floor + radius;
      if (v.y < -0.85) this.bounce(this.normal.set(0, 1, 0), 0.55);
      else v.y = Math.max(0, v.y);
      v.x *= 0.967;
      v.z *= 0.967;
    }
  }
  step(p: Vec3, h: number) {
    if (
      this.previousPlayer.distanceToSquared(p) > 25 ||
      !Number.isFinite(this.position.lengthSq() + this.velocity.lengthSq())
    )
      return this.reset(p, h);
    this.grip(p, h);
    this.carry.subVectors(p, this.previousPlayer);
    this.previousPlayer.copy(p);
    this.impact *= 0.76;
    if (this.cooldown) this.cooldown--;
    const b = this.position,
      v = this.velocity;
    const target = this.rest(this.delta, p, h).sub(b);
    target.y = 0;
    if (
      this.returning &&
      (++this.recallTicks >= 50 || (target.lengthSq() < 0.008 && b.y - this.floor - radius < 0.07))
    ) {
      this.returning = false;
      v.x = v.z = 0;
      if (this.queuedKick) {
        this.queuedKick = false;
        if (this.closeEnough) this.kick(h);
      }
    }
    // Carry the resting ball with the runner, leaving a kicked ball in world space.
    this.previousBall.copy(b);
    if (!this.cooldown) {
      const k = this.returning ? 155 : 54;
      const drag = this.returning ? 0.7 : 0.84;
      target.x -= this.carry.x;
      target.z -= this.carry.z;
      v.addScaledVector(target, k * dt);
      v.x *= drag;
      v.z *= drag;
      b.x += this.carry.x;
      b.z += this.carry.z;
      if (this.returning) v.y = Math.min(v.y, -Math.max(0, b.y - this.floor - radius) * 9);
    }
    v.y -= 13 * dt;
    b.addScaledVector(v, dt);
    // A turn or an early recall must go around the legs instead of through them.
    const normal = this.normal.set(b.x - p.x, 0, b.z - p.z);
    const clearance = radius + 0.21;
    if (b.y < p.y + 1.5 && b.y > p.y - radius && normal.lengthSq() < clearance * clearance) {
      if (normal.lengthSq() < 1e-8) normal.set(Math.cos(h), 0, -Math.sin(h));
      normal.normalize();
      b.x = p.x + normal.x * clearance;
      b.z = p.z + normal.z * clearance;
      this.bounce(normal, 0.18);
      // A perfectly opposed target has no tangential force. Pick the grip
      // side to break that symmetry, then let the spring take over.
      const tangent = v.x * normal.z - v.z * normal.x;
      if (!this.cooldown && Math.abs(tangent) < 0.5 && target.dot(normal) < -0.4) {
        const direction = normal.z * Math.cos(h) + normal.x * Math.sin(h) >= 0 ? 1 : -1;
        v.x += normal.z * direction;
        v.z -= normal.x * direction;
      }
    }
    // Sweep the actual path as well as the cord. These differ on lateral turns.
    const path = this.delta.subVectors(b, this.previousBall);
    if (path.lengthSq() > 0.0001) this.sweepBall(this.previousBall, path);
    this.resolve(p);
  }
}
