import { sampleGait } from "../game/gait";
import * as THREE from "three";
import { COURIER_LOOK, createPlayerAppearance, type PlayerLook } from "./appearance";
import { markMoving } from "../rendering/motion-vectors";
import type { AnimationState, PlayerAnimationClip } from "./animation";

export interface PlayerRigParts {
  readonly hips: THREE.Bone;
  readonly torso: THREE.Bone;
  readonly head: THREE.Bone;
  readonly leftArm: THREE.Bone;
  readonly rightArm: THREE.Bone;
  readonly leftLeg: THREE.Bone;
  readonly rightLeg: THREE.Bone;
  readonly leftFoot: THREE.Bone;
  readonly rightFoot: THREE.Bone;
  /** Elbow and knee joints. Optional so simpler rigs can omit them. */
  readonly leftForearm?: THREE.Bone;
  readonly rightForearm?: THREE.Bone;
  readonly leftShin?: THREE.Bone;
  readonly rightShin?: THREE.Bone;
}

export interface PlayerRig {
  setJacket?(colour: string): void;
  readonly group: THREE.Group;
  readonly parts: PlayerRigParts;
  readonly height: number;
  /** Body scale against the 1.8 m rig; strides shorten with it. */
  readonly stature?: number;
  dispose(): void;
}

interface Pose {
  bob: number;
  lean: number;
  roll: number;
  crouch: number;
  armLeftX: number;
  armRightX: number;
  armLeftZ: number;
  armRightZ: number;
  legLeftX: number;
  legRightX: number;
  legLeftZ: number;
  legRightZ: number;
  headX: number;
  headY: number;
  torsoY: number;
  strikeElbow: number | null;
}

const TWO_PI = Math.PI * 2;
const HIPS_HEIGHT = 0.9;

function emptyPose(): Pose {
  return {
    bob: 0,
    lean: 0,
    roll: 0,
    crouch: 0,
    armLeftX: 0,
    armRightX: 0,
    armLeftZ: 0.1,
    armRightZ: -0.1,
    legLeftX: 0,
    legRightX: 0,
    legLeftZ: 0.03,
    legRightZ: -0.03,
    headX: 0,
    headY: 0,
    torsoY: 0,
    strikeElbow: null,
  };
}

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

