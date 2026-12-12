import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { createContouredGeometry as contour } from "../game/contoured-geometry";

interface PlayerBones {
  hips: THREE.Bone;
  torso: THREE.Bone;
  head: THREE.Bone;
  arms: readonly { shoulder: THREE.Bone; forearm: THREE.Bone }[];
  legs: readonly { thigh: THREE.Bone; shin: THREE.Bone; foot: THREE.Bone }[];
}

const JACKET = "#64705c";
const RIBBING = "#495347";
const DENIM = "#3e4d60";
const SKIN = "#bd896c";
const HAIR = "#312922";

export function createPlayerAppearance(group: THREE.Group, parts: PlayerBones) {
  group.updateMatrixWorld(true);
  const bones = [parts.hips, parts.torso, parts.head];
  for (const { shoulder, forearm } of parts.arms) bones.push(shoulder, forearm);
  for (const { thigh, shin, foot } of parts.legs) bones.push(thigh, shin, foot);
  const pieces: THREE.BufferGeometry[] = [];
  let vertices = 0;
  const cloth: { index: number; shade: number }[] = [];
  const tint = new THREE.Color();
  function add(
    shape: THREE.BufferGeometry,
    bone: THREE.Bone,
    color: string,
    bend?: { bone: THREE.Bone; jointY: number; blend: number },
  ) {
    shape.deleteAttribute("uv");
    const position = shape.getAttribute("position");
    const normals = shape.getAttribute("normal");
    const colors = new Float32Array(position.count * 3);
    const joints = new Uint16Array(position.count * 4);
    const weights = new Float32Array(position.count * 4);
    const primary = bones.indexOf(bone);
    const secondary = bend ? bones.indexOf(bend.bone) : primary;
    tint.set(color);
    for (let i = 0; i < position.count; i++) {
      const shade = 0.94 + Math.max(-1, Math.min(1, normals.getY(i))) * 0.06;
      if (color === JACKET) cloth.push({ index: vertices + i, shade });
      colors.set([tint.r * shade, tint.g * shade, tint.b * shade], i * 3);
      const weight = bend
        ? 1 -
          THREE.MathUtils.smoothstep(
            position.getY(i),
            bend.jointY - bend.blend,
            bend.jointY + bend.blend,
          )
        : 0;
      joints.set([primary, secondary, 0, 0], i * 4);
      weights.set([1 - weight, weight, 0, 0], i * 4);
    }
    shape.applyMatrix4(bone.matrixWorld);
    shape.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    shape.setAttribute("skinIndex", new THREE.BufferAttribute(joints, 4));
    shape.setAttribute("skinWeight", new THREE.BufferAttribute(weights, 4));
    vertices += position.count;
    pieces.push(shape);
  }
  function oval(
    bone: THREE.Bone,
    color: string,
    radii: [number, number, number],
    at: [number, number, number],
  ) {
    add(new THREE.SphereGeometry(1, 12, 8).scale(...radii).translate(...at), bone, color);
  }
  function box(
    bone: THREE.Bone,
    color: string,
    size: [number, number, number],
    at: [number, number, number],
  ) {
    add(new THREE.BoxGeometry(...size).translate(...at), bone, color);
  }

  const { hips, torso, head } = parts;
  add(
    contour([
      [-0.09, 0.155, 0.087],
      [-0.034, 0.178, 0.106],
      [0.09, 0.167, 0.104],
    ]),
    hips,
    DENIM,
  );
  add(
    contour([
      [0.01, 0.168, 0.104],
      [0.065, 0.181, 0.115],
      [0.13, 0.177, 0.114],
      [0.29, 0.185, 0.119],
      [0.43, 0.217, 0.122, -0.003],
      [0.5, 0.202, 0.106],
      [0.55, 0.08, 0.08],
    ]),
    torso,
    JACKET,
  );
  add(
    contour([
      [0.01, 0.167, 0.105],
      [0.027, 0.173, 0.109],
      [0.072, 0.181, 0.116],
    ]),
    torso,
    RIBBING,
  );
  add(
    contour([
      [0.49, 0.069, 0.061],
      [0.64, 0.054, 0.055, -0.012],
    ]),
    torso,
    SKIN,
  );
  add(
    contour([
      [0.527, 0.089, 0.08],
      [0.566, 0.084, 0.077],
      [0.577, 0.072, 0.068],
    ]),
    torso,
    RIBBING,
  );
  box(torso, "#c7c0af", [0.012, 0.43, 0.007], [0, 0.287, -0.122]);
  for (const side of [-1, 1]) {
    add(
      new THREE.BoxGeometry(0.078, 0.007, 0.012)
        .rotateZ(side * 0.68)
        .translate(side * 0.103, 0.188, -0.101),
      torso,
      RIBBING,
    );
  }
  for (const side of [-1, 1]) {
    add(
      new THREE.BoxGeometry(0.033, 0.55, 0.014)
        .rotateZ(-0.62)
        .rotateX(-side * 0.1)
        .translate(0.018, 0.29, side * 0.119),
      torso,
      "#5c4535",
    );
  }
  add(
    contour([
      [-0.052, 0.088, 0.041],
      [-0.033, 0.106, 0.057],
      [0.125, 0.112, 0.059],
      [0.152, 0.098, 0.047],
    ])
      .rotateZ(-0.12)
      .translate(-0.2, 0, 0.106),
    torso,
    "#775944",
  );
  box(torso, "#a48960", [0.025, 0.023, 0.009], [-0.196, 0.074, 0.166]);

  add(
    contour(
      [
        [-0.057, 0.039, 0.052, -0.029],
        [-0.035, 0.07, 0.075, -0.024],
        [0.008, 0.091, 0.087, -0.012],
        [0.056, 0.093, 0.096],
        [0.1, 0.085, 0.087, 0.005],
        [0.137, 0.06, 0.065, 0.006],
        [0.148, 0.022, 0.027, 0.006],
      ],
      20,
    ),
    head,
    SKIN,
  );
  // The hair is a single scalp shell that dips at the nape and above the ears.
  const hair = new THREE.SphereGeometry(1, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2);
  const hairPositions = hair.getAttribute("position");
  for (let i = 0; i < hairPositions.count; i++) {
    const azimuth = Math.atan2(hairPositions.getZ(i), hairPositions.getX(i));
    const front = (1 - Math.sin(azimuth)) * 0.5;
    const edge = THREE.MathUtils.lerp(2.04, 1.31, front);
    const fraction = Math.acos(THREE.MathUtils.clamp(hairPositions.getY(i), 0, 1)) / (Math.PI / 2);
    const angle = fraction * edge;
    const radius = Math.sin(angle);
    hairPositions.setXYZ(
      i,
      radius * Math.cos(azimuth) * 0.103,
      0.052 + Math.cos(angle) * 0.111,
      radius * Math.sin(azimuth) * 0.108 + 0.001,
    );
  }
  hair.computeVertexNormals();
  add(hair, head, HAIR);
  oval(head, SKIN, [0.02, 0.03, 0.025], [0, 0.023, -0.091]);
  oval(head, "#905c4e", [0.029, 0.006, 0.007], [0, -0.024, -0.1]);
  for (const side of [-1, 1]) {
    oval(head, SKIN, [0.019, 0.031, 0.013], [side * 0.092, 0.025, 0]);
    oval(head, "#d8c6b6", [0.017, 0.006, 0.008], [side * 0.037, 0.046, -0.087]);
    oval(head, "#46332a", [0.007, 0.007, 0.004], [side * 0.037, 0.046, -0.094]);
    oval(head, HAIR, [0.02, 0.004, 0.007], [side * 0.037, 0.066, -0.086]);
  }

  for (const { shoulder, forearm } of parts.arms) {
    add(
      contour([
        [-0.52, 0.039, 0.043],
        [-0.46, 0.047, 0.05],
        [-0.32, 0.054, 0.055],
        [-0.27, 0.056, 0.057],
        [-0.23, 0.055, 0.054],
        [-0.12, 0.065, 0.067],
        [-0.027, 0.071, 0.071],
        [0.044, 0.046, 0.049],
      ]),
      shoulder,
      JACKET,
      { bone: forearm, jointY: forearm.position.y, blend: 0.075 },
    );
    add(
      contour([
        [-0.252, 0.037, 0.041],
        [-0.205, 0.043, 0.046],
      ]),
      forearm,
      RIBBING,
    );
    oval(forearm, SKIN, [0.034, 0.055, 0.021], [0, -0.287, -0.004]);
    oval(forearm, SKIN, [0.018, 0.028, 0.016], [0, -0.266, -0.024]);
  }
  for (const { thigh, shin, foot } of parts.legs) {
    add(
      contour([
        [-0.842, 0.049, 0.054, 0.012],
        [-0.762, 0.055, 0.058, 0.014],
        [-0.625, 0.07, 0.071, 0.016],
        [-0.48, 0.069, 0.063],
        [-0.42, 0.072, 0.069, -0.013],
        [-0.34, 0.075, 0.077],
        [-0.17, 0.086, 0.086, 0.008],
        [-0.025, 0.088, 0.087, 0.008],
        [0.048, 0.066, 0.07],
      ]),
      thigh,
      DENIM,
      { bone: shin, jointY: shin.position.y, blend: 0.11 },
    );
    add(
      contour([
        [-0.046, 0.061, 0.129, -0.036],
        [-0.025, 0.062, 0.13, -0.037],
        [0.02, 0.058, 0.113, -0.035],
        [0.056, 0.048, 0.065, 0.005],
      ]),
      foot,
      "#c4c0b3",
    );
    add(
      contour([
        [-0.068, 0.059, 0.125, -0.036],
        [-0.052, 0.063, 0.131, -0.036],
        [-0.03, 0.061, 0.13, -0.036],
      ]),
      foot,
      "#77776d",
    );
    for (const z of [-0.068, -0.086, -0.104])
      box(foot, "#e3e1d9", [0.065, 0.007, 0.008], [0, 0.019, z]);
  }

  const geometry = mergeGeometries(pieces);
  for (const piece of pieces) piece.dispose();
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.83 });
  const mesh = new THREE.SkinnedMesh(geometry, material);
  mesh.name = "LISBOA player skin";
  mesh.castShadow = true;
  mesh.frustumCulled = false; // The chase camera can bring posed limbs outside the bind bounds.
  group.add(mesh);
  mesh.bind(new THREE.Skeleton(bones));
  return {
    setJacket(colour: string) {
      const colours = geometry.getAttribute("color");
      tint.set(colour);
      for (const { index, shade } of cloth)
        colours.setXYZ(index, tint.r * shade, tint.g * shade, tint.b * shade);
      colours.needsUpdate = true;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
      mesh.skeleton.dispose();
    },
  };
}
