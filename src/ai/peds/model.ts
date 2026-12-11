import {
  BoxGeometry,
  BufferGeometry,
  CylinderGeometry,
  Float32BufferAttribute,
  IcosahedronGeometry,
  MeshLambertMaterial,
  SphereGeometry,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const COAT = 0;
const TROUSERS = 1;
const SKIN = 2;
const HAIR = 3;
const SHOES = 4;
const DETAIL = 5;
const BAG = 6;

/** Feet at the local origin, facing -Z. All variants share the same silhouettes and draw. */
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
    const piece = source.index ? source.toNonIndexed() : source;
    if (piece !== source) source.dispose();
    piece.translate(x, y, z);
    piece.deleteAttribute("uv");
    const count = piece.getAttribute("position").count;
    const joints = new Float32Array(count * 3);
    const colors = new Float32Array(count).fill(color);
    for (let i = 0; i < count; i++) joints.set([joint, pivot, side], i * 3);
    piece.setAttribute("pedJoint", new Float32BufferAttribute(joints, 3));
    piece.setAttribute("pedPart", new Float32BufferAttribute(colors, 1));
    parts.push(piece);
  }
  const cylinder = (top: number, bottom: number, height: number, depth: number) =>
    new CylinderGeometry(top, bottom, height, 7).scale(1, 1, depth);
  const sphere = (x: number, y: number, z: number) => new SphereGeometry(1, 8, 5).scale(x, y, z);

  add(cylinder(0.223, 0.172, 0.47, 0.63), 0, 1.185, 0, COAT);
  add(cylinder(0.167, 0.19, 0.15, 0.68), 0, 0.933, 0, TROUSERS);
  add(cylinder(0.07, 0.078, 0.11, 0.9), 0, 1.458, -0.01, SKIN);
  add(sphere(0.115, 0.148, 0.12), 0, 1.605, -0.021, SKIN);
  add(
    new SphereGeometry(1, 8, 4, 0, 2 * Math.PI, 0, 1.72).scale(0.121, 0.127, 0.124),
    0,
    1.645,
    -0.014,
    HAIR,
  );
  add(new IcosahedronGeometry(1).scale(0.029, 0.032, 0.034), 0, 1.59, -0.139, SKIN);
  add(new BoxGeometry(0.05, 0.14, 0.012), 0, 1.347, -0.137, DETAIL);
  add(sphere(0.128, 0.185, 0.09), -0.06, 1.21, 0.16, BAG);
  for (const side of [-1, 1]) {
    const hip = side * 0.102;
    const shoulder = side * 0.243;
    add(cylinder(0.101, 0.085, 0.43, 0.91), hip, 0.727, 0, TROUSERS, 1, 0.93, side);
    add(cylinder(0.083, 0.056, 0.42, 0.88), hip, 0.32, 0, TROUSERS, 2, 0.93, side);
    add(sphere(0.072, 0.063, 0.138), hip, 0.082, -0.053, SHOES, 2, 0.93, side);
    add(cylinder(0.082, 0.062, 0.27, 0.88), shoulder, 1.29, 0, COAT, 3, 1.42, side);
    add(cylinder(0.062, 0.043, 0.225, 0.9), shoulder + side * 0.026, 1.053, 0, COAT, 4, 1.42, side);
    add(sphere(0.043, 0.065, 0.043), shoulder + side * 0.026, 0.915, -0.01, SKIN, 4, 1.42, side);
    add(new IcosahedronGeometry(0.016), side * 0.044, 1.626, -0.126, SHOES);
  }
  const geometry = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  geometry.computeBoundingSphere();
  geometry.computeBoundingBox();
  return geometry;
}

export function createPedestrianMaterial(): MeshLambertMaterial {
  const material = new MeshLambertMaterial({ flatShading: true });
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

        vec3 pitchPed(vec3 v, float angle) {
          float c = cos(angle);
          float s = sin(angle);
          return vec3(v.x, c * v.y - s * v.z, s * v.y + c * v.z);
        }

        vec3 posePed(vec3 v, bool normal) {
          float phase = pedMotion.x * pedJoint.z;
          float pace = pedMotion.y;
          float stride = phase * pace;
          float pivot = normal ? 0.0 : pedJoint.y;
          vec3 center = vec3(0.0, pivot, 0.0);
          if (pedJoint.x == 2.0) {
            vec3 knee = vec3(0.0, normal ? 0.0 : 0.51, 0.0);
            v = pitchPed(v - knee, -max(0.0, -phase) * pace * 1.28) + knee;
          }
          if (pedJoint.x == 4.0) {
            vec3 elbow = vec3(0.0, normal ? 0.0 : 1.17, 0.0);
            v = pitchPed(v - elbow, 0.18 + pedMotion.z * 0.66) + elbow;
          }
          if (pedJoint.x > 0.0) {
            float angle = pedJoint.x <= 2.0 ? stride : -stride * 0.76;
            v = pitchPed(v - center, angle) + center;
          }
          vec3 hips = vec3(0.0, normal ? 0.0 : 0.93, 0.0);
          if (pedJoint.x != 1.0 && pedJoint.x != 2.0)
            v = pitchPed(v - hips, -pedMotion.z * 0.19) + hips;
          if (!normal) v.y += pedMotion.w;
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
        if (pedPart == 6.0 && pedStyle.w < 0.55) transformed *= 0.0;`,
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
          if (pedPart == 5.0) vColor.xyz = vec3(0.73, 0.65, 0.51);
          if (pedPart == 6.0) vColor.xyz = mix(vec3(0.035, 0.042, 0.037), vec3(0.26, 0.10, 0.045), pedStyle.y);
        #endif`,
      );
  };
  return material;
}