function poseForClip(state: AnimationState): Pose {
  const pose = emptyPose();
  const phase = state.phase * TWO_PI;
  const swing = Math.sin(phase);
  const swingBack = Math.sin(phase + Math.PI);

  switch (state.clip) {
    case "idle": {
      const breath = Math.sin(phase);
      pose.headY = breath * 0.07;
      pose.torsoY = -breath * 0.032;
      pose.lean = 0.01;
      pose.armLeftZ = 0.055 + breath * 0.01;
      pose.armRightZ = -0.055 - breath * 0.01;
      break;
    }
    case "walk":
    case "run": {
      const running = state.clip === "run";
      const amplitude = running ? 0.74 : 0.35;
      const swing = Math.cos(phase) * clamp(state.speedScale, 0.65, 1.1);
      pose.armLeftX = -swing * amplitude - (running ? 0.4 : 0.09);
      pose.armRightX = swing * amplitude - (running ? 0.4 : 0.09);
      // The rig faces -Z, so forward lean is negative around X.
      pose.lean = -0.02 - 0.72 * state.lean;
      pose.torsoY = swing * (running ? 0.16 : 0.1);
      pose.headY = -pose.torsoY * 0.7;
      break;
    }
    case "jump": {
      pose.legLeftX = -0.55;
      pose.legRightX = 0.32;
      pose.legLeftZ = 0.12;
      pose.armLeftX = -1.25;
      pose.armRightX = -1.05;
      pose.armLeftZ = 0.35;
      pose.armRightZ = -0.35;
      pose.lean = 0.06;
      pose.headX = -0.08;
      break;
    }
    case "fall": {
      pose.legLeftX = 0.24;
      pose.legRightX = -0.18;
      pose.legLeftZ = 0.18;
      pose.legRightZ = -0.18;
      pose.armLeftX = -1.7;
      pose.armRightX = -1.55;
      pose.armLeftZ = 0.5;
      pose.armRightZ = -0.5;
      pose.lean = 0.1;
      pose.headX = 0.1;
      break;
    }
    case "land": {
      const settle = Math.sin(Math.min(1, state.elapsed / 0.18) * Math.PI);
      pose.crouch = 0.16 * settle;
      pose.legLeftX = -0.32 * settle;
      pose.legRightX = 0.24 * settle;
      pose.armLeftX = 0.35 * settle;
      pose.armRightX = 0.28 * settle;
      pose.armLeftZ = 0.28;
      pose.armRightZ = -0.28;
      pose.lean = 0.12 * settle;
      break;
    }
    case "climb": {
      const reach = Math.sin(phase);
      pose.armLeftX = -2.3 + reach * 0.35;
      pose.armRightX = -2.3 - reach * 0.35;
      pose.armLeftZ = 0.24;
      pose.armRightZ = -0.24;
      pose.legLeftX = 0.42 + reach * 0.25;
      pose.legRightX = 0.42 - reach * 0.25;
      pose.legLeftZ = 0.1;
      pose.legRightZ = -0.1;
      pose.lean = -0.14;
      pose.headX = -0.2;
      break;
    }
    case "slide": {
      pose.legLeftX = 0.5;
      pose.legRightX = 0.42;
      pose.legLeftZ = 0.16;
      pose.legRightZ = -0.16;
      pose.armLeftX = -0.9;
      pose.armRightX = -0.9;
      pose.armLeftZ = 0.6;
      pose.armRightZ = -0.6;
      pose.lean = -0.26;
      pose.crouch = 0.1;
      break;
    }
    case "punch": {
      const progress = state.elapsed;
      const reach =
        clamp((progress - 0.09) / 0.1, 0, 1) * (1 - clamp((progress - 0.25) / 0.22, 0, 1));
      pose.armRightX = 0.55 + reach * 1.03;
      pose.armLeftX = 0.48;
      pose.armRightZ = -0.22 + reach * 0.15;
      pose.strikeElbow = 1.35 - reach * 1.3;
      pose.torsoY = 0.32 - reach * 0.82;
      pose.lean = 0.03 - reach * 0.23;
      pose.crouch = 0.08;
      pose.legLeftX = 0.15;
      pose.legRightX = -0.3;
      break;
    }
    case "cover": {
      pose.crouch = 0.34;
      pose.lean = -0.08;
      pose.armLeftX = 0.52;
      pose.armRightX = 0.48;
      pose.legLeftX = 0.18 + swing * 0.26;
      pose.legRightX = 0.18 + swingBack * 0.26;
      pose.headY = 0.32;
      break;
    }
    case "knockdown": {
      const tumble = clamp(state.elapsed / 0.36, 0, 1);
      const recover = 1 - clamp((state.elapsed - 1.07) / 0.56, 0, 1);
      const sprawl = tumble * recover;
      const side = state.impactSide ?? 1;
      pose.roll = -side * sprawl * 1.5;
      pose.lean = sprawl * 0.42;
      pose.crouch = sprawl * 0.66;
      pose.armLeftX = -0.4 * sprawl;
      pose.armRightX = 0.83 * sprawl;
      pose.armLeftZ = 0.1 + sprawl * 0.92;
      pose.armRightZ = -0.1 - sprawl * 0.79;
      pose.legLeftX = 0.51 * sprawl;
      pose.legRightX = -0.3 * sprawl;
      pose.legLeftZ = 0.36 * sprawl;
      pose.legRightZ = -0.27 * sprawl;
      break;
    }
  }
  return pose;
}

