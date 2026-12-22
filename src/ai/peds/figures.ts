import {
  BufferAttribute,
  Color,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Mesh,
  MeshDepthMaterial,
  MeshStandardMaterial,
  Object3D,
  RGBADepthPacking,
  type BufferGeometry,
  type Material,
} from "three";
import { HIP_HEIGHT, createGaitPose, gaitPose } from "../../animation/gait";
import {
  hashId,
  skirtVehicle,
  type PedestrianBatch,
  type PedestrianBatchMetrics,
  type PedestrianBatchOptions,
  type PedestrianSource,
} from "./batch";
import { createWalkers } from "./walkers";

export const FIGURES = ["man", "woman", "tourist", "elder"] as const;
export type FigureName = (typeof FIGURES)[number];

/** Sculpted walkers (tools/blender/people.py), near and far versions. */
export type FigureModels = Readonly<
  Record<FigureName, { readonly near: BufferGeometry; readonly far: BufferGeometry }>
>;

// Women and men make up most of the street, with some visitors and pensioners.
const MIX: readonly FigureName[] = ["woman", "man", "tourist", "woman", "man", "elder", "woman"];
/**
 * Shirts, coats and jumpers. None is close to a skin tone: a tan shirt over tan
 * arms reads as no shirt at all (see figures.test.ts).
 */
export const COATS = [
  0x2f4858, 0x8f2f28, 0xc9a227, 0x3c6e71, 0x5b7fa6, 0xe9e6df, 0x55666a, 0xa8322d, 0xdde1e2,
  0x5f7a45, 0x31425e, 0x2f8f86, 0x5d3f5c, 0x94b2bf, 0x23262b, 0x7c6fa8, 0xd8c23c, 0x3f7d5a,
].map((value) => new Color(value));
const TROUSERS = [
  0x2c3a52, 0x3a3835, 0x7d7262, 0x46566b, 0x4b4038, 0xa9a394, 0x26282c, 0x5f7690, 0x4a5240,
].map((value) => new Color(value));
const HAIR = [0x1d1512, 0x33221a, 0x5a3b26, 0x221a18, 0x9a7040, 0x2a1d17, 0x6b2f1c].map(
  (value) => new Color(value),
);
const GREY = [0xc9c5bf, 0x9a958f, 0xe0ddd7].map((value) => new Color(value));
export const SKIN = [0xffffff, 0xf2ddcc, 0xcfa88c, 0xa87a60, 0xe6c6ae, 0x80594a].map(
  (value) => new Color(value),
);

/** Beyond this distance faces and creases are smaller than a pixel. */
const NEAR_METRES = 26;

const GAIT = /* glsl */ `
  // Two joints, the weight of the first, and the palette channel.
  attribute vec4 rigging;
  // Thigh and knee of the left leg, then of the right.
  attribute vec4 legs;
  // Left foot, right foot, height of the hips below their rest, arm swing.
  attribute vec4 frame;
  // Lean, left elbow, right elbow, turn of the head.
  attribute vec4 carriage;

  void turn(inout vec3 p, inout vec3 n, float pivot, float angle) {
    float c = cos(angle), s = sin(angle);
    mat2 r = mat2(c, s, -s, c);
    p.yz = r * vec2(p.y - pivot, p.z) + vec2(pivot, 0.);
    n.yz = r * n.yz;
  }
  void swivel(inout vec3 p, inout vec3 n, float angle) {
    float c = cos(angle), s = sin(angle);
    mat2 r = mat2(c, -s, s, c);
    p.xz = r * p.xz;
    n.xz = r * n.xz;
  }
  // Joint order from tools/blender/people.py; odd numbers are on the +X side.
  void walk(float bone, inout vec3 p, inout vec3 n) {
    if (bone > 6.5) {
      vec3 leg = mod(bone, 2.) > .5 ? vec3(legs.xy, frame.x) : vec3(legs.zw, frame.y);
      if (bone > 10.5) turn(p, n, .07, leg.z);
      if (bone > 8.5) turn(p, n, .48, -leg.y);
      turn(p, n, .9, leg.x);
      return;
    }
    if (bone > 2.5) {
      bool left = mod(bone, 2.) > .5;
      float elbow = left ? carriage.y : carriage.z;
      if (bone > 4.5) turn(p, n, 1.19, elbow);
      // A hand held up to the ear or a phone lifts the upper arm too.
      turn(p, n, 1.48, (left ? frame.w : -frame.w) + max(0., elbow - 1.75) * 1.1);
    }
    if (bone > 1.5 && bone < 2.5) swivel(p, n, carriage.w);
    if (bone > .5) {
      swivel(p, n, frame.w * .28);
      turn(p, n, .98, -carriage.x);
    }
  }
`;

