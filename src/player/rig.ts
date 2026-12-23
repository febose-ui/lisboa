import * as THREE from "three";
import { HIP_HEIGHT, createGaitPose, gaitPose } from "../animation/gait";
import type { AnimationState, PlayerAnimationClip } from "./animation";
import { createSculptedRig } from "./model";
import { DEFAULT_CHARACTER, type CharacterDefinition } from "./roster";

export interface PlayerRigParts {
  readonly hips: THREE.Object3D;
  readonly torso: THREE.Object3D;
  readonly head: THREE.Object3D;
  readonly leftArm: THREE.Object3D;
  readonly rightArm: THREE.Object3D;
  readonly leftLeg: THREE.Object3D;
  readonly rightLeg: THREE.Object3D;
  readonly leftFoot: THREE.Object3D;
  readonly rightFoot: THREE.Object3D;
  /** Elbow and knee joints. Optional so simpler rigs can omit them. */
  readonly leftForearm?: THREE.Object3D;
  readonly rightForearm?: THREE.Object3D;
  readonly leftShin?: THREE.Object3D;
  readonly rightShin?: THREE.Object3D;
}

export interface PlayerRig {
  readonly group: THREE.Group;
  readonly parts: PlayerRigParts;
  readonly height: number;
  dispose(): void;
}

interface Pose {
  hips: number;
  sway: number;
  lean: number;
  armLeftX: number;
  armRightX: number;
  armLeftZ: number;
  armRightZ: number;
  elbowLeft: number;
  elbowRight: number;
  legLeftX: number;
  legRightX: number;
  legLeftZ: number;
  legRightZ: number;
  kneeLeft: number;
  kneeRight: number;
  footLeft: number;
  footRight: number;
  headX: number;
  headY: number;
  torsoY: number;
}

/** The hand-posed part of a clip; knees, ankles and elbows follow from it. */
interface Stance {
  crouch: number;
  bob: number;
  lean: number;
  armLeftX: number;
  armRightX: number;
  armLeftZ: number;
  armRightZ: number;
  legLeftX: number;
  legRightX: number;
  legLeftZ: number;
  legRightZ: number;
  headX: number;
}

const TWO_PI = Math.PI * 2;

function emptyStance(): Stance {
  return {
    crouch: 0,
    bob: 0,
    lean: 0,
    armLeftX: 0,
    armRightX: 0,
    armLeftZ: 0.1,
    armRightZ: -0.1,
    legLeftX: 0,
    legRightX: 0,
    legLeftZ: 0.03,
    legRightZ: -0.03,
    headX: 0,
  };
}

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

const gait = createGaitPose();

/** Standing, walking and running all come from where the feet are planted. */
function stridePose(state: AnimationState): Pose {
  const moving = state.clip !== "idle";
  const { left, right, ...body } = gaitPose(
    moving ? state.phase : 0.25,
    moving ? state.speed : 0,
    gait,
    state.slope,
  );
  const breath = moving ? 0 : Math.sin(state.elapsed * 1.7);
  const lean = body.lean + (moving ? 0 : 0.008 * breath);
  return {
    hips: body.hips,
    sway: body.sway,
    lean,
    armLeftX: body.armLeft,
    armRightX: body.armRight,
    armLeftZ: 0.11 + 0.008 * breath,
    armRightZ: -0.13 - 0.008 * breath,
    elbowLeft: body.elbowLeft,
    elbowRight: body.elbowRight,
    legLeftX: left.thigh,
    legRightX: right.thigh,
    legLeftZ: moving ? 0 : 0.03,
    legRightZ: moving ? 0 : -0.03,
    kneeLeft: left.knee,
    kneeRight: right.knee,
    footLeft: left.foot,
    footRight: right.foot,
    headX: -0.6 * lean,
    headY: moving ? -0.7 * body.twist : 0.05 * Math.sin(state.elapsed * 0.43),
    torsoY: body.twist,
  };
}

