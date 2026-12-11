import * as THREE from "three";
import type { ActionPose } from "./actions";
import type { AnimationState, PlayerAnimationClip } from "./animation";

export interface PlayerRigParts {
  readonly hips: THREE.Group;
  readonly torso: THREE.Group;
  readonly head: THREE.Group;
  readonly leftArm: THREE.Group;
  readonly rightArm: THREE.Group;
  readonly leftLeg: THREE.Group;
  readonly rightLeg: THREE.Group;
  readonly leftFoot: THREE.Mesh;
  readonly rightFoot: THREE.Mesh;
  /** Elbow and knee joints. Optional so simpler rigs can omit them. */
  readonly leftForearm?: THREE.Group;
  readonly rightForearm?: THREE.Group;
  readonly leftShin?: THREE.Group;
  readonly rightShin?: THREE.Group;
}

export interface PlayerRig {
  readonly group: THREE.Group;
  readonly parts: PlayerRigParts;
  readonly height: number;
  dispose(): void;
}

interface Pose {
  bob: number;
  lean: number;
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
}

const TWO_PI = Math.PI * 2;
const HIPS_HEIGHT = 0.9;

function emptyPose(): Pose {
  return {
    bob: 0,
    lean: 0,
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
  };
}

function lerp(from: number, to: number, amount: number): number {
  return from + (to - from) * amount;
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
      const breath = Math.sin(phase * TWO_PI);
      pose.bob = breath * 0.008;
      pose.lean = 0.01;
      pose.armLeftZ = 0.12 + breath * 0.01;
      pose.armRightZ = -0.12 - breath * 0.01;
      break;
    }
    case "walk": {
      const amount = clamp(state.speedScale, 0.55, 1.35);
      pose.legLeftX = swing * 0.52 * amount;
      pose.legRightX = swingBack * 0.52 * amount;
      pose.armLeftX = swingBack * 0.4 * amount;
      pose.armRightX = swing * 0.4 * amount;
      pose.bob = Math.abs(Math.cos(phase)) * 0.035;
      pose.lean = 0.04 + state.lean;
      pose.torsoY = swing * 0.07;
      pose.headY = -swing * 0.035;
      break;
    }
    case "run": {
      const amount = clamp(state.speedScale, 0.7, 1.2);
      pose.legLeftX = swing * 0.98 * amount;
      pose.legRightX = swingBack * 0.98 * amount;
      pose.armLeftX = swingBack * 0.85 * amount;
      pose.armRightX = swing * 0.85 * amount;
      pose.armLeftZ = 0.18;
      pose.armRightZ = -0.18;
      pose.bob = Math.abs(Math.cos(phase)) * 0.07;
      pose.lean = 0.1 + state.lean;
      pose.torsoY = swing * 0.14;
      pose.headY = -swing * 0.06;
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
  }
  return pose;
}

function blendPose(from: Pose, to: Pose, t: number): Pose {
  const lerp = (a: number, b: number) => a + (b - a) * t;
  return {
    bob: lerp(from.bob, to.bob),
    lean: lerp(from.lean, to.lean),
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
  };
}

/**
 * Builds an original low-poly Lisbon local out of primitives: olive bomber
 * jacket over a white shirt, jeans, white trainers and a leather satchel.
 * Arms and legs have elbow and knee joints. No external assets.
 */
