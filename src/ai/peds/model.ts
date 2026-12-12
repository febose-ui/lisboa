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
 *   the elbow bend band y 0.99…1.15 around the elbow pivot y 1.07;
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

  // Torso: a continuous coat/jumper mass with a waist taper, chest and a shoulder
  // line wide enough to swallow the arm tubes. The hem flares decisively past the
  // pelvis so the coat edge never grazes the trousers into a zigzag. 14 sides
  // keep the silhouette round.
  add(
    contour(
      [
        [0.845, 0.172, 0.116],
        [0.9, 0.177, 0.119],
        [0.96, 0.173, 0.115],
        [1.04, 0.162, 0.108],
        [1.12, 0.158, 0.106],
        [1.22, 0.168, 0.112],
        [1.3, 0.179, 0.116],
        [1.37, 0.186, 0.116],
        [1.42, 0.19, 0.11],
        [1.45, 0.168, 0.1],
        [1.475, 0.118, 0.086],
        [1.5, 0.076, 0.068],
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
        [0.845, 0.138, 0.092, 0.004],
        [0.895, 0.152, 0.1, 0.009],
        [0.95, 0.158, 0.104, 0.007],
        [1.0, 0.15, 0.098],
        [1.048, 0.144, 0.093],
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
  // Hair: a scalp shell covering the crown, temples and nape. The hairline is a
  // high arc at the forehead, dips over the ears and tapers into the neck at the
  // back, with a slight irregular sweep so it never reads as a machined cap edge.
  // The shader adds per-instance length and colour on top.
  {
    const shell = new SphereGeometry(1, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2);
    const scalps = shell.getAttribute("position");
    for (let i = 0; i < scalps.count; i++) {
      const azimuth = Math.atan2(scalps.getZ(i), scalps.getX(i));
      const front = (1 - Math.sin(azimuth)) * 0.5;
      const side = Math.abs(Math.cos(azimuth));
      // Forehead arc 1.42 rad, temples ~1.9, nape 2.3 rad past the equator, and a
      // small wobble so the hairline is not a perfect circle.
      const wobble = Math.sin(azimuth * 5 + 1.3) * 0.032 + Math.sin(azimuth * 3 - 0.6) * 0.022;
      const edge = 2.26 - front * 0.84 - side * 0.2 * (1 - front) + wobble * (0.3 + front * 0.55);
      const fraction = Math.acos(Math.min(1, Math.max(0, scalps.getY(i)))) / (Math.PI / 2);
      const angle = fraction * edge;
      const radius = Math.sin(angle);
      scalps.setXYZ(
        i,
        radius * Math.cos(azimuth) * 0.097,
        1.73 + Math.cos(angle) * 0.084 - 0.037 * fraction,
        radius * Math.sin(azimuth) * 0.102 - 0.004,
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
  // Eyes: dark almond ovals seated in the face plane with a faint bright rim at
  // the upper lash line. A protruding white sclera reads as a surprised mannequin
  // at this scale, while a dark almond is what a real eye resolves to in a crowd.
  for (const side of [-1, 1]) {
    add(
      oval(0.0135, 0.0075, 0.004, 7, 4).rotateZ(-side * 0.13),
      side * 0.035,
      1.6455,
      -0.0868,
      BROW,
    );
    add(
      oval(0.0115, 0.0028, 0.003, 6, 3).rotateZ(-side * 0.13),
      side * 0.035,
      1.6505,
      -0.0875,
      EYEWHITE,
    );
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
        [1.482, 0.064, 0.057, -0.005],
        [1.503, 0.056, 0.05, -0.006],
      ],
      12,
    ),
    0,
    0,
    0,
    DETAIL,
  );
  // Coat zip or button line and a pair of lapels.
  add(new BoxGeometry(0.012, 0.36, 0.01), 0, 1.187, -0.112, TRIM);
  // Backpack: a rounded shell flush with the back plus shoulder straps.
  add(
    contour(
      [
        [1.08, 0.085, 0.036, 0.13],
        [1.17, 0.097, 0.045, 0.137],
        [1.3, 0.1, 0.047, 0.137],
        [1.39, 0.088, 0.04, 0.13],
        [1.43, 0.055, 0.027, 0.122],
      ],
      10,
    ),
    -0.01,
    0,
    0,
    BAG,
  );
  for (const side of [-1, 1]) {
    add(
      new BoxGeometry(0.02, 0.17, 0.011).rotateX(0.52).rotateZ(side * 0.22),
      side * 0.1,
      1.39,
      -0.085,
      BAG,
    );
  }
  // Landscape handset relative to the inside of the right palm.
  add(new BoxGeometry(0.165, 0.082, 0.014), -0.09, 0.012, -0.01, PHONE);
  add(new BoxGeometry(0.15, 0.067, 0.002), -0.09, 0.012, -0.002, SCREEN);
  add(new BoxGeometry(0.023, 0.023, 0.004), -0.145, 0.029, -0.019, LENS);
  for (const side of [-1, 1]) {
    const hip = side * 0.088;
    const shoulder = side * 0.193;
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
        [-0.038, 0.031, 0.048, 0.05],
        [-0.008, 0.043, 0.054, 0.054],
        [0.014, 0.045, 0.058, 0.06],
        [0.052, 0.046, 0.045, 0.046],
        [0.092, 0.048, 0.037, 0.037],
        [0.132, 0.045, 0.031, 0.031],
        [0.168, 0.037, 0.024, 0.025],
        [0.186, 0.021, 0.017, 0.018],
      ],
      9,
    ).rotateX(-Math.PI / 2);
    add(shoe, hip, 0, 0, SHOES, 2, 0.93, side);
    // Arm: a tapered tip buried inside the torso shoulder, then deltoid, upper
    // arm, elbow and forearm in one continuous tube. Ring x offsets let the arm
    // hang a few centimetres out instead of glued parallel to the torso.
    add(
      contour(
        [
          [1.452, 0.026, 0.028, 0, side * -0.03],
          [1.425, 0.052, 0.055, 0, side * -0.016],
          [1.385, 0.065, 0.067, 0, side * -0.004],
          [1.3, 0.057, 0.058, 0, side * 0.005],
          [1.21, 0.05, 0.051, 0, side * 0.008],
          [1.13, 0.045, 0.046, 0, side * 0.011],
          [1.07, 0.042, 0.043, 0, side * 0.014],
          [1.0, 0.04, 0.041, 0, side * 0.018],
          [0.92, 0.036, 0.037, 0, side * 0.023],
          [0.855, 0.03, 0.031, 0, side * 0.027],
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
    // Hand: a flattened tapered tube for palm and fingers plus a thumb wedge.
    const handX = shoulder + side * 0.036;
    add(
      contour(
        [
          [0.862, 0.024, 0.015],
          [0.825, 0.03, 0.017],
          [0.782, 0.026, 0.015, -0.003],
          [0.738, 0.021, 0.0125, -0.006],
          [0.708, 0.013, 0.009, -0.008],
        ],
        8,
      ),
      handX,
      0,
      0,
      SKIN,
      4,
      1.42,
      side,
    );
    add(
      oval(0.01, 0.024, 0.011, 5, 3).rotateZ(side * 0.45),
      handX - side * 0.03,
      0.8,
      -0.009,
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
        attribute vec4 pedPose;
        attribute vec4 pedLegs;

        vec3 pitchPed(vec3 v, float angle) {
          float c = cos(angle);
          float s = sin(angle);
          return vec3(v.x, c * v.y - s * v.z, s * v.y + c * v.z);
        }

        // Turn the two forearms towards each other around the pitched elbows.
        vec3 framePhoto(vec3 v, bool normal, float side, float bend, float photo, float raise) {
          vec3 center = normal ? vec3(0.) : vec3(side * 0.230, 1.42, 0.) +
            pitchPed(vec3(0., -0.35, 0.), raise);
          float angle = side * photo * bend * 0.70;
          float c = cos(angle), s = sin(angle);
          v.xy = mat2(c,s,-s,c) * (v.xy - center.xy) + center.xy;
          return v;
        }

        vec3 posePed(vec3 v, bool normal) {
          float phase = pedMotion.x * pedJoint.z;
          float pace = pedMotion.y;
          float stride = phase * pace * (0.32 + pedMotion.z * 0.34);
          vec2 leg = pedJoint.z > 0.0 ? pedLegs.xy : pedLegs.zw;
          float pivot = normal ? 0.0 : pedJoint.y;
          vec3 center = vec3(0.0, pivot, 0.0);
          float sit = pedPose.x;
          // Talking: the right hand gestures; taking a photo: both hands up at the face.
          // A negative gesture reserves the right hand for a fixed umbrella handle.
          bool holding = pedJoint.x == 4.0 && pedJoint.z > 0.0 && pedPose.y < 0.0;
          float gesture = max(0.0,pedPose.y) * step(0.0, pedJoint.z) * (0.75 + 0.35 * pedMotion.x);
          float phone = pedPose.w;
          float photo = pedPose.z + phone;
          float raise = photo * 1.04 - phone * 0.70;
          float curl = 0.18 + photo * 1.58 + phone * 0.18;
          // Turn the whole head around the neck. Positive X tips the nose up.
          if (pedJoint.x == 0.0 && position.y > 1.505) {
            vec3 neck = normal ? vec3(0.) : vec3(0.,1.515,0.);
            float look = (1.0 - photo) * (1.0 - pace) * (pedStyle.z - 0.5 + pedMotion.x * 0.23);
            v = pitchPed(v-neck, -phone*0.49 + gesture*0.07);
            v.xz = mat2(cos(look),sin(look),-sin(look),cos(look))*v.xz;
            v += neck;
          }
          if (pedJoint.x == 2.0) {
            vec3 knee = vec3(0.0, normal ? 0.0 : 0.51, 0.0);
            float bend = 1.0 - smoothstep(0.42, 0.60, position.y);
            float kneeAngle = leg.y - sit * 1.57;
            if (pedPart == 4.0) {
              vec3 ankle = vec3(0., normal ? 0. : 0.10, 0.);
              v = pitchPed(v - ankle, -leg.x - leg.y) + ankle;
            }
            v = pitchPed(v - knee, kneeAngle * bend) + knee;
          }
          if (pedJoint.x == 4.0) {
            vec3 elbow = vec3(0.0, normal ? 0.0 : 1.07, 0.0);
            float bend = 1.0 - smoothstep(0.99, 1.15, position.y);
            float elbowAngle = curl + max(0.,pedMotion.z) * 0.95 +
              (1.0-photo) * (sit * 0.85 + gesture * 1.05 + pedStyle.w*0.21);
            v = pitchPed(v - elbow, (holding ? 1.5 : elbowAngle) * bend) + elbow;
          }
          if (pedJoint.x > 0.0) {
            float angle = pedJoint.x <= 2.0 ? leg.x : -stride - max(0.,pedMotion.z)*0.46;
            if (pedJoint.x == 2.0) angle += sit * 1.52;
            if (pedJoint.x == 4.0) angle += raise + (1.-photo)*(gesture * 0.32 + sit * 0.12 - 0.09 + phase * 0.043);
            v = pitchPed(v - center, holding ? 0.0 : angle) + center;
          }
          if (photo > 0.0 && pedJoint.x == 4.0)
            v = framePhoto(v, normal, pedJoint.z, 1.0 - smoothstep(0.99, 1.15, position.y), photo, raise);
          if (!normal && pedPart >= 9.0 && pedPart <= 11.0) {
            if (photo < 0.04) return vec3(0.);
            vec3 grip = pitchPed(vec3(0.02, -0.29, -0.012), curl);
            grip = vec3(0.230, 1.42, 0.) + pitchPed(grip - vec3(0., 0.35, 0.), raise);
            v += framePhoto(grip, false, 1., 1., photo, raise);
          }
          vec3 hips = vec3(0.0, normal ? 0.0 : 0.93, 0.0);
          if (pedJoint.x != 1.0 && pedJoint.x != 2.0) {
            float shift = (pedStyle.y-.5)*.11*(1.-pace) + pedMotion.x * .022;
            v = pitchPed(v - hips, -pedMotion.z * 0.19 - sit * 0.08 - phone*0.06);
            v.xy = mat2(cos(shift), sin(shift), -sin(shift), cos(shift))*v.xy;
            v += hips;
          }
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
        // Vary waist, shoulder and coat cut independently of height.
        float waist = 1.0 - smoothstep(0.0,0.32,abs(position.y - 1.08));
        if (pedJoint.x == 0.0 && position.y < 1.48 && pedPart < 9.) {
          transformed.xz *= 1.0 + waist * (pedStyle.y - 0.27) * 0.31;
          if (pedPart == 0.) transformed.y -= (1.0-smoothstep(0.85,1.08,position.y))*pedStyle.x*0.1;
        }
        transformed = posePed(transformed, false);
        if (pedPart == 3.0) {
          float nape = smoothstep(-0.06, 0.09, position.z);
          float hairline = 1.0 - smoothstep(1.64, 1.75, position.y);
          transformed.y += hairline * (0.006 + pedStyle.z * 0.04 - nape * (0.075 + pedStyle.z * 0.085));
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
          if (pedPart == 0.0) {
            float sleeve = step(3.,pedJoint.x);
            if (pedStyle.w < 0.33 && sleeve > 0. && position.y < 1.2) vColor.xyz = skin;
            else {
              float band = smoothstep(1.23,1.3,position.y)*(1.-smoothstep(1.32,1.39,position.y));
              vColor.xyz = mix(vColor.xyz, vec3(.56,.52,.45), band*step(.76,pedStyle.y)*.65);
              vColor.xyz *= .77 + .23*smoothstep(.86,1.07,position.y);
            }
          }
          if (pedPart == 1.0) vColor.xyz = mix(vec3(0.025, 0.033, 0.053), vec3(0.24, 0.18, 0.11), pedStyle.y);
          if (pedPart == 2.0) vColor.xyz = skin;
          if (pedPart == 3.0) vColor.xyz = mix(vec3(0.027, 0.015, 0.01), vec3(0.43, 0.32, 0.21), pedStyle.z * pedStyle.z);
          if (pedPart == 4.0) vColor.xyz = mix(vec3(0.028, 0.021, 0.018), vec3(0.55, 0.54, 0.5), step(0.8, pedStyle.w) * 0.85);
          if (pedPart == 5.0) vColor.xyz = mix(vColor.xyz * 0.62, vec3(0.73, 0.65, 0.51), step(0.32, pedStyle.w));
          if (pedPart == 7.0) vColor.xyz *= 0.52;
          if (pedPart == 8.0) vColor.xyz = mix(vec3(0.025, 0.03, 0.04), vec3(0.52, 0.43, 0.28), pedStyle.x);
          if (pedPart == 12.0) vColor.xyz = skin * vec3(0.43,0.2,0.18);
          if (pedPart == 13.0) vColor.xyz = vec3(0.047,0.03,0.023);
          if (pedPart == 14.0) vColor.xyz = mix(vec3(0.3,0.28,0.25), vec3(0.48,0.46,0.42), pedStyle.x);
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
        outgoingLight += diffuseColor.rgb * pow(rim, 4.0) * 0.075;
      }
      #include <opaque_fragment>`,
    );
  };
  return material;
}