function poseForClip(state: AnimationState): Pose {
  if (state.clip === "idle" || state.clip === "walk" || state.clip === "run")
    return stridePose(state);
  const pose = stanceForClip(state);
  // Knees fold as a leg trails behind the body; elbows stay softly bent and
  // close further on the forward swing.
  const kneeLeft = 0.12 + Math.max(0, -pose.legLeftX) * 1.25 + pose.crouch * 2.2;
  const kneeRight = 0.12 + Math.max(0, -pose.legRightX) * 1.25 + pose.crouch * 2.2;
  const foot = (thigh: number, knee: number) =>
    Math.min(1.2, -thigh * 0.55 + pose.crouch * 1.4 + (knee - thigh) * 0.6);
  return {
    hips: HIP_HEIGHT - pose.crouch + pose.bob,
    sway: 0,
    lean: pose.lean,
    armLeftX: pose.armLeftX,
    armRightX: pose.armRightX,
    armLeftZ: pose.armLeftZ,
    armRightZ: pose.armRightZ,
    elbowLeft: Math.min(0.9, 0.22 + Math.max(0, pose.armLeftX) * 0.7),
    elbowRight: Math.min(0.9, 0.22 + Math.max(0, pose.armRightX) * 0.7),
    legLeftX: pose.legLeftX,
    legRightX: pose.legRightX,
    legLeftZ: pose.legLeftZ,
    legRightZ: pose.legRightZ,
    kneeLeft,
    kneeRight,
    footLeft: foot(pose.legLeftX, kneeLeft),
    footRight: foot(pose.legRightX, kneeRight),
    headX: pose.headX - pose.lean * 0.45,
    headY: 0,
    torsoY: 0,
  };
}

