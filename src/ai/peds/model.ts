import {
  BoxGeometry,
  BufferGeometry,
  Float32BufferAttribute,
  MeshLambertMaterial,
  SphereGeometry,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { createContouredGeometry as contour } from "../../game/contoured-geometry";

const COAT = 0;
const TROUSERS = 1;
const SKIN = 2;
const HAIR = 3;
const SHOES = 4;
const DETAIL = 5;
const BAG = 6;
const TRIM = 7;
const HAT = 8;
const PHONE = 9;
const SCREEN = 10;
const LENS = 11;
const LIPS = 12;
const BROW = 13;
const EYEWHITE = 14;

/**
 * Feet at the local origin, facing -Z. Clothing and head variants share one indexed draw.
 *
 * Anatomy invariants the vertex shader posing math relies on:
 * - legs (pedJoint 2) are continuous tubes spanning the hip pivot y 0.93 and the
 *   knee bend band y 0.42…0.60 around the knee pivot y 0.51, feet resting at y 0;
 * - arms (pedJoint 4) are continuous tubes spanning the shoulder pivot y 1.42 and
 *   the elbow bend band y 1.10…1.25 around the elbow pivot y 1.17;
 * - the head sits at y 1.50…1.78 centred near z -0.015 so the hairline displacement
 *   and the face features line up, and hair vertices fill y 1.60…1.80 where the
 *   per-instance hair length math can reach them;
 * - phone parts 9…11 stay small and close to the origin: the shader re-anchors them
 *   to the right palm only while the photo pose is up.
 */
export function createPedestrianGeometry(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  function add(
    source: BufferGeometry,
    x: number,
    y: number,
    z: number,
    color: number,
    joint = 0,
    pivot = 0,
    side = 0,
  ) {
    source.translate(x, y, z);
    source.deleteAttribute("uv");
    const count = source.getAttribute("position").count;
    const joints = new Float32Array(count * 3);
    const colors = new Float32Array(count).fill(color);
    for (let i = 0; i < count; i++) joints.set([joint, pivot, side], i * 3);
    source.setAttribute("pedJoint", new Float32BufferAttribute(joints, 3));
    source.setAttribute("pedPart", new Float32BufferAttribute(colors, 1));
    parts.push(source);
  }
  const oval = (x: number, y: number, z: number, widthSeg = 8, heightSeg = 5) =>
    new SphereGeometry(1, widthSeg, heightSeg).scale(x, y, z);

  // Torso: a continuous coat/jumper mass with a waist taper, chest, sloped
  // trapezius shoulders and a neck opening. 14 sides keep the silhouette round.
  add(
    contour(
      [
        [0.94, 0.17, 0.112],
        [0.99, 0.163, 0.109],
        [1.06, 0.155, 0.104],
        [1.14, 0.158, 0.107],
        [1.22, 0.168, 0.113],
        [1.3, 0.179, 0.117],
        [1.37, 0.186, 0.117],
        [1.42, 0.184, 0.11],
        [1.455, 0.152, 0.098],
        [1.485, 0.1, 0.078],
      ],
      14,
    ),
    0,
    0,
    0,
    COAT,
  );
  // Pelvis: trousers over the hips, glutes slightly behind, no dangling oval.
  add(
    contour(
      [
        [0.825, 0.142, 0.096, 0.004],
        [0.885, 0.156, 0.103, 0.009],
        [0.945, 0.162, 0.107, 0.007],
        [1.0, 0.154, 0.101],
        [1.05, 0.149, 0.096],
      ],
      12,
    ),
    0,
    0,
    0,
    TROUSERS,
  );
  // Neck: flares into the trapezius at the base.
  add(
    contour(
      [
        [1.42, 0.07, 0.062],
        [1.47, 0.056, 0.053],
        [1.52, 0.05, 0.05, -0.004],
        [1.565, 0.052, 0.054, -0.008],
      ],
      12,
    ),
    0,
    0,
    0,
    SKIN,
  );
  // Head: chin, jaw, cheeks, brow ridge and cranium. The face front is flattened
  // slightly afterwards so close-ups read as a face instead of an egg.
  const head = contour(
    [
      [1.512, 0.04, 0.05, -0.028],
      [1.535, 0.06, 0.07, -0.024],
      [1.572, 0.072, 0.08, -0.016],
      [1.615, 0.075, 0.085, -0.01],
      [1.657, 0.077, 0.088, -0.007],
      [1.7, 0.079, 0.089, -0.004],
      [1.738, 0.071, 0.08, -0.001],
      [1.766, 0.05, 0.056],
      [1.782, 0.018, 0.022],
    ],
    16,
  );
  {
    const position = head.getAttribute("position");
    for (let i = 0; i < position.count; i++) {
      const z = position.getZ(i);
      const y = position.getY(i);
      // Compress the face front towards a plane; the cranium stays round.
      if (z < -0.055 && y < 1.72) {
        const depth = -0.055 - z;
        position.setZ(i, z + depth * 0.32);
      }
    }
    head.computeVertexNormals();
  }
  add(head, 0, 0, 0, SKIN);
  // Nose: a small vertical wedge with a bridge, tip and nostril underside.
  add(
    contour(
      [
        [1.578, 0.013, 0.009, -0.095],
        [1.596, 0.016, 0.016, -0.104],
        [1.618, 0.011, 0.012, -0.097],
        [1.645, 0.008, 0.007, -0.089],
      ],
      6,
    ),
    0,
    0,
    0,
    SKIN,
  );
  // Hair: a scalp shell whose edge is high at the forehead and low at the nape
  // and above the ears; the shader adds per-instance length and colour.
  {
    const shell = new SphereGeometry(1, 18, 9, 0, Math.PI * 2, 0, Math.PI / 2);
    const scalps = shell.getAttribute("position");
    for (let i = 0; i < scalps.count; i++) {
      const azimuth = Math.atan2(scalps.getZ(i), scalps.getX(i));
      const front = (1 - Math.sin(azimuth)) * 0.5;
      const side = Math.abs(Math.cos(azimuth));
      // Hairline sweep: back 2.12 rad (below the equator), forehead 1.22 rad.
      const edge = 2.12 - front * 0.78 - side * 0.12 * (1 - front);
      const fraction = Math.acos(Math.min(1, Math.max(0, scalps.getY(i)))) / (Math.PI / 2);
      const angle = fraction * edge;
      const radius = Math.sin(angle);
      scalps.setXYZ(
        i,
        radius * Math.cos(azimuth) * 0.088,
        1.733 + Math.cos(angle) * 0.082 - 0.038 * fraction,
        radius * Math.sin(azimuth) * 0.092 - 0.004,
      );
    }
    shell.computeVertexNormals();
    add(shell, 0, 0, 0, HAIR);
  }
  // Occasional original cap: a low crown and a short forward brim. The shader
  // hides both pieces for most pedestrians, so the crowd still has uncovered hair.
  add(
    new SphereGeometry(1, 12, 5, 0, 2 * Math.PI, 0, 1.35).scale(0.097, 0.055, 0.1),
    0,
    1.694,
    -0.004,
    HAT,
  );
  add(new BoxGeometry(0.118, 0.01, 0.058), 0, 1.668, -0.099, HAT);
  // Ears: flattened ellipsoids hugging the skull, angled slightly back.
  for (const side of [-1, 1]) {
    add(oval(0.013, 0.027, 0.019, 7, 5).rotateY(side * 0.22), side * 0.079, 1.622, -0.004, SKIN);
  }
  // Eyes: a small bright sclera with a dark pupil set into the face plane.
  for (const side of [-1, 1]) {
    add(oval(0.0155, 0.0105, 0.005, 6, 4), side * 0.034, 1.644, -0.088, EYEWHITE);
    add(oval(0.0065, 0.008, 0.0035, 5, 3), side * 0.034, 1.644, -0.092, BROW);
  }
  // Closed lips and a pair of angled brows.
  add(oval(0.023, 0.0055, 0.007, 8, 4), 0, 1.569, -0.093, LIPS);
  for (const side of [-1, 1]) {
    add(
      new BoxGeometry(0.03, 0.005, 0.007).rotateY(-side * 0.32).rotateZ(-side * 0.09),
      side * 0.035,
      1.664,
      -0.086,
      BROW,
    );
  }
  // Shirt collar: a low ring hugging the neck base, plus a short placket.
  add(
    contour(
      [
        [1.44, 0.073, 0.066, -0.004],
        [1.466, 0.06, 0.055, -0.004],
      ],
      12,
    ),
    0,
    0,
    0,
    DETAIL,
  );
  add(new BoxGeometry(0.024, 0.1, 0.012), 0, 1.395, -0.104, DETAIL);
  // Coat zip or button line and a pair of lapels.
  add(new BoxGeometry(0.012, 0.36, 0.01), 0, 1.187, -0.112, TRIM);
  for (const side of [-1, 1]) {
    add(
      new BoxGeometry(0.028, 0.07, 0.012).rotateZ(-side * 0.48),
      side * 0.052,
      1.45,
      -0.105,
      TRIM,
    );
  }
  // Backpack: a rounded shell flush with the back plus shoulder straps.
  add(
    contour(
      [
        [1.07, 0.1, 0.042, 0.128],
        [1.16, 0.117, 0.052, 0.134],
        [1.29, 0.122, 0.055, 0.134],
        [1.39, 0.108, 0.048, 0.128],
        [1.43, 0.066, 0.032, 0.12],
      ],
      10,
    ),
    -0.01,
    0,
    0,
    BAG,
  );
  for (const side of [-1, 1]) {
    add(new BoxGeometry(0.026, 0.2, 0.013).rotateZ(side * 0.16), side * 0.087, 1.366, -0.108, BAG);
  }
  // Landscape handset relative to the inside of the right palm.
  add(new BoxGeometry(0.165, 0.082, 0.014), -0.09, 0.012, -0.01, PHONE);
  add(new BoxGeometry(0.15, 0.067, 0.002), -0.09, 0.012, -0.002, SCREEN);
  add(new BoxGeometry(0.023, 0.023, 0.004), -0.145, 0.029, -0.019, LENS);
  for (const side of [-1, 1]) {
    const hip = side * 0.088;
    const shoulder = side * 0.205;
    // Leg: thigh, knee, calf and ankle shaped as one continuous tube so the
    // hip pivot and knee band can bend it without tearing the silhouette.
    add(
      contour(
        [
          [0.975, 0.085, 0.087],
          [0.92, 0.087, 0.085],
          [0.82, 0.08, 0.078],
          [0.72, 0.073, 0.07],
          [0.63, 0.064, 0.062],
          [0.545, 0.058, 0.059],
          [0.46, 0.057, 0.061, 0.006],
          [0.36, 0.051, 0.054, 0.009],
          [0.26, 0.043, 0.045, 0.005],
          [0.16, 0.037, 0.039],
          [0.1, 0.035, 0.037],
        ],
        10,
      ),
      hip,
      0,
      0,
      TROUSERS,
      2,
      0.93,
      side,
    );
    // Shoe: horizontal slices along the foot so the heel, instep, ball and toe
    // taper like a real sneaker. Rings are rotated to lie along -Z.
    const shoe = contour(
      [
        [-0.032, 0.03, 0.047, 0.049],
        [-0.005, 0.041, 0.052, 0.052],
        [0.015, 0.043, 0.056, 0.058],
        [0.045, 0.044, 0.043, 0.044],
        [0.075, 0.046, 0.036, 0.036],
        [0.105, 0.043, 0.03, 0.03],
        [0.13, 0.035, 0.024, 0.024],
        [0.146, 0.02, 0.017, 0.018],
      ],
      9,
    ).rotateX(-Math.PI / 2);
    add(shoe, hip, 0, 0, SHOES, 2, 0.93, side);
    // Arm: shoulder ball, upper arm, elbow and forearm in one continuous tube.
    // Ring x offsets let the arm hang a few centimetres out instead of glued
    // parallel to the torso.
    add(
      contour(
        [
          [1.475, 0.06, 0.064],
          [1.44, 0.069, 0.071],
          [1.39, 0.064, 0.066, 0, side * 0.002],
          [1.31, 0.056, 0.057, 0, side * 0.006],
          [1.24, 0.05, 0.051, 0, side * 0.01],
          [1.17, 0.045, 0.046, 0, side * 0.014],
          [1.09, 0.042, 0.044, 0, side * 0.02],
          [1.02, 0.039, 0.04, 0, side * 0.026],
          [0.965, 0.033, 0.034, 0, side * 0.03],
        ],
        10,
      ),
      shoulder,
      0,
      0,
      COAT,
      4,
      1.42,
      side,
    );
    // Hand: palm, finger mass and thumb, hanging just past the cuff.
    const handX = shoulder + side * 0.036;
    add(oval(0.033, 0.042, 0.02, 7, 4), handX, 0.93, -0.004, SKIN, 4, 1.42, side);
    add(oval(0.028, 0.036, 0.017, 7, 4).rotateX(-0.28), handX, 0.886, -0.008, SKIN, 4, 1.42, side);
    add(
      oval(0.011, 0.024, 0.012, 5, 3).rotateZ(side * 0.5),
      handX - side * 0.032,
      0.92,
      -0.01,
      SKIN,
      4,
      1.42,
      side,
    );
  }
  const geometry = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  geometry.computeBoundingSphere();
  geometry.computeBoundingBox();
  return geometry;
}

export function createPedestrianMaterial(): MeshLambertMaterial {
  const material = new MeshLambertMaterial();
  material.name = "pedestrians:batch";
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        attribute vec3 pedJoint;
        attribute float pedPart;
        attribute vec4 pedMotion;
        attribute vec4 pedStyle;
        attribute vec3 pedPose;

        vec3 pitchPed(vec3 v, float angle) {
          float c = cos(angle);
          float s = sin(angle);
          return vec3(v.x, c * v.y - s * v.z, s * v.y + c * v.z);
        }

        // Turn the two forearms towards each other around the pitched elbows.
        vec3 framePhoto(vec3 v, bool normal, float side, float bend, float photo) {
          vec3 center = normal ? vec3(0.) : vec3(side * 0.230, 1.42, 0.) +
            pitchPed(vec3(0., -0.25, 0.), photo * 1.04);
          float angle = side * photo * bend * 0.70;
          float c = cos(angle), s = sin(angle);
          v.xy = mat2(c,s,-s,c) * (v.xy - center.xy) + center.xy;
          return v;
        }

        vec3 posePed(vec3 v, bool normal) {
          float phase = pedMotion.x * pedJoint.z;
          float pace = pedMotion.y;
          float stride = phase * pace;
          float pivot = normal ? 0.0 : pedJoint.y;
          vec3 center = vec3(0.0, pivot, 0.0);
          float sit = pedPose.x;
          // Talking: the right hand gestures; taking a photo: both hands up at the face.
          // A negative gesture reserves the right hand for a fixed umbrella handle.
          bool holding = pedJoint.x == 4.0 && pedJoint.z > 0.0 && pedPose.y < 0.0;
          float gesture = max(0.0,pedPose.y) * step(0.0, pedJoint.z) * (0.75 + 0.35 * pedMotion.x);
          float photo = pedPose.z;
          if (pedJoint.x == 2.0) {
            vec3 knee = vec3(0.0, normal ? 0.0 : 0.51, 0.0);
            float bend = 1.0 - smoothstep(0.42, 0.60, position.y);
            float kneeAngle = -max(0.0, -phase) * pace * 1.28 - sit * 1.57;
            v = pitchPed(v - knee, kneeAngle * bend) + knee;
          }
          if (pedJoint.x == 4.0) {
            vec3 elbow = vec3(0.0, normal ? 0.0 : 1.17, 0.0);
            float bend = 1.0 - smoothstep(1.10, 1.25, position.y);
            float elbowAngle = 0.18 + pedMotion.z * 0.66 + sit * 0.85 + gesture * 1.05 + photo * 1.45;
            v = pitchPed(v - elbow, (holding ? 1.32 : elbowAngle) * bend) + elbow;
          }
          if (pedJoint.x > 0.0) {
            float angle = pedJoint.x <= 2.0 ? stride : -stride * 0.76;
            if (pedJoint.x == 2.0) angle += sit * 1.52;
            if (pedJoint.x == 4.0) angle += gesture * 0.32 + photo * 1.04 + sit * 0.12;
            v = pitchPed(v - center, holding ? 0.0 : angle) + center;
          }
          if (photo > 0.0 && pedJoint.x == 4.0)
            v = framePhoto(v, normal, pedJoint.z, 1.0 - smoothstep(1.10, 1.25, position.y), photo);
          if (!normal && pedPart >= 9.0 && pedPart <= 11.0) {
            if (photo < 0.04) return vec3(0.);
            vec3 grip = pitchPed(vec3(0.02, -0.237, -0.012), 0.18 + photo * 1.45);
            grip = vec3(0.230, 1.42, 0.) + pitchPed(grip - vec3(0., 0.25, 0.), photo * 1.04);
            v += framePhoto(grip, false, 1., 1., photo);
          }
          vec3 hips = vec3(0.0, normal ? 0.0 : 0.93, 0.0);
          if (pedJoint.x != 1.0 && pedJoint.x != 2.0)
            v = pitchPed(v - hips, -pedMotion.z * 0.19 - sit * 0.08) + hips;
          if (!normal) v.y += pedMotion.w - sit * 0.47;
          return v;
        }`,
      )
      .replace(
        "#include <beginnormal_vertex>",
        "#include <beginnormal_vertex>\nobjectNormal = posePed(objectNormal, true);",
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        transformed = posePed(transformed, false);
        if (pedPart == 3.0) {
          float nape = smoothstep(-0.06, 0.09, position.z);
          float hairline = 1.0 - smoothstep(1.64, 1.75, position.y);
          transformed.y += hairline * (0.052 - nape * (0.065 + pedStyle.z * 0.08));
        }
        if (pedPart == 6.0 && pedStyle.w < 0.66) transformed *= 0.0;
        if (pedPart == 7.0 && pedStyle.w < 0.32) transformed *= 0.0;
        if (pedPart == 8.0 && pedStyle.z < 0.78) transformed *= 0.0;`,
      )
      .replace(
        "#include <color_vertex>",
        `#include <color_vertex>
        #ifdef USE_INSTANCING_COLOR
          vec3 skin = mix(vec3(0.21, 0.085, 0.043), vec3(0.72, 0.46, 0.30), pedStyle.x);
          if (pedPart == 1.0) vColor.xyz = mix(vec3(0.025, 0.033, 0.053), vec3(0.24, 0.18, 0.11), pedStyle.y);
          if (pedPart == 2.0) vColor.xyz = skin;
          if (pedPart == 3.0) vColor.xyz = mix(vec3(0.027, 0.015, 0.01), vec3(0.43, 0.32, 0.21), pedStyle.z * pedStyle.z);
          if (pedPart == 4.0) vColor.xyz = mix(vec3(0.028, 0.021, 0.018), vec3(0.55, 0.54, 0.5), step(0.8, pedStyle.w) * 0.85);
          if (pedPart == 5.0) vColor.xyz = mix(vColor.xyz * 0.62, vec3(0.73, 0.65, 0.51), step(0.32, pedStyle.w));
          if (pedPart == 7.0) vColor.xyz *= 0.52;
          if (pedPart == 8.0) vColor.xyz = mix(vec3(0.025, 0.03, 0.04), vec3(0.52, 0.43, 0.28), pedStyle.x);
          if (pedPart == 12.0) vColor.xyz = skin * vec3(0.43,0.2,0.18);
          if (pedPart == 13.0) vColor.xyz = vec3(0.047,0.03,0.023);
          if (pedPart == 14.0) vColor.xyz = mix(vec3(0.42,0.4,0.36), vec3(0.62,0.6,0.55), pedStyle.x);
          if (pedPart == 9.0) vColor.xyz = vec3(0.021, 0.032, 0.045);
          if (pedPart == 10.0) vColor.xyz = vec3(0.28, 0.67, 0.74);
          if (pedPart == 11.0) vColor.xyz = vec3(0.16, 0.19, 0.23);
          if (pedPart == 6.0) vColor.xyz = mix(vec3(0.035, 0.042, 0.037), vec3(0.26, 0.10, 0.045), pedStyle.y);
        #endif`,
      );
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <opaque_fragment>",
      `{
        // A whisper of rim light reads as cloth sheen and separates the figure
        // from the street behind it without leaving the Lambert lighting model.
        float rim = 1.0 - saturate(dot(normalize(vNormal), normalize(vViewPosition)));
        outgoingLight += diffuseColor.rgb * pow(rim, 3.0) * 0.22;
      }
      #include <opaque_fragment>`,
    );
  };
  return material;
}