export function createPlayerRig(): PlayerRig {
  const group = new THREE.Group();
  group.name = "lisboa-player";

  const materials = {
    jacket: new THREE.MeshStandardMaterial({ color: "#56603f", roughness: 0.78 }),
    jacketDark: new THREE.MeshStandardMaterial({ color: "#3f4730", roughness: 0.82 }),
    shirt: new THREE.MeshStandardMaterial({ color: "#e6e1d6", roughness: 0.85 }),
    trousers: new THREE.MeshStandardMaterial({ color: "#34465f", roughness: 0.88 }),
    skin: new THREE.MeshStandardMaterial({ color: "#c88d62", roughness: 0.7 }),
    hair: new THREE.MeshStandardMaterial({ color: "#2b2019", roughness: 0.9 }),
    shoes: new THREE.MeshStandardMaterial({ color: "#ece9e2", roughness: 0.55 }),
    sole: new THREE.MeshStandardMaterial({ color: "#9f9a91", roughness: 0.8 }),
    satchel: new THREE.MeshStandardMaterial({ color: "#6e4a2c", roughness: 0.7 }),
    eye: new THREE.MeshStandardMaterial({ color: "#1c1612", roughness: 0.4 }),
  };

  const geometries: THREE.BufferGeometry[] = [];
  function geometry<T extends THREE.BufferGeometry>(value: T): T {
    geometries.push(value);
    return value;
  }

  function mesh(
    geo: THREE.BufferGeometry,
    material: THREE.Material,
    x: number,
    y: number,
    z: number,
  ): THREE.Mesh {
    const value = new THREE.Mesh(geo, material);
    value.position.set(x, y, z);
    value.castShadow = true;
    value.receiveShadow = false;
    return value;
  }

  const hips = new THREE.Group();
  hips.position.y = HIPS_HEIGHT;
  group.add(hips);
  const pelvis = mesh(
    geometry(new THREE.CapsuleGeometry(0.15, 0.12, 4, 10)),
    materials.trousers,
    0,
    0.02,
    0,
  );
  pelvis.rotation.z = Math.PI / 2;
  pelvis.scale.set(1, 1, 0.75);
  hips.add(pelvis);

  const torso = new THREE.Group();
  torso.position.y = 0.08;
  hips.add(torso);

  // Tapered jacket over the chest, open at the front over the shirt.
  const chest = mesh(
    geometry(new THREE.CylinderGeometry(0.205, 0.175, 0.5, 12)),
    materials.jacket,
    0,
    0.27,
    0,
  );
  chest.scale.z = 0.66;
  torso.add(chest);
  const shoulders = mesh(
    geometry(new THREE.CapsuleGeometry(0.09, 0.3, 4, 10)),
    materials.jacket,
    0,
    0.5,
    0,
  );
  shoulders.rotation.z = Math.PI / 2;
  shoulders.scale.z = 0.95;
  torso.add(shoulders);
  torso.add(
    mesh(geometry(new THREE.BoxGeometry(0.1, 0.44, 0.02)), materials.shirt, 0, 0.3, -0.132),
  );
  const hem = mesh(
    geometry(new THREE.CylinderGeometry(0.18, 0.18, 0.06, 12)),
    materials.jacketDark,
    0,
    0.03,
    0,
  );
  hem.scale.z = 0.68;
  torso.add(hem);
  const collar = mesh(
    geometry(new THREE.TorusGeometry(0.085, 0.025, 6, 14)),
    materials.jacketDark,
    0,
    0.585,
    0.005,
  );
  collar.rotation.x = Math.PI / 2;
  torso.add(collar);
  torso.add(
    mesh(geometry(new THREE.CylinderGeometry(0.05, 0.055, 0.1, 10)), materials.skin, 0, 0.61, 0),
  );

  const head = new THREE.Group();
  head.position.y = 0.7;
  torso.add(head);
  const skull = mesh(geometry(new THREE.SphereGeometry(0.105, 16, 12)), materials.skin, 0, 0.04, 0);
  skull.scale.set(0.95, 1.15, 1.02);
  head.add(skull);
  head.add(
    mesh(geometry(new THREE.BoxGeometry(0.11, 0.06, 0.08)), materials.skin, 0, -0.04, -0.035),
  );
  const hair = mesh(
    geometry(new THREE.SphereGeometry(0.113, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55)),
    materials.hair,
    0,
    0.06,
    0.012,
  );
  hair.scale.set(0.98, 1.08, 1.06);
  head.add(hair);
  head.add(
    mesh(geometry(new THREE.BoxGeometry(0.02, 0.035, 0.03)), materials.skin, 0, 0.025, -0.108),
  );
  for (const side of [-1, 1]) {
    head.add(
      mesh(
        geometry(new THREE.SphereGeometry(0.012, 6, 5)),
        materials.eye,
        side * 0.037,
        0.055,
        -0.093,
      ),
    );
    head.add(
      mesh(
        geometry(new THREE.SphereGeometry(0.022, 6, 5)),
        materials.skin,
        side * 0.1,
        0.04,
        0.005,
      ),
    );
  }

  function arm(side: number) {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.235, 0.5, 0);
    torso.add(shoulder);
    shoulder.add(
      mesh(geometry(new THREE.CapsuleGeometry(0.058, 0.2, 4, 8)), materials.jacket, 0, -0.14, 0),
    );
    const forearm = new THREE.Group();
    forearm.position.y = -0.29;
    shoulder.add(forearm);
    forearm.add(
      mesh(geometry(new THREE.CapsuleGeometry(0.05, 0.18, 4, 8)), materials.jacket, 0, -0.12, 0),
    );
    forearm.add(
      mesh(
        geometry(new THREE.CylinderGeometry(0.052, 0.052, 0.04, 8)),
        materials.jacketDark,
        0,
        -0.235,
        0,
      ),
    );
    const hand = mesh(
      geometry(new THREE.BoxGeometry(0.06, 0.1, 0.035)),
      materials.skin,
      0,
      -0.3,
      0,
    );
    forearm.add(hand);
    return { shoulder, forearm };
  }
  const left = arm(1);
  const right = arm(-1);

  const satchel = mesh(
    geometry(new THREE.BoxGeometry(0.24, 0.2, 0.08)),
    materials.satchel,
    -0.22,
    0.0,
    0.06,
  );
  satchel.rotation.z = 0.08;
  torso.add(satchel);
  const strap = mesh(
    geometry(new THREE.BoxGeometry(0.04, 0.62, 0.02)),
    materials.satchel,
    0.0,
    0.27,
    -0.005,
  );
  strap.rotation.z = -0.62;
  strap.scale.z = 1;
  torso.add(strap);
  const strapBack = strap.clone();
  strapBack.position.z = 0.135;
  torso.add(strapBack);

  function leg(side: number) {
    const thigh = new THREE.Group();
    thigh.position.set(side * 0.1, 0, 0);
    hips.add(thigh);
    thigh.add(
      mesh(geometry(new THREE.CapsuleGeometry(0.082, 0.28, 4, 8)), materials.trousers, 0, -0.21, 0),
    );
    const shin = new THREE.Group();
    shin.position.y = -0.42;
    thigh.add(shin);
    shin.add(
      mesh(geometry(new THREE.CapsuleGeometry(0.066, 0.3, 4, 8)), materials.trousers, 0, -0.2, 0),
    );
    const foot = mesh(
      geometry(new THREE.BoxGeometry(0.105, 0.08, 0.26)),
      materials.shoes,
      0,
      -0.41,
      -0.045,
    );
    foot.add(
      mesh(geometry(new THREE.BoxGeometry(0.11, 0.025, 0.27)), materials.sole, 0, -0.045, 0),
    );
    shin.add(foot);
    return { thigh, shin, foot };
  }
  const leftLegParts = leg(1);
  const rightLegParts = leg(-1);

  // The model faces -Z so it can use the contract heading directly.
  group.rotation.y = 0;

  const parts: PlayerRigParts = {
    hips,
    torso,
    head,
    leftArm: left.shoulder,
    rightArm: right.shoulder,
    leftForearm: left.forearm,
    rightForearm: right.forearm,
    leftLeg: leftLegParts.thigh,
    rightLeg: rightLegParts.thigh,
    leftShin: leftLegParts.shin,
    rightShin: rightLegParts.shin,
    leftFoot: leftLegParts.foot,
    rightFoot: rightLegParts.foot,
  };

  return {
    group,
    parts,
    height: 1.8,
    dispose() {
      for (const geo of geometries) geo.dispose();
      for (const material of Object.values(materials)) material.dispose();
    },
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
  parts.hips.position.y = HIPS_HEIGHT - pose.crouch + pose.bob;
  parts.hips.rotation.x = pose.lean * 0.35;
  parts.torso.rotation.x = pose.lean * 0.65;
  parts.torso.rotation.y = pose.torsoY;
  parts.head.rotation.x = pose.headX - pose.lean * 0.45;
  parts.head.rotation.y = pose.headY;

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
  if (parts.rightForearm) parts.rightForearm.rotation.x = 0.22 + Math.max(0, pose.armRightX) * 0.7;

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
}