function blendPose(from: Pose, to: Pose, t: number): Pose {
  const lerp = (a: number, b: number) => a + (b - a) * t;
  return {
    bob: lerp(from.bob, to.bob),
    lean: lerp(from.lean, to.lean),
    roll: lerp(from.roll, to.roll),
    crouch: lerp(from.crouch, to.crouch),
    armLeftX: lerp(from.armLeftX, to.armLeftX),
    armRightX: lerp(from.armRightX, to.armRightX),
    armLeftZ: lerp(from.armLeftZ, to.armLeftZ),
    armRightZ: lerp(from.armRightZ, to.armRightZ),
    legLeftX: lerp(from.legLeftX, to.legLeftX),
    legRightX: lerp(from.legRightX, to.legRightX),
    legLeftZ: lerp(from.legLeftZ, to.legLeftZ),
    legRightZ: lerp(from.legRightZ, to.legRightZ),
    headX: lerp(from.headX, to.headX),
    headY: lerp(from.headY, to.headY),
    torsoY: lerp(from.torsoY, to.torsoY),
    strikeElbow: to.strikeElbow,
  };
}

/** One skinned mesh driven by the existing third-person animation poses. */
export function createPlayerRig(look: PlayerLook = COURIER_LOOK, stature = 1): PlayerRig {
  const group = new THREE.Group();
  group.name = "lisboa-player";
  function bone(parent: THREE.Object3D, x: number, y: number, z = 0) {
    const joint = new THREE.Bone();
    joint.position.set(x, y, z);
    parent.add(joint);
    return joint;
  }
  const hips = bone(group, 0, HIPS_HEIGHT);
  const torso = bone(hips, 0, 0.08);
  const head = bone(torso, 0, 0.665);
  function arm(side: number) {
    const shoulder = bone(torso, side * (look.slim ? 0.166 : 0.192), 0.454);
    return { shoulder, forearm: bone(shoulder, 0, -0.274) };
  }
  function leg(side: number) {
    const thigh = bone(hips, side * 0.091, 0);
    const shin = bone(thigh, 0, -0.42);
    return { thigh, shin, foot: bone(shin, 0, -0.41) };
  }
  const left = arm(1);
  const right = arm(-1);
  const leftLeg = leg(1);
  const rightLeg = leg(-1);
  const appearance = createPlayerAppearance(
    group,
    {
      hips,
      torso,
      head,
      arms: [left, right],
      legs: [leftLeg, rightLeg],
    },
    look,
  );
  group.scale.setScalar(stature);
  markMoving(group);
  return {
    group,
    height: 1.8 * stature,
    stature,
    parts: {
      hips,
      torso,
      head,
      leftArm: left.shoulder,
      rightArm: right.shoulder,
      leftForearm: left.forearm,
      rightForearm: right.forearm,
      leftLeg: leftLeg.thigh,
      rightLeg: rightLeg.thigh,
      leftShin: leftLeg.shin,
      rightShin: rightLeg.shin,
      leftFoot: leftLeg.foot,
      rightFoot: rightLeg.foot,
    },
    setJacket: appearance.setJacket,
    dispose: appearance.dispose,
  };
}

/**
 * Applies the animation state to the rig. The previous clip is mixed in until
 * the current one settles, which keeps direction changes from snapping.
 */