function stanceForClip(state: AnimationState): Stance {
  const pose = emptyStance();
  const phase = state.phase * TWO_PI;

  switch (state.clip) {
    case "jump": {
      pose.legLeftX = -0.55;
      pose.legRightX = 0.32;
      pose.legLeftZ = 0.12;
      pose.armLeftX = 1.05;
      pose.armRightX = -0.55;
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
      pose.armLeftX = 1.35;
      pose.armRightX = 1.2;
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
      pose.armLeftX = 2.3 + reach * 0.35;
      pose.armRightX = 2.3 - reach * 0.35;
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
  const blended = { ...to };
  for (const key of Object.keys(to) as (keyof Pose)[])
    blended[key] = from[key] + (to[key] - from[key]) * t;
  return blended;
}

/**
 * Builds an original low-poly Lisbon local out of primitives: olive bomber
 * jacket over a white shirt, jeans, white trainers and a leather satchel.
 * Arms and legs have elbow and knee joints. No external assets. When a
 * sculpted model has been registered, that is returned on the same joints.
 */
export function createPlayerRig(character: CharacterDefinition = DEFAULT_CHARACTER): PlayerRig {
  const sculpted = createSculptedRig(character);
  if (sculpted) return sculpted;
  const group = new THREE.Group();
  group.name = "lisboa-player";
  group.userData.characterId = character.id;
  const palette = character.palette;

  const materials = {
    jacket: new THREE.MeshStandardMaterial({ color: palette.jacket, roughness: 0.78 }),
    jacketDark: new THREE.MeshStandardMaterial({ color: palette.jacketDark, roughness: 0.82 }),
    shirt: new THREE.MeshStandardMaterial({ color: palette.shirt, roughness: 0.85 }),
    trousers: new THREE.MeshStandardMaterial({ color: palette.trousers, roughness: 0.88 }),
    skin: new THREE.MeshStandardMaterial({ color: palette.skin, roughness: 0.7 }),
    hair: new THREE.MeshStandardMaterial({ color: palette.hair, roughness: 0.9 }),
    shoes: new THREE.MeshStandardMaterial({ color: palette.shoes, roughness: 0.55 }),
    sole: new THREE.MeshStandardMaterial({ color: palette.sole, roughness: 0.8 }),
    satchel: new THREE.MeshStandardMaterial({ color: palette.satchel, roughness: 0.7 }),
    buckle: new THREE.MeshStandardMaterial({
      color: palette.buckle,
      roughness: 0.36,
      metalness: 0.3,
    }),
    eye: new THREE.MeshStandardMaterial({ color: palette.eye, roughness: 0.4 }),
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
    value.castShadow = false;
    value.receiveShadow = true;
    return value;
  }

  const hips = new THREE.Group();
  hips.position.y = HIP_HEIGHT;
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
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const curl = mesh(
      geometry(new THREE.SphereGeometry(0.052, 8, 6)),
      materials.hair,
      0.074 * Math.sin(a),
      0.101 + 0.018 * Math.sin(3 * a),
      0.074 * Math.cos(a),
    );
    curl.scale.set(1, 0.96, 1.15);
    head.add(curl);
  }
  const hood = mesh(
    geometry(new THREE.TorusGeometry(0.117, 0.047, 7, 16)),
    materials.jacketDark,
    0,
    0.532,
    0.084,
  );
  hood.rotation.x = 1.04;
  hood.scale.x = 1.26;
  torso.add(hood);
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
    hand.scale.set(1.22, 1, 1.95);
    forearm.add(hand);
    shoulder.add(
      mesh(
        geometry(new THREE.CylinderGeometry(0.059, 0.061, 0.035, 10)),
        materials.shirt,
        0,
        -0.17,
        0,
      ),
    );
    return { shoulder, forearm };
  }
  const left = arm(1);
  const right = arm(-1);

  if (character.accessory === "satchel") {
    const satchel = mesh(
      geometry(new THREE.BoxGeometry(0.24, 0.2, 0.08)),
      materials.satchel,
      -0.22,
      0.0,
      0.06,
    );
    satchel.rotation.z = 0.08;
    torso.add(satchel);
    satchel.add(
      mesh(
        geometry(new THREE.BoxGeometry(0.245, 0.085, 0.025)),
        materials.satchel,
        0,
        0.047,
        0.048,
      ),
    );
    satchel.add(
      mesh(geometry(new THREE.BoxGeometry(0.039, 0.042, 0.016)), materials.buckle, 0, 0.006, 0.066),
    );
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
  }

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
    shin.add(
      mesh(
        geometry(new THREE.CylinderGeometry(0.065, 0.067, 0.056, 10)),
        materials.shirt,
        0,
        -0.359,
        0,
      ),
    );
    foot.add(
      mesh(geometry(new THREE.BoxGeometry(0.108, 0.029, 0.06)), materials.jacket, 0, 0.009, 0.103),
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
  const tilt = pose.lean * 0.3;
  parts.hips.position.y = pose.hips;
  parts.hips.position.x = pose.sway;
  // The body leans forwards, towards -Z.
  parts.hips.rotation.x = -tilt;
  parts.torso.rotation.x = -(pose.lean - tilt);
  parts.torso.rotation.y = pose.torsoY;
  parts.head.rotation.x = -pose.headX;
  parts.head.rotation.y = pose.headY;

  parts.leftArm.rotation.x = pose.armLeftX;
  parts.rightArm.rotation.x = pose.armRightX;
  parts.leftArm.rotation.z = pose.armLeftZ;
  parts.rightArm.rotation.z = pose.armRightZ;

  // Legs hang from the tilted hips but are aimed at the ground.
  parts.leftLeg.rotation.x = pose.legLeftX + tilt;
  parts.rightLeg.rotation.x = pose.legRightX + tilt;
  parts.leftLeg.rotation.z = pose.legLeftZ;
  parts.rightLeg.rotation.z = pose.legRightZ;
  if (parts.leftShin) parts.leftShin.rotation.x = -pose.kneeLeft;
  if (parts.rightShin) parts.rightShin.rotation.x = -pose.kneeRight;
  if (parts.leftForearm) parts.leftForearm.rotation.x = pose.elbowLeft;
  if (parts.rightForearm) parts.rightForearm.rotation.x = pose.elbowRight;
  parts.leftFoot.rotation.x = pose.footLeft;
  parts.rightFoot.rotation.x = pose.footRight;
}
