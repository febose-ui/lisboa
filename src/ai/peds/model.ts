import { BufferGeometry, Float32BufferAttribute, MeshLambertMaterial } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import crowd from "../../art/crowd.json";
import distant from "../../art/crowd-far.json";
import { artGeometry, type ArtFile } from "../../art/mesh";

/** Heights the pose shader bends around: hips for legs, shoulders for arms. */
const PIVOT: Readonly<Record<number, number>> = { 0: 0, 2: 0.93, 4: 1.42 };

/**
 * Feet at the local origin, facing -Z. Clothing and head variants share one
 * indexed draw, authored in tools/blender/crowd.py. Each art part is named
 * "part_joint_side"; the part numbers are listed at the top of that script.
 *
 * Anatomy invariants the vertex shader posing math relies on:
 * - legs (pedJoint 2) are continuous tubes spanning the hip pivot y 0.93 and the
 *   knee bend band y 0.42…0.60 around the knee pivot y 0.51, feet resting at y 0;
 * - arms (pedJoint 4) span the shoulder pivot y 1.42 and the elbow bend band
 *   y 0.99…1.15 around the elbow pivot y 1.07. The sleeve and forearm overlap
 *   above that band, so short sleeves get a crisp hem;
 * - the head turns as one piece above y 1.505, plus long hair below it;
 * - phone parts 9…11 stay small and close to the origin: the shader re-anchors them
 *   to the right palm only while the photo pose is up.
 */
