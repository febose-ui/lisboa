import {
  Bone,
  Float32BufferAttribute,
  Group,
  MeshStandardMaterial,
  Skeleton,
  SkinnedMesh,
  Uint16BufferAttribute,
  type Object3D,
} from "three";
import { bakeSurfaces, type Surface } from "../assets/surfaces";
import type { PlayerRig } from "./rig";
import { DEFAULT_CHARACTER, type CharacterDefinition } from "./roster";

type PlayerSurface = "cloth" | "gloss";

const GLOSS = new Set(["eye", "eyeWhite", "lip", "buckle", "satchel"]);
/** The sculpt's arms hang 0.34 rad from the body (tools/blender/people.py). */
const BIND_ANGLE = 0.34;

let model: ReadonlyMap<PlayerSurface, Surface> | undefined;

/** Installs the sculpted player; without one the rig is built from primitives. */
export function registerPlayerModel(root: Object3D | undefined): void {
  for (const { geometry } of model?.values() ?? []) geometry.dispose();
  model = undefined;
  if (!root) return;
  const surfaces = bakeSurfaces(
    root,
    (name) => ({ slot: GLOSS.has(name) ? ("gloss" as const) : ("cloth" as const) }),
    ["_b0", "_b1", "_w"],
  );
  for (const { geometry } of surfaces.values()) {
    const first = geometry.getAttribute("_b0");
    const second = geometry.getAttribute("_b1");
    const share = geometry.getAttribute("_w");
    if (!first || !second || !share) throw new Error("The player model has no joint weights");
    const joints = new Uint16Array(first.count * 4);
    const weights = new Float32Array(first.count * 4);
    for (let index = 0; index < first.count; index++) {
      joints[index * 4] = Math.round(first.getX(index));
      joints[index * 4 + 1] = Math.round(second.getX(index));
      weights[index * 4] = share.getX(index);
      weights[index * 4 + 1] = 1 - share.getX(index);
    }
    geometry.setAttribute("skinIndex", new Uint16BufferAttribute(joints, 4));
    geometry.setAttribute("skinWeight", new Float32BufferAttribute(weights, 4));
    for (const name of ["_b0", "_b1", "_w"]) geometry.deleteAttribute(name);
  }
  model = surfaces;
}

/** One smooth skinned body on the same joints as the primitive rig. */
export function createSculptedRig(
  character: CharacterDefinition = DEFAULT_CHARACTER,
): PlayerRig | undefined {
  if (!model) return undefined;
  const group = new Group();
  group.name = "lisboa-player";
  const joint = (parent: Object3D, x: number, y: number, z = 0) => {
    const bone = new Bone();
    bone.position.set(x, y, z);
    parent.add(bone);
    return bone;
  };
  const hips = joint(group, 0, 0.9);
  const torso = joint(hips, 0, 0.08);
  const head = joint(torso, 0, 0.7);
  const leftArm = joint(torso, 0.2, 0.5);
  const rightArm = joint(torso, -0.2, 0.5);
  const leftForearm = joint(leftArm, 0, -0.29);
  const rightForearm = joint(rightArm, 0, -0.29);
  const leftLeg = joint(hips, 0.1, 0);
  const rightLeg = joint(hips, -0.1, 0);
  const leftShin = joint(leftLeg, 0, -0.42);
  const rightShin = joint(rightLeg, 0, -0.42);
  const leftFoot = joint(leftShin, 0, -0.41);
  const rightFoot = joint(rightShin, 0, -0.41);

  // Joint order shared with tools/blender/people.py.
  const bones = [
    hips,
    torso,
    head,
    leftArm,
    rightArm,
    leftForearm,
    rightForearm,
    leftLeg,
    rightLeg,
    leftShin,
    rightShin,
    leftFoot,
    rightFoot,
  ];
  leftArm.rotation.z = BIND_ANGLE;
  rightArm.rotation.z = -BIND_ANGLE;
  group.updateMatrixWorld(true);
  const skeleton = new Skeleton(bones);
  const materials: MeshStandardMaterial[] = [];
  for (const [slot, { geometry }] of model) {
    const material = new MeshStandardMaterial({
      vertexColors: true,
      color: slot === "cloth" ? character.sculptTint : "#ffffff",
      roughness: slot === "gloss" ? 0.38 : 0.84,
    });
    materials.push(material);
    const mesh = new SkinnedMesh(geometry, material);
    mesh.name = `player:${slot}`;
    // Bounds follow the bind pose, so a crouch or jump could be culled early.
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    group.add(mesh);
    mesh.bind(skeleton, group.matrixWorld);
  }
  leftArm.rotation.z = rightArm.rotation.z = 0;
  return {
    group,
    height: 1.8,
    parts: {
      hips,
      torso,
      head,
      leftArm,
      rightArm,
      leftForearm,
      rightForearm,
      leftLeg,
      rightLeg,
      leftShin,
      rightShin,
      leftFoot,
      rightFoot,
    },
    dispose() {
      skeleton.dispose();
      for (const material of materials) material.dispose();
    },
  };
}
