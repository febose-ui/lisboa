import type { Vec3 } from "../contracts";
import type { RotationLike, Vec3Like } from "./physics";

/**
 * Quaternion helpers kept independent of the physics runtime.
 *
 * LISBOA uses a right-handed world: +X is east, +Y is up, +Z is south and a
 * heading of zero faces -Z. A positive heading rotates -Z towards -X (west).
 */

export function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

export function clamp01(value: number): number {
  return clamp(value, 0, 1);
}

export function isFiniteNumber(value: number): boolean {
  return typeof value === "number" && Number.isFinite(value);
}

export function quaternionFromYaw(yaw: number): RotationLike {
  return { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) };
}

/** Heading, then nose-up pitch, then roll to the left about the direction of travel. */
export function quaternionFromAngles(yaw: number, pitch: number, roll: number): RotationLike {
  const [sy, cy] = [Math.sin(yaw / 2), Math.cos(yaw / 2)];
  const [sp, cp] = [Math.sin(pitch / 2), Math.cos(pitch / 2)];
  const [sr, cr] = [Math.sin(roll / 2), Math.cos(roll / 2)];
  return {
    x: cy * sp * cr + sy * cp * sr,
    y: sy * cp * cr - cy * sp * sr,
    z: cy * cp * sr - sy * sp * cr,
    w: cy * cp * cr + sy * sp * sr,
  };
}

/** Rotates a vector by a unit quaternion. */
export function rotateVector(rotation: RotationLike, vector: Vec3Like): Vec3 {
  const { x: qx, y: qy, z: qz, w: qw } = rotation;
  const ix = qw * vector.x + qy * vector.z - qz * vector.y;
  const iy = qw * vector.y + qz * vector.x - qx * vector.z;
  const iz = qw * vector.z + qx * vector.y - qy * vector.x;
  const iw = -qx * vector.x - qy * vector.y - qz * vector.z;
  return {
    x: ix * qw + iw * -qx + iy * -qz - iz * -qy,
    y: iy * qw + iw * -qy + iz * -qx - ix * -qz,
    z: iz * qw + iw * -qz + ix * -qy - iy * -qx,
  };
}

/** Contract forward: local -Z in world space. */
export function forwardFromRotation(rotation: RotationLike): Vec3 {
  return rotateVector(rotation, { x: 0, y: 0, z: -1 });
}

export function upFromRotation(rotation: RotationLike): Vec3 {
  return rotateVector(rotation, { x: 0, y: 1, z: 0 });
}

export function rightFromRotation(rotation: RotationLike): Vec3 {
  return rotateVector(rotation, { x: 1, y: 0, z: 0 });
}

/** Yaw around +Y, with zero facing -Z. Projected onto the horizontal plane. */
export function headingFromRotation(rotation: RotationLike): number {
  const forward = forwardFromRotation(rotation);
  const horizontal = Math.hypot(forward.x, forward.z);
  if (horizontal < 1e-6) {
    // Pointing nearly straight up or down: a yaw still has to be reported.
    const right = rightFromRotation(rotation);
    return Math.atan2(-right.z, right.x) - Math.PI / 2;
  }
  return Math.atan2(-forward.x, -forward.z);
}

export function dot(a: Vec3Like, b: Vec3Like): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

export function addScaled(a: Vec3Like, b: Vec3Like, scale: number): Vec3 {
  return { x: a.x + b.x * scale, y: a.y + b.y * scale, z: a.z + b.z * scale };
}

export function length(vector: Vec3Like): number {
  return Math.hypot(vector.x, vector.y, vector.z);
}

export function scaleVector(vector: Vec3Like, scale: number): Vec3 {
  return { x: vector.x * scale, y: vector.y * scale, z: vector.z * scale };
}