/**
 * Layers an on-foot action (punch, guard, cover crouch, knock-down) over the
 * locomotion pose. Call after `applyPlayerPose` each frame.
 */
export function applyActionPose(rig: PlayerRig, action: ActionPose): void {
  const { parts } = rig;
  if (action.guard > 0 || action.punch > 0) {
    const strikeLeft = action.punchHand < 0 ? action.punch : 0;
    const strikeRight = action.punchHand > 0 ? action.punch : 0;
    const guard = clamp(action.guard, 0, 1);
    parts.leftArm.rotation.x = lerp(parts.leftArm.rotation.x, 0.95 + strikeLeft * 0.6, guard);
    parts.rightArm.rotation.x = lerp(parts.rightArm.rotation.x, 0.95 + strikeRight * 0.6, guard);
    parts.leftArm.rotation.z = lerp(parts.leftArm.rotation.z, -0.12, guard);
    parts.rightArm.rotation.z = lerp(parts.rightArm.rotation.z, 0.12, guard);
    if (parts.leftForearm) parts.leftForearm.rotation.x = 1.9 * (1 - strikeLeft) + 0.05;
    if (parts.rightForearm) parts.rightForearm.rotation.x = 1.9 * (1 - strikeRight) + 0.05;
    parts.torso.rotation.y += (strikeRight - strikeLeft) * 0.35;
  }
  if (action.crouch > 0) {
    parts.hips.position.y -= action.crouch;
    parts.leftLeg.rotation.x += action.crouch * 1.4;
    parts.rightLeg.rotation.x += action.crouch * 1.4;
    if (parts.leftShin) parts.leftShin.rotation.x -= action.crouch * 2.8;
    if (parts.rightShin) parts.rightShin.rotation.x -= action.crouch * 2.8;
    parts.torso.rotation.x -= action.crouch * 0.5;
  }
  const fall = action.fallAngle;
  if (fall !== 0) {
    // Pivot the whole body about the feet: the hips swing down and out.
    const amount = Math.abs(fall);
    const sign = Math.sign(fall);
    parts.hips.rotation.x = fall;
    parts.hips.position.y = 0.16 + (HIPS_HEIGHT - 0.16) * Math.cos(amount);
    parts.hips.position.z = sign * HIPS_HEIGHT * Math.sin(amount);
    // Limbs go loose as the body lands.
    const slack = Math.min(1, amount / (Math.PI / 2));
    parts.leftArm.rotation.z = -0.4 - slack * 0.9;
    parts.rightArm.rotation.z = 0.4 + slack * 0.9;
    parts.leftArm.rotation.x = slack * 0.6 * sign;
    parts.rightArm.rotation.x = slack * 0.3 * sign;
    parts.leftLeg.rotation.z = -slack * 0.18;
    parts.rightLeg.rotation.z = slack * 0.22;
  } else {
    parts.hips.position.z = 0;
  }
}