export function applyPlayerPose(rig: PlayerRig, state: AnimationState): void {
  const current = poseForClip(state);
  const previous = poseForClip({
    ...state,
    clip: state.previous as PlayerAnimationClip,
  });
  const pose = blendPose(previous, current, clamp(state.blend, 0, 1));

  const { parts } = rig;
  const locomotion = (clip: string) => clip === "walk" || clip === "run";
  const walking = locomotion(state.clip);
  const weight = (walking ? state.blend : 0) + (locomotion(state.previous) ? 1 - state.blend : 0);
  const run =
    (state.clip === "run" ? state.blend : 0) + (state.previous === "run" ? 1 - state.blend : 0);
  const stride = state.stride ?? (state.clip === "run" ? 2.35 : 1.45);
  const gait = sampleGait(state.phase, stride, run);
  const mix = (a: number, b: number) => a + (b - a) * weight;
  // Lean from the waist so the hips cannot rotate the planted foot off the ground.
  parts.torso.rotation.z = -gait.weight * 0.05 * weight;
  pose.bob = mix(pose.bob, gait.bob);
  pose.legLeftX = mix(pose.legLeftX, gait.left.hip);
  pose.legRightX = mix(pose.legRightX, gait.right.hip);
  pose.legLeftZ *= 1 - weight;
  pose.legRightZ *= 1 - weight;
  parts.hips.position.y = HIPS_HEIGHT - pose.crouch + pose.bob;
  parts.hips.rotation.x = pose.lean * 0.35 * (1 - weight);
  parts.hips.rotation.z = pose.roll;
  parts.torso.rotation.x = pose.lean - parts.hips.rotation.x;
  parts.torso.rotation.y = pose.torsoY;
  parts.head.rotation.x = pose.headX - pose.lean * 0.45;
  parts.head.rotation.y = pose.headY;

  // Aiming twists these; start every frame from the plain clip.
  parts.hips.rotation.y = 0;
  parts.leftArm.rotation.y = 0;
  parts.rightArm.rotation.y = 0;
  parts.leftArm.rotation.x = pose.armLeftX;
  parts.rightArm.rotation.x = pose.armRightX;
  parts.leftArm.rotation.z = pose.armLeftZ;
  parts.rightArm.rotation.z = pose.armRightZ;

  parts.leftLeg.rotation.x = pose.legLeftX;
  parts.rightLeg.rotation.x = pose.legRightX;
  parts.leftLeg.rotation.z = pose.legLeftZ;
  parts.rightLeg.rotation.z = pose.legRightZ;

  // Knees fold as a leg trails behind the body; elbows stay softly bent and
  // close further on the forward swing.
  const kneeLeft = 0.12 + Math.max(0, -pose.legLeftX) * 1.25 + pose.crouch * 2.2;
  const kneeRight = 0.12 + Math.max(0, -pose.legRightX) * 1.25 + pose.crouch * 2.2;
  if (parts.leftShin) parts.leftShin.rotation.x = -kneeLeft;
  if (parts.rightShin) parts.rightShin.rotation.x = -kneeRight;
  if (parts.leftForearm) parts.leftForearm.rotation.x = 0.22 + Math.max(0, pose.armLeftX) * 0.7;
  if (parts.rightForearm)
    parts.rightForearm.rotation.x = pose.strikeElbow ?? 0.22 + Math.max(0, pose.armRightX) * 0.7;

  const ankleLeft = parts.leftShin ? kneeLeft - pose.legLeftX : 0;
  const ankleRight = parts.rightShin ? kneeRight - pose.legRightX : 0;
  parts.leftFoot.rotation.x = Math.min(
    1.2,
    -pose.legLeftX * 0.55 + pose.crouch * 1.4 + ankleLeft * 0.6,
  );
  parts.rightFoot.rotation.x = Math.min(
    1.2,
    -pose.legRightX * 0.55 + pose.crouch * 1.4 + ankleRight * 0.6,
  );

  if (weight > 0) {
    if (parts.leftShin) parts.leftShin.rotation.x = mix(-kneeLeft, gait.left.knee);
    if (parts.rightShin) parts.rightShin.rotation.x = mix(-kneeRight, gait.right.knee);
    parts.leftFoot.rotation.x = mix(parts.leftFoot.rotation.x, -gait.left.hip - gait.left.knee);
    parts.rightFoot.rotation.x = mix(parts.rightFoot.rotation.x, -gait.right.hip - gait.right.knee);
    if (parts.leftForearm) parts.leftForearm.rotation.x += run * 0.81;
    if (parts.rightForearm) parts.rightForearm.rotation.x += run * 0.81;
  }
}