/**
 * Teaches an override material the walk. Ambient occlusion redraws the scene
 * with one, and would otherwise shade the ground around legs in the rest pose.
 * Meshes without a rig read zeros for it and stay as they are.
 */
export function poseFiguresIn(material: Material): void {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("void main() {", `${GAIT}\nvoid main() {`)
      .replace("#include <beginnormal_vertex>", `#include <beginnormal_vertex>${POSED_NORMAL}`)
      .replace("#include <begin_vertex>", POSED_POSITION);
  };
  material.needsUpdate = true;
}

function figureMaterial(): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.86 });
  material.name = "pedestrians:figures";
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${GAIT}${TINTS}`)
      .replace("#include <beginnormal_vertex>", `#include <beginnormal_vertex>${POSED_NORMAL}`)
      .replace("#include <begin_vertex>", POSED_POSITION)
      .replace(
        "#include <color_vertex>",
        `vColor = vec4(color.rgb, 1.);
        float _tint = rigging.w;
        #ifdef USE_INSTANCING_COLOR
        if (_tint > .5 && _tint < 1.5) vColor.rgb *= instanceColor;
        #endif
        if (_tint > 1.5 && _tint < 2.5) vColor.rgb *= skinTint;
        if (_tint > 2.5 && _tint < 3.5) vColor.rgb *= trouserTint.rgb;
        if (_tint > 3.5) vColor.rgb *= hairTint;
        vWeave = vec4(position, _tint > .5 && _tint < 1.5 ? trouserTint.w : 0.);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec4 vWeave;")
      .replace("#include <color_fragment>", `#include <color_fragment>${WEAVE}`);
  };
  return material;
}

const POSED_NORMAL = /* glsl */ `
  vec3 firstAt = position, firstN = objectNormal;
  walk(rigging.x, firstAt, firstN);
  vec3 secondAt = position, secondN = objectNormal;
  walk(rigging.y, secondAt, secondN);
  objectNormal = normalize(mix(secondN, firstN, rigging.z));
`;
const POSED_POSITION = /* glsl */ `
  vec3 transformed = mix(secondAt, firstAt, rigging.z);
  transformed.y -= frame.z;
`;

const TINTS = /* glsl */ `
  attribute vec3 skinTint;
  // Trouser colour, then how the top is cut: see WEAVES.
  attribute vec4 trouserTint;
  attribute vec3 hairTint;
  varying vec4 vWeave;
`;

/** How a top is made up: plain, striped, colour-blocked, or open over a pale shirt. */
const WEAVES = [0, 0, 1, 2, 3, 0, 3] as const;

const WEAVE = /* glsl */ `
  int weave = int(vWeave.w + .5);
  if (weave == 1) {
    // Fade the stripes out before they shimmer.
    float across = vWeave.y * 24.;
    float soft = fwidth(across);
    float stripe = smoothstep(.5 - soft, .5 + soft, abs(fract(across) - .5) * 2.);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(.33))) * .2 + .62 * vColor.g,
      mix(stripe, .5, clamp(soft * 1.5 - .3, 0., 1.)) * .8);
  } else if (weave == 2) {
    diffuseColor.rgb *= vWeave.y < 1.27 ? .42 : 1.;
  } else if (weave == 3 && vWeave.z < -.02 && vWeave.y < 1.5) {
    // The opening widens from the hem to the throat. Figures face -Z.
    float gap = .012 + .05 * smoothstep(1.02, 1.46, vWeave.y);
    float edge = fwidth(vWeave.x) + .002;
    float open = 1. - smoothstep(gap - edge, gap + edge, abs(vWeave.x));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.78, .77, .73) * max(.35, 1. - 3. * (gap - .012)), open);
  }
`;

