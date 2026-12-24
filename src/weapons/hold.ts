import { Matrix4, Quaternion, Vector3, type Bone } from "three";
import type { PlayerRigParts } from "../player/rig";
import type { WeaponId } from "./state";

/** Shoulder to elbow and elbow to palm on the player rig, in metres. */
const UPPER = 0.274;
const LOWER = 0.302;

interface Grip {
  /** Grip position from the shoulder line at the aim, and lowered. */
  readonly aim: readonly [number, number, number];
  readonly low: readonly [number, number, number];
  /** Lowered muzzle direction. */
  readonly rest: readonly [number, number, number];
  /** Where the off hand holds, in weapon space. */
  readonly support: readonly [number, number, number];
}

const GRIPS: Readonly<Record<WeaponId, Grip>> = {
  brisa: {
    aim: [0.045, -0.02, -0.47],
    low: [0.09, -0.27, -0.33],
    rest: [-0.12, -0.7, -1],
    support: [-0.034, -0.02, 0.004],
  },
  nortada: {
    aim: [0.12, -0.05, -0.25],
    low: [0.13, -0.22, -0.2],
    rest: [-0.55, -0.5, -1],
    support: [-0.012, 0.012, -0.19],
  },
};
/** Height of the shoulder line in torso space. */
const SHOULDERS = 0.45;

const target = new Vector3();
const reach = new Vector3();
const pole = new Vector3();
const elbow = new Vector3();
const upper = new Vector3();
const lower = new Vector3();
const xAxis = new Vector3();
const yAxis = new Vector3();
const zAxis = new Vector3();
const basis = new Matrix4();
const solved = new Quaternion();

/** Two-bone reach in torso space; `weight` blends over the animated arm. */
export function reachArm(
  shoulder: Bone,
  forearm: Bone,
  goal: Vector3,
  side: number,
  weight: number,
) {
  reach.subVectors(goal, shoulder.position);
  const distance = Math.min(UPPER + LOWER - 0.002, Math.max(0.12, reach.length()));
  reach.normalize();
  // Elbows hang down and a little outwards.
  pole.set(side * 0.55, -1, 0.25);
  pole.addScaledVector(reach, -pole.dot(reach)).normalize();
  const cos = (UPPER ** 2 + distance ** 2 - LOWER ** 2) / (2 * UPPER * distance);
  const sin = Math.sqrt(Math.max(0, 1 - cos * cos));
  upper.copy(reach).multiplyScalar(cos).addScaledVector(pole, sin);
  elbow.copy(upper).multiplyScalar(UPPER);
  lower.copy(reach).multiplyScalar(distance).sub(elbow).normalize();
  // The elbow hinges about local X, swinging the forearm from -Y towards -Z.
  yAxis.copy(upper).negate();
  zAxis.copy(lower).addScaledVector(upper, -lower.dot(upper)).normalize().negate();
  xAxis.crossVectors(yAxis, zAxis);
  solved.setFromRotationMatrix(basis.makeBasis(xAxis, yAxis, zAxis));
  shoulder.quaternion.slerp(solved, weight);
  const bend = Math.acos(Math.max(-1, Math.min(1, lower.dot(upper))));
  forearm.rotation.x += (bend - forearm.rotation.x) * weight;
}

const forward = new Vector3();
const low = new Vector3();
const spine = new Quaternion();
const up = new Vector3(0, 1, 0);
const origin = new Vector3();

export interface HoldPose {
  /** 0 lowered, 1 on target. */
  readonly raise: number;
  /** 0 empty-handed, 1 drawn. */
  readonly drawn: number;
  readonly recoil: number;
  /** 0..1 through a reload, or 0. */
  readonly reload: number;
  /** World direction from the player to the aim point. */
  readonly direction: Vector3;
}

/**
 * Places the weapon in torso space and brings both hands to it. The rig names
 * its sides as seen from the front, so its `left` arm is the character's right.
 */
export function holdWeapon(
  parts: PlayerRigParts,
  id: WeaponId,
  pose: HoldPose,
  position: Vector3,
  quaternion: Quaternion,
) {
  const grip = GRIPS[id];
  parts.torso.updateWorldMatrix(true, false);
  parts.torso.getWorldQuaternion(spine).invert();
  forward.copy(pose.direction).applyQuaternion(spine).normalize();
  low.fromArray(grip.rest).normalize();
  forward.lerpVectors(low, forward, pose.raise).normalize();
  // Matrix4.lookAt points -Z at the target, which is the muzzle.
  quaternion.setFromRotationMatrix(basis.lookAt(origin, forward, up));
  position.fromArray(grip.aim).applyQuaternion(quaternion);
  target.fromArray(grip.low);
  position.lerpVectors(target, position, pose.raise);
  position.y += SHOULDERS;
  position.addScaledVector(forward, -0.035 * pose.recoil);
  position.y += 0.012 * pose.recoil * pose.raise;
  // Drawn from the hip.
  const out = 1 - pose.drawn;
  position.x += (0.17 - position.x) * out;
  position.y += (0.02 - position.y) * out;
  position.z += (0.02 - position.z) * out;

  const { leftArm, leftForearm, rightArm, rightForearm } = parts;
  if (!leftForearm || !rightForearm) return;
  reachArm(leftArm, leftForearm, position, 1, pose.drawn);
  target.fromArray(grip.support).applyQuaternion(quaternion).add(position);
  // The off hand fetches a magazine from the belt and comes back.
  const fetch = Math.sin(Math.PI * Math.min(1, pose.reload * 1.1)) ** 0.7 || 0;
  if (fetch > 0) target.lerp(elbow.set(-0.17, 0.04, -0.1), fetch);
  reachArm(rightArm, rightForearm, target.clone(), -1, pose.drawn);
}
