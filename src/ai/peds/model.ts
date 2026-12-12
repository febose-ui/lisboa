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

/** Feet at the local origin, facing -Z. Clothing and head variants share one indexed draw. */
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
  const oval = (x: number, y: number, z: number) => new SphereGeometry(1, 8, 5).scale(x, y, z);
  add(
    contour(
      [
        [0.97, 0.165, 0.105],
        [1.04, 0.17, 0.107],
        [1.32, 0.201, 0.125],
        [1.43, 0.202, 0.106],
        [1.5, 0.082, 0.071],
      ],
      10,
    ),
    0,
    0,
    0,
    COAT,
  );
  add(oval(0.167, 0.123, 0.1), 0, 0.925, 0, TROUSERS);
  add(
    contour(
      [
        [1.43, 0.067, 0.065],
        [1.56, 0.053, 0.054],
      ],
      8,
    ),
    0,
    0,
    -0.015,
    SKIN,
  );
  add(
    contour(
      [
        [1.52, 0.046, 0.054, -0.028],
        [1.55, 0.074, 0.075, -0.019],
        [1.63, 0.089, 0.093],
        [1.7, 0.084, 0.088],
        [1.76, 0.042, 0.044],
      ],
      10,
    ),
    0,
    0,
    -0.015,
    SKIN,
  );
  add(
    new SphereGeometry(1, 10, 5, 0, 2 * Math.PI, 0, 1.8).scale(0.094, 0.099, 0.096),
    0,
    1.682,
    -0.006,
    HAIR,
  );
  // Occasional original cap: a low crown and a short forward brim. The shader
  // hides both pieces for most pedestrians, so the crowd still has uncovered hair.
  add(
    new SphereGeometry(1, 10, 4, 0, 2 * Math.PI, 0, 1.35).scale(0.101, 0.056, 0.104),
    0,
    1.691,
    -0.004,
    HAT,
  );
  add(new BoxGeometry(0.126, 0.012, 0.062), 0, 1.665, -0.102, HAT);
  add(oval(0.018, 0.026, 0.02), 0, 1.619, -0.112, SKIN);
  add(new BoxGeometry(0.072, 0.072, 0.016), 0, 1.448, -0.101, DETAIL);
  add(new BoxGeometry(0.012, 0.36, 0.01), 0, 1.187, -0.111, TRIM);
  add(oval(0.124, 0.157, 0.069), -0.02, 1.24, 0.132, BAG);
  // Closed lips, a pair of brows and a folded shirt collar.
  add(new BoxGeometry(0.038, 0.0045, 0.009), 0, 1.58, -0.1065, LIPS);
  // Landscape handset relative to the inside of the right palm.
  add(new BoxGeometry(0.165, 0.082, 0.014), -0.09, 0.012, -0.01, PHONE);
  add(new BoxGeometry(0.15, 0.067, 0.002), -0.09, 0.012, -0.002, SCREEN);
  add(new BoxGeometry(0.023, 0.023, 0.004), -0.145, 0.029, -0.019, LENS);
  for (const side of [-1, 1]) {
    add(
      new BoxGeometry(0.03, 0.0045, 0.007).rotateY(-side * 0.39).rotateZ(-side * 0.08),
      side * 0.035,
      1.662,
      -0.1,
      BROW,
    );
    add(
      new BoxGeometry(0.028, 0.07, 0.012).rotateZ(-side * 0.48),
      side * 0.052,
      1.45,
      -0.105,
      TRIM,
    );
    const hip = side * 0.088;
    const shoulder = side * 0.205;
    add(
      contour(
        [
          [0.079, 0.047, 0.055],
          [0.26, 0.061, 0.067, 0.012],
          [0.5, 0.064, 0.066, -0.011],
          [0.66, 0.076, 0.074],
          [0.89, 0.087, 0.082],
          [0.97, 0.066, 0.078],
        ],
        8,
      ),
      hip,
      0,
      0,
      TROUSERS,
      2,
      0.93,
      side,
    );
    add(
      contour(
        [
          [0.017, 0.055, 0.119, -0.039],
          [0.045, 0.058, 0.122, -0.04],
          [0.089, 0.051, 0.095, -0.028],
          [0.121, 0.043, 0.055],
        ],
        8,
      ),
      hip,
      0,
      0,
      SHOES,
      2,
      0.93,
      side,
    );
    add(
      contour(
        [
          [0.958, 0.036, 0.04, 0, side * 0.045],
          [1.09, 0.046, 0.052, 0, side * 0.036],
          [1.18, 0.052, 0.055, 0, side * 0.025],
          [1.28, 0.061, 0.06, 0, side * 0.016],
          [1.39, 0.071, 0.07],
          [1.453, 0.04, 0.045],
        ],
        8,
      ),
      shoulder,
      0,
      0,
      COAT,
      4,
      1.42,
      side,
    );
    add(oval(0.034, 0.048, 0.023), shoulder + side * 0.045, 0.933, -0.012, SKIN, 4, 1.42, side);
    add(new SphereGeometry(1, 6, 3).scale(0.016, 0.025, 0.012), side * 0.085, 1.622, -0.008, SKIN);
    add(new SphereGeometry(1, 6, 3).scale(0.009, 0.005, 0.008), side * 0.036, 1.647, -0.102, SHOES);
    add(new BoxGeometry(0.026, 0.2, 0.013).rotateZ(side * 0.16), side * 0.087, 1.366, -0.105, BAG);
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
          if (pedPart == 4.0) vColor.xyz = vec3(0.028, 0.021, 0.018);
          if (pedPart == 5.0) vColor.xyz = mix(vColor.xyz * 0.62, vec3(0.73, 0.65, 0.51), step(0.32, pedStyle.w));
          if (pedPart == 7.0) vColor.xyz *= 0.52;
          if (pedPart == 8.0) vColor.xyz = mix(vec3(0.025, 0.03, 0.04), vec3(0.52, 0.43, 0.28), pedStyle.x);
          if (pedPart == 12.0) vColor.xyz = skin * vec3(0.43,0.2,0.18);
          if (pedPart == 13.0) vColor.xyz = vec3(0.047,0.03,0.023);
          if (pedPart == 9.0) vColor.xyz = vec3(0.021, 0.032, 0.045);
          if (pedPart == 10.0) vColor.xyz = vec3(0.28, 0.67, 0.74);
          if (pedPart == 11.0) vColor.xyz = vec3(0.16, 0.19, 0.23);
          if (pedPart == 6.0) vColor.xyz = mix(vec3(0.035, 0.042, 0.037), vec3(0.26, 0.10, 0.045), pedStyle.y);
        #endif`,
      );
  };
  return material;
}