/** Repeats the walk in the shadow pass, so shadows stride with their owners. */
function figureDepthMaterial(): MeshDepthMaterial {
  const material = new MeshDepthMaterial({ depthPacking: RGBADepthPacking });
  material.name = "pedestrians:figure-shadows";
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${GAIT}`)
      .replace(
        "#include <begin_vertex>",
        `vec3 firstAt = position, secondAt = position, unused = vec3(0., 1., 0.);
        walk(rigging.x, firstAt, unused);
        walk(rigging.y, secondAt, unused);
        vec3 transformed = mix(secondAt, firstAt, rigging.z);
        transformed.y -= frame.z;`,
      );
  };
  return material;
}

/** Reads the crowd GLB into figure geometries. */
export function readFigureModels(root: Object3D): FigureModels {
  const geometry = (name: string) => {
    const mesh = root.getObjectByName(name);
    if (!(mesh instanceof Mesh)) throw new Error(`The crowd model has no "${name}"`);
    const figure = mesh.geometry as BufferGeometry;
    // WebGL guarantees only 16 attribute slots, so pack the four scalars.
    const scalars = ["_b0", "_b1", "_w", "_tint"].map((key) => {
      const values = figure.getAttribute(key);
      if (!values) throw new Error(`The crowd model "${name}" has no ${key}`);
      return values;
    });
    const count = figure.getAttribute("position").count;
    const rigging = new Float32Array(count * 4);
    for (let index = 0; index < count; index++) {
      scalars.forEach((values, slot) => {
        const value = values.getX(index);
        rigging[index * 4 + slot] = slot === 2 ? value : Math.round(value);
      });
    }
    figure.setAttribute("rigging", new BufferAttribute(rigging, 4));
    for (const key of ["_b0", "_b1", "_w", "_tint"]) figure.deleteAttribute(key);
    return figure;
  };
  return Object.fromEntries(
    FIGURES.map((name) => [name, { near: geometry(name), far: geometry(`${name}-far`) }]),
  ) as unknown as FigureModels;
}

interface Layer {
  readonly mesh: InstancedMesh;
  readonly triangles: number;
  readonly legs: InstancedBufferAttribute;
  readonly frame: InstancedBufferAttribute;
  readonly carriage: InstancedBufferAttribute;
  readonly skin: InstancedBufferAttribute;
  readonly trousers: InstancedBufferAttribute;
  readonly hair: InstancedBufferAttribute;
}

/** Drop-in replacement for `createPedestrianBatch` with four sculpted figures. */
export function createFigureBatch(
  source: PedestrianSource,
  models: FigureModels,
  options: PedestrianBatchOptions = {},
): PedestrianBatch<Group> {
  const capacity = Math.max(1, Math.floor(options.capacity ?? 128));
  const cullDistance = options.cullDistance ?? Number.POSITIVE_INFINITY;
  const yOffset = options.yOffset ?? 0;
  const baseScale = Math.max(0.1, options.scale ?? 1);
  const group = new Group();
  group.name = "pedestrians:figures";
  const material = figureMaterial();
  const depthMaterial = figureDepthMaterial();

  function layer(name: string, model: BufferGeometry): Layer {
    // Share the sculpt's buffers, but give every layer its own instance data.
    const geometry = model.clone();
    const perInstance = (attribute: string, size: number) => {
      const data = new InstancedBufferAttribute(new Float32Array(capacity * size), size);
      data.setUsage(DynamicDrawUsage);
      geometry.setAttribute(attribute, data);
      return data;
    };
    const legs = perInstance("legs", 4);
    const frame = perInstance("frame", 4);
    const carriage = perInstance("carriage", 4);
    const skin = perInstance("skinTint", 3);
    const trousers = perInstance("trouserTint", 4);
    const hair = perInstance("hairTint", 3);
    const mesh = new InstancedMesh(geometry, material, capacity);
    mesh.name = `pedestrians:${name}`;
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.castShadow = options.castShadow ?? false;
    mesh.customDepthMaterial = depthMaterial;
    mesh.receiveShadow = options.receiveShadow ?? false;
    mesh.frustumCulled = false;
    mesh.count = 0;
    group.add(mesh);
    const triangles = (geometry.index ?? geometry.getAttribute("position")).count / 3;
    return { mesh, triangles, legs, frame, carriage, skin, trousers, hair };
  }

  const layers = Object.fromEntries(
    FIGURES.map((name) => [
      name,
      { near: layer(name, models[name].near), far: layer(`${name}-far`, models[name].far) },
    ]),
  ) as Record<FigureName, { near: Layer; far: Layer }>;
  const all = Object.values(layers).flatMap(({ near, far }) => [near, far]);
  const helper = new Object3D();
  const walkers = createWalkers(options);
  const pose = createGaitPose();
  let visible = true;

  const metrics = (): PedestrianBatchMetrics => {
    const drawn = visible ? all.filter(({ mesh }) => mesh.count > 0) : [];
    const instances = drawn.reduce((total, { mesh }) => total + mesh.count, 0);
    const triangles = drawn.reduce((total, l) => total + l.mesh.count * l.triangles, 0);
    return {
      drawCalls: drawn.length,
      instances,
      capacity,
      triangles,
      trianglesPerInstance: instances ? Math.round(triangles / instances) : 0,
    };
  };

  return {
    object3D: group,
    capacity,
    baseTriangles: layers.man.near.triangles,
    update(focus, deltaSeconds = 1 / 60, car, player) {
      for (const { mesh } of all) mesh.count = 0;
      if (!visible) return metrics();
      walkers.begin();
      let used = 0;
      for (const { state } of source.agents()) {
        if (used >= capacity) break;
        if (state.activity === "ride") continue;
        const distance = focus
          ? Math.hypot(state.position.x - focus.x, state.position.z - focus.z)
          : 0;
        if (distance > cullDistance) continue;
        const seed = hashId(state.id);
        const pick = <T>(list: readonly T[], shift: number) =>
          list[(seed >>> shift) % list.length] as T;
        const name = pick(MIX, 3);
        const target = layers[name][distance < NEAR_METRES ? "near" : "far"];
        const index = target.mesh.count++;
        used += 1;

        const scale = baseScale * (0.95 + (seed % 11) * 0.01) * (name === "woman" ? 0.945 : 1);
        const walker = walkers.follow(state, seed, scale, deltaSeconds);
        const { speed, age } = walker;
        gaitPose(walker.phase, speed / scale, pose, walker.slope);
        target.legs.setXYZW(
          index,
          pose.left.thigh,
          pose.left.knee,
          pose.right.thigh,
          pose.right.knee,
        );
        target.frame.setXYZW(
          index,
          pose.left.foot,
          pose.right.foot,
          HIP_HEIGHT - pose.hips,
          (pose.armLeft - pose.armRight) / 2,
        );
        // Standing people breathe, look around, and some hold up a phone.
        const still = Math.max(0, 1 - speed / 0.4);
        const phone = still * (seed % 5 === 0 ? 1 : 0);
        const glance = Math.sin(age * 0.37) * Math.sin(age * 0.23 + seed) * 0.75 * (1 - phone);
        target.carriage.setXYZW(
          index,
          pose.lean + (name === "elder" ? 0.09 : 0) + still * 0.012 * Math.sin(age * 1.6),
          pose.elbowLeft,
          pose.elbowRight + phone * 1.95,
          glance * (0.25 + 0.75 * still) - pose.twist * 0.7,
        );

        helper.position.set(walker.position.x, walker.position.y + yOffset, walker.position.z);
        if (car) skirtVehicle(helper.position, walker.heading, car, player);
        options.onVisible?.(helper.position, walker.heading);
        helper.rotation.set(0, walker.heading, 0);
        // Slim to stout, and deeper as well as wider.
        const build = 0.92 + (seed % 13) * 0.017;
        helper.scale.set(scale * build, scale, scale * (0.5 + build * 0.5));
        helper.updateMatrix();
        target.mesh.setMatrixAt(index, helper.matrix);
        target.mesh.setColorAt(index, pick(COATS, 5));
        const write = (data: InstancedBufferAttribute, color: Color) =>
          data.setXYZ(index, color.r, color.g, color.b);
        write(target.skin, pick(SKIN, 9));
        const { r, g, b } = pick(TROUSERS, 13);
        // Two garments in one instance: the weave rides with the trouser colour.
        target.trousers.setXYZW(index, r, g, b, pick(WEAVES, 17));
        write(target.hair, name === "elder" ? pick(GREY, 7) : pick(HAIR, 11));
      }
      walkers.sweep();
      for (const { mesh, legs, frame, carriage, skin, trousers, hair } of all) {
        if (!mesh.count) continue;
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        for (const data of [legs, frame, carriage, skin, trousers, hair]) data.needsUpdate = true;
      }
      return metrics();
    },
    metrics,
    setVisible(next) {
      visible = next;
      group.visible = next;
    },
    dispose() {
      group.removeFromParent();
      for (const { mesh } of all) {
        mesh.geometry.dispose();
        mesh.dispose();
      }
      material.dispose();
      depthMaterial.dispose();
    },
  };
}
