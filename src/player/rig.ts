import * as THREE from "three";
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
 * Builds a small original low-poly Lisbon walker out of primitives. No external
 * assets, no third-party rig: a jacket, dark trousers, flat cap and satchel.
 */
export function createPlayerRig(): PlayerRig {
  const group = new THREE.Group();
  group.name = "lisboa-player";

  const materials = {
    jacket: new THREE.MeshStandardMaterial({ color: "#b9683d", roughness: 0.82 }),
    jacketDark: new THREE.MeshStandardMaterial({ color: "#954f2d", roughness: 0.85 }),
    trousers: new THREE.MeshStandardMaterial({ color: "#2b3844", roughness: 0.9 }),
    skin: new THREE.MeshStandardMaterial({ color: "#cc9264", roughness: 0.75 }),
    shoes: new THREE.MeshStandardMaterial({ color: "#20262a", roughness: 0.6 }),
    cap: new THREE.MeshStandardMaterial({ color: "#3c4b3f", roughness: 0.9 }),
    scarf: new THREE.MeshStandardMaterial({ color: "#dcc07c", roughness: 0.8 }),
    satchel: new THREE.MeshStandardMaterial({ color: "#6b4a2f", roughness: 0.95 }),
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

  const torso = new THREE.Group();
  torso.position.y = 0.08;
  hips.add(torso);

  const chest = mesh(
    geometry(new THREE.CapsuleGeometry(0.245, 0.34, 4, 10)),
    materials.jacket,
    0,
    0.3,
    0,
  );
  chest.scale.z = 0.72;
  torso.add(chest);

  const jacketHem = mesh(
    geometry(new THREE.CylinderGeometry(0.245, 0.27, 0.2, 10)),
    materials.jacketDark,
    0,
    0.06,
    0,
  );
  jacketHem.scale.z = 0.72;
  torso.add(jacketHem);

  const scarf = mesh(
    geometry(new THREE.TorusGeometry(0.17, 0.045, 6, 12)),
    materials.scarf,
    0,
    0.54,
    0,
  );
  scarf.rotation.x = Math.PI / 2;
  torso.add(scarf);

  const head = new THREE.Group();
  head.position.y = 0.62;
  torso.add(head);
  head.add(mesh(geometry(new THREE.SphereGeometry(0.155, 12, 10)), materials.skin, 0, 0.03, 0));

  const nose = mesh(
    geometry(new THREE.ConeGeometry(0.035, 0.09, 6)),
    materials.skin,
    0,
    0.01,
    -0.15,
  );
  nose.rotation.x = -Math.PI / 2;
  head.add(nose);

  const cap = mesh(
    geometry(new THREE.SphereGeometry(0.17, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2)),
    materials.cap,
    0,
    0.09,
    0,
  );
  head.add(cap);
  const brim = mesh(
    geometry(new THREE.BoxGeometry(0.26, 0.025, 0.16)),
    materials.cap,
    0,
    0.08,
    -0.14,
  );
  brim.rotation.x = -0.12;
  head.add(brim);

  const leftArm = new THREE.Group();
  leftArm.position.set(0.3, 0.46, 0);
  torso.add(leftArm);
  leftArm.add(
    mesh(geometry(new THREE.CapsuleGeometry(0.075, 0.32, 4, 8)), materials.jacket, 0, -0.22, 0),
  );
  leftArm.add(mesh(geometry(new THREE.SphereGeometry(0.07, 8, 6)), materials.skin, 0, -0.44, 0));

  const rightArm = new THREE.Group();
  rightArm.position.set(-0.3, 0.46, 0);
  torso.add(rightArm);
  rightArm.add(
    mesh(geometry(new THREE.CapsuleGeometry(0.075, 0.32, 4, 8)), materials.jacket, 0, -0.22, 0),
  );
  rightArm.add(mesh(geometry(new THREE.SphereGeometry(0.07, 8, 6)), materials.skin, 0, -0.44, 0));

  const satchel = mesh(
    geometry(new THREE.BoxGeometry(0.22, 0.26, 0.12)),
    materials.satchel,
    -0.27,
    0.02,
    0.08,
  );
  satchel.rotation.z = 0.1;
  torso.add(satchel);
  const strap = mesh(
    geometry(new THREE.BoxGeometry(0.045, 0.5, 0.03)),
    materials.satchel,
    0,
    0.32,
    0.14,
  );
  strap.rotation.z = -0.55;
  torso.add(strap);

  const leftLeg = new THREE.Group();
  leftLeg.position.set(0.125, 0, 0);
  hips.add(leftLeg);
  leftLeg.add(
    mesh(geometry(new THREE.CapsuleGeometry(0.095, 0.42, 4, 8)), materials.trousers, 0, -0.36, 0),
  );
  const leftFoot = mesh(
    geometry(new THREE.BoxGeometry(0.15, 0.1, 0.28)),
    materials.shoes,
    0,
    -0.78,
    -0.05,
  );
  leftLeg.add(leftFoot);

  const rightLeg = new THREE.Group();
  rightLeg.position.set(-0.125, 0, 0);
  hips.add(rightLeg);
  rightLeg.add(
    mesh(geometry(new THREE.CapsuleGeometry(0.095, 0.42, 4, 8)), materials.trousers, 0, -0.36, 0),
  );
  const rightFoot = mesh(
    geometry(new THREE.BoxGeometry(0.15, 0.1, 0.28)),
    materials.shoes,
    0,
    -0.78,
    -0.05,
  );
  rightLeg.add(rightFoot);

  // The model faces -Z so it can use the contract heading directly.
  group.rotation.y = 0;

  const parts: PlayerRigParts = {
    hips,
    torso,
    head,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    leftFoot,
    rightFoot,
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

  parts.leftFoot.rotation.x = -pose.legLeftX * 0.55 + pose.crouch * 1.4;
  parts.rightFoot.rotation.x = -pose.legRightX * 0.55 + pose.crouch * 1.4;
}