export function createPedestrianGeometry(detail: "near" | "far" = "near"): BufferGeometry {
  const art: ArtFile = detail === "near" ? crowd : distant;
  const parts = Object.keys(art.parts).map((key) => {
    const [part, joint, side] = key.split("_").map(Number) as [number, number, number];
    const pivot = PIVOT[joint];
    if (pivot === undefined) throw new Error(`Unknown crowd joint in ${key}`);
    const source = artGeometry(art, key);
    source.deleteAttribute("uv");
    const count = source.getAttribute("position").count;
    const joints = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) joints.set([joint, pivot, side], i * 3);
    source.setAttribute("pedJoint", new Float32BufferAttribute(joints, 3));
    source.setAttribute(
      "pedPart",
      new Float32BufferAttribute(new Float32Array(count).fill(part), 1),
    );
    // Three.js reads "color" itself, so the painted tone needs its own name.
    source.setAttribute("pedTone", source.getAttribute("color"));
    source.deleteAttribute("color");
    return source;
  });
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
        attribute vec3 pedTone;
        attribute vec4 pedMotion;
        attribute vec4 pedStyle;
        attribute vec4 pedPose;
        attribute vec4 pedLegs;

        // One stable number per person picks hair, beard and build together:
        // below 0.30 long hair, to 0.44 a bun, above 0.74 a beard.
        float pedPersona() {
          return fract(pedStyle.x * 3.7 + pedStyle.z * 5.3 + pedStyle.y * 1.9);
        }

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
          if (pedJoint.x == 0.0 && pedPart != 5.0 && (position.y > 1.505 || pedPart == 18.0)) {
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
            if (pedPart == 4.0 || pedPart == 21.0) {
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
        float persona = pedPersona();
        float slight = step(persona, 0.44);
        float waist = 1.0 - smoothstep(0.0,0.32,abs(position.y - 1.08));
        if (pedJoint.x == 0.0 && position.y < 1.48 && (pedPart < 9. || pedPart == 17.)) {
          transformed.xz *= 1.0 + waist * (pedStyle.y - 0.27 - slight * 0.24) * 0.31;
          transformed.x *= 1.0 - slight * 0.07 * smoothstep(1.12, 1.36, position.y);
          if (pedPart == 0. || pedPart == 7.)
            transformed.y -= (1.0-smoothstep(0.85,1.08,position.y))*pedStyle.x*0.1;
        }
        if (pedJoint.x == 4.0) transformed.x -= pedJoint.z * slight * 0.013;
        transformed = posePed(transformed, false);
        bool shortSleeves = pedStyle.w < 0.33;
        bool capped = pedStyle.z >= 0.78 && persona >= 0.44;
        bool shown = true;
        if (pedPart == 3.0) shown = persona >= 0.30;
        if (pedPart == 18.0) shown = persona < 0.30;
        if (pedPart == 19.0) shown = persona >= 0.30 && persona < 0.44;
        if (pedPart == 20.0) shown = persona > 0.74;
        if (pedPart == 22.0) shown = fract(pedStyle.w * 7.3 + pedStyle.x * 4.1) > 0.80;
        if (pedPart == 6.0) shown = pedStyle.w >= 0.66;
        if (pedPart == 7.0 || pedPart == 16.0) shown = !shortSleeves;
        if (pedPart == 8.0) shown = capped;
        if (!shown) transformed *= 0.0;`,
      )
      .replace(
        "#include <color_vertex>",
        `#include <color_vertex>
        #ifdef USE_INSTANCING_COLOR
          vec3 coat = vColor.xyz;
          vec3 skin = mix(vec3(0.17, 0.082, 0.048), vec3(0.72, 0.46, 0.30), pedStyle.x);
          vec3 hair = mix(vec3(0.027, 0.015, 0.01), vec3(0.43, 0.32, 0.21),
            pedStyle.z * pedStyle.z * mix(0.12, 1.0, pedStyle.x));
          vec3 shoe = mix(vec3(0.028, 0.021, 0.018), vec3(0.55, 0.54, 0.5), step(0.8, pedStyle.w) * 0.85);
          if (pedPart == 1.0) vColor.xyz = mix(vec3(0.025, 0.033, 0.053), vec3(0.24, 0.18, 0.11), pedStyle.y);
          if (pedPart == 2.0) vColor.xyz = skin;
          if (pedPart == 3.0 || (pedPart > 17.5 && pedPart < 20.5)) vColor.xyz = hair;
          if (pedPart == 4.0) vColor.xyz = shoe;
          if (pedPart == 5.0) vColor.xyz = mix(coat * 0.62, vec3(0.73, 0.65, 0.51), step(0.32, pedStyle.w));
          if (pedPart == 6.0) vColor.xyz = mix(vec3(0.035, 0.042, 0.037), vec3(0.26, 0.10, 0.045), pedStyle.y);
          if (pedPart == 7.0) vColor.xyz = coat * 0.52;
          if (pedPart == 8.0) vColor.xyz = mix(vec3(0.025, 0.03, 0.04), vec3(0.52, 0.43, 0.28), pedStyle.x);
          if (pedPart == 9.0) vColor.xyz = vec3(0.021, 0.032, 0.045);
          if (pedPart == 10.0) vColor.xyz = vec3(0.28, 0.67, 0.74);
          if (pedPart == 11.0) vColor.xyz = vec3(0.16, 0.19, 0.23);
          if (pedPart == 12.0) vColor.xyz = skin * vec3(0.74, 0.42, 0.40);
          if (pedPart == 13.0) vColor.xyz = min(hair, vec3(0.09, 0.06, 0.04));
          if (pedPart == 14.0) vColor.xyz = vec3(1.0);
          if (pedPart == 15.0 && pedStyle.w < 0.33) vColor.xyz = skin;
          if (pedPart == 16.0) vColor.xyz = coat * 0.72;
          if (pedPart == 17.0) vColor.xyz = mix(coat, vec3(0.56, 0.52, 0.45), step(0.76, pedStyle.y) * 0.85);
          if (pedPart == 21.0) vColor.xyz = mix(shoe * 0.7, vec3(0.62, 0.60, 0.55), step(0.55, pedStyle.w));
          if (pedPart == 22.0) vColor.xyz = vec3(0.02, 0.018, 0.017);
          vColor.xyz *= pedTone;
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
