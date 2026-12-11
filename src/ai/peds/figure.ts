import {
  BoxGeometry,
  BufferGeometry,
  CylinderGeometry,
  Float32BufferAttribute,
  MeshLambertMaterial,
  SphereGeometry,
  Vector3,
} from "three";

/**
 * Original low-poly pedestrian for the instanced crowd. Every vertex carries a
 * rig attribute (bone, colour slot, variant mask), and the vertex shader poses
 * hips, knees, shoulders and elbows from a per-instance gait. One geometry and
 * one draw call still cover the whole crowd, and walk/run/idle/fall stay on the
 * GPU. No external model or animation data is used.
 */

export const FIGURE_BONE = {
  torso: 0,
  head: 1,
  thighLeft: 2,
  shinLeft: 3,
  thighRight: 4,
  shinRight: 5,
  upperArmLeft: 6,
  forearmLeft: 7,
  upperArmRight: 8,
  forearmRight: 9,
} as const;

export const FIGURE_SLOT = { skin: 0, top: 1, legs: 2, hair: 3, shoes: 4, accent: 5 } as const;

/** Optional parts; an instance shows a part only when its variant has the bit. */
export const FIGURE_VARIANT = {
  skirt: 1,
  longCoat: 2,
  longHair: 4,
  cap: 8,
  shoulderBag: 16,
  backpack: 32,
} as const;

/** Joint pivots in figure space (feet at y 0, facing −Z, left is −X). */
export const FIGURE_PIVOTS = {
  hip: { x: 0.1, y: 0.92 },
  knee: { x: 0.1, y: 0.5 },
  shoulder: { x: 0.235, y: 1.45 },
  elbow: { x: 0.235, y: 1.15 },
  pelvis: { y: 0.92 },
} as const;

export const FIGURE_HEIGHT = 1.76;

interface Part {
  readonly geometry: BufferGeometry;
  readonly bone: number;
  readonly slot: number;
  readonly mask?: number;
}

function cylinder(
  top: number,
  bottom: number,
  height: number,
  x: number,
  y: number,
  z = 0,
  segments = 6,
  depthScale = 1,
): BufferGeometry {
  const geometry = new CylinderGeometry(top, bottom, height, segments, 1, false);
  geometry.scale(1, 1, depthScale);
  geometry.translate(x, y, z);
  return geometry;
}

function sphere(
  radius: number,
  x: number,
  y: number,
  z: number,
  scale = new Vector3(1, 1, 1),
  width = 7,
  height = 5,
  thetaLength = Math.PI,
): BufferGeometry {
  const geometry = new SphereGeometry(radius, width, height, 0, Math.PI * 2, 0, thetaLength);
  geometry.scale(scale.x, scale.y, scale.z);
  geometry.translate(x, y, z);
  return geometry;
}

function box(
  width: number,
  height: number,
  depth: number,
  x: number,
  y: number,
  z: number,
): BufferGeometry {
  const geometry = new BoxGeometry(width, height, depth);
  geometry.translate(x, y, z);
  return geometry;
}

function figureParts(): Part[] {
  const { skin, top, legs, hair, shoes, accent } = FIGURE_SLOT;
  const bone = FIGURE_BONE;
  const variant = FIGURE_VARIANT;
  const parts: Part[] = [];
  for (const side of [-1, 1] as const) {
    const left = side < 0;
    const thigh = left ? bone.thighLeft : bone.thighRight;
    const shin = left ? bone.shinLeft : bone.shinRight;
    const upper = left ? bone.upperArmLeft : bone.upperArmRight;
    const fore = left ? bone.forearmLeft : bone.forearmRight;
    const legX = side * FIGURE_PIVOTS.hip.x;
    const armX = side * FIGURE_PIVOTS.shoulder.x;
    parts.push(
      { geometry: cylinder(0.088, 0.072, 0.44, legX, 0.71), bone: thigh, slot: legs },
      { geometry: cylinder(0.066, 0.054, 0.43, legX, 0.29), bone: shin, slot: legs },
      { geometry: box(0.11, 0.08, 0.25, legX, 0.04, -0.035), bone: shin, slot: shoes },
      { geometry: cylinder(0.058, 0.05, 0.31, armX, 1.3), bone: upper, slot: top },
      { geometry: cylinder(0.048, 0.04, 0.27, armX, 1.015), bone: fore, slot: top },
      {
        geometry: sphere(0.046, armX, 0.84, 0, new Vector3(0.8, 1.1, 0.9), 5, 4),
        bone: fore,
        slot: skin,
      },
    );
  }
  parts.push(
    { geometry: box(0.34, 0.17, 0.21, 0, 0.93, 0), bone: bone.torso, slot: legs },
    {
      geometry: cylinder(0.205, 0.165, 0.54, 0, 1.24, 0, 7, 0.62),
      bone: bone.torso,
      slot: top,
    },
    { geometry: cylinder(0.05, 0.056, 0.09, 0, 1.545), bone: bone.head, slot: skin },
    {
      geometry: sphere(0.108, 0, 1.655, 0, new Vector3(0.9, 1.06, 1)),
      bone: bone.head,
      slot: skin,
    },
    {
      geometry: sphere(0.116, 0, 1.672, 0.012, new Vector3(0.92, 1, 1.02), 7, 3, Math.PI / 2),
      bone: bone.head,
      slot: hair,
    },
    {
      geometry: box(0.2, 0.25, 0.07, 0, 1.56, 0.075),
      bone: bone.head,
      slot: hair,
      mask: variant.longHair,
    },
    {
      geometry: cylinder(0.118, 0.122, 0.055, 0, 1.745),
      bone: bone.head,
      slot: accent,
      mask: variant.cap,
    },
    {
      geometry: box(0.17, 0.016, 0.1, 0, 1.722, -0.12),
      bone: bone.head,
      slot: accent,
      mask: variant.cap,
    },
    {
      geometry: cylinder(0.175, 0.29, 0.44, 0, 0.7, 0, 8),
      bone: bone.torso,
      slot: legs,
      mask: variant.skirt,
    },
    {
      geometry: cylinder(0.2, 0.235, 0.42, 0, 0.8, 0, 7, 0.72),
      bone: bone.torso,
      slot: top,
      mask: variant.longCoat,
    },
    {
      geometry: box(0.085, 0.24, 0.27, 0.27, 0.93, 0),
      bone: bone.torso,
      slot: accent,
      mask: variant.shoulderBag,
    },
    {
      geometry: box(0.28, 0.34, 0.14, 0, 1.25, 0.175),
      bone: bone.torso,
      slot: accent,
      mask: variant.backpack,
    },
  );
  return parts;
}

/** Merges the figure into one non-indexed geometry with `aRig` (bone, slot, mask). */
export function createFigureGeometry(): BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const rig: number[] = [];
  for (const part of figureParts()) {
    const flat = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry;
    const position = flat.getAttribute("position");
    const normal = flat.getAttribute("normal");
    for (let index = 0; index < position.count; index += 1) {
      positions.push(position.getX(index), position.getY(index), position.getZ(index));
      normals.push(normal.getX(index), normal.getY(index), normal.getZ(index));
      rig.push(part.bone, part.slot, part.mask ?? 0);
    }
    if (flat !== part.geometry) flat.dispose();
    part.geometry.dispose();
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new Float32BufferAttribute(normals, 3));
  geometry.setAttribute("aRig", new Float32BufferAttribute(rig, 3));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

export const SKIN_TONES = [0xf1d2b6, 0xe0b48f, 0xc68d62, 0xa56a45, 0x7d4a2e, 0x5a3420] as const;
export const HAIR_COLOURS = [0x1d1612, 0x3b2a1e, 0x6b4a2b, 0xa47c48, 0xb9b3aa, 0x2a2a2e] as const;
export const ACCENT_COLOURS = [
  0x7a2e2a, 0x2f4f6f, 0x6d5a2b, 0x2e5d4b, 0x23252b, 0xb48a5a, 0x8a3b5c, 0xd8c7a5,
] as const;
export const TOP_COLOURS = [
  0x2f4858, 0x7a3b2e, 0xc9a227, 0x3c6e71, 0x8c5e58, 0xd9c5b2, 0x4c5b5e, 0xa44a3f, 0x5c6b73,
  0xe8e2d4, 0x1f2a36, 0x6f7f4f, 0xb5643c, 0x384b7a,
] as const;
export const LEG_COLOURS = [
  0x2b3242, 0x3a3a3c, 0x4a4236, 0x23262c, 0x58616e, 0x6b5a46, 0x1d2430, 0x7b6f5d,
] as const;

const SHADER_HEAD = /* glsl */ `
attribute vec3 aRig;
attribute vec4 aGait;
attribute vec4 aShape;
attribute vec3 aTop;
attribute vec3 aLegs;
attribute vec3 aLook;
uniform vec3 uSkin[${SKIN_TONES.length}];
uniform vec3 uHair[${HAIR_COLOURS.length}];
uniform vec3 uAccent[${ACCENT_COLOURS.length}];

vec3 pedRotX(vec3 v, float a) {
  float c = cos(a);
  float s = sin(a);
  return vec3(v.x, v.y * c - v.z * s, v.y * s + v.z * c);
}

void pedJoint(inout vec3 p, inout vec3 n, vec3 pivot, float angle) {
  p = pivot + pedRotX(p - pivot, angle);
  n = pedRotX(n, angle);
}

void pedPose(inout vec3 p, inout vec3 n) {
  int bone = int(aRig.x + 0.5);
  int mask = int(aRig.z + 0.5);
  int variant = int(aShape.z + 0.5);
  if (mask != 0 && (mask & variant) == 0) {
    p = vec3(0.0);
    return;
  }
  float phase = aGait.x;
  float amp = aGait.y;
  float run = aGait.z;
  float down = aGait.w;
  float s = sin(phase);
  float swing = s * (0.42 + 0.2 * run) * amp;
  float lift = max(0.0, cos(phase));
  float liftOther = max(0.0, -cos(phase));
  float kneeLeft = -amp * (0.1 + (0.55 + 0.5 * run) * lift);
  float kneeRight = -amp * (0.1 + (0.55 + 0.5 * run) * liftOther);
  float elbow = 0.22 + 0.12 * amp + 1.05 * run;

  if (bone == 2 || bone == 3) {
    if (bone == 3) pedJoint(p, n, vec3(-${FIGURE_PIVOTS.knee.x}, ${FIGURE_PIVOTS.knee.y}, 0.0), kneeLeft);
    pedJoint(p, n, vec3(-${FIGURE_PIVOTS.hip.x}, ${FIGURE_PIVOTS.hip.y}, 0.0), swing);
  } else if (bone == 4 || bone == 5) {
    if (bone == 5) pedJoint(p, n, vec3(${FIGURE_PIVOTS.knee.x}, ${FIGURE_PIVOTS.knee.y}, 0.0), kneeRight);
    pedJoint(p, n, vec3(${FIGURE_PIVOTS.hip.x}, ${FIGURE_PIVOTS.hip.y}, 0.0), -swing);
  } else if (bone == 6 || bone == 7) {
    if (bone == 7) pedJoint(p, n, vec3(-${FIGURE_PIVOTS.elbow.x}, ${FIGURE_PIVOTS.elbow.y}, 0.0), elbow);
    pedJoint(p, n, vec3(-${FIGURE_PIVOTS.shoulder.x}, ${FIGURE_PIVOTS.shoulder.y}, 0.0), -swing * 0.8);
  } else if (bone == 8 || bone == 9) {
    if (bone == 9) pedJoint(p, n, vec3(${FIGURE_PIVOTS.elbow.x}, ${FIGURE_PIVOTS.elbow.y}, 0.0), elbow);
    pedJoint(p, n, vec3(${FIGURE_PIVOTS.shoulder.x}, ${FIGURE_PIVOTS.shoulder.y}, 0.0), swing * 0.8);
  }
  bool upper = bone <= 1 || bone >= 6;
  if (upper) {
    float breathe = (1.0 - amp) * sin(phase) * 0.006;
    p.y += breathe * step(1.1, p.y);
    float lean = -(0.04 * amp + 0.2 * run);
    pedJoint(p, n, vec3(0.0, ${FIGURE_PIVOTS.pelvis.y}, 0.0), lean);
  }
  p.y += abs(cos(phase)) * (0.022 + 0.03 * run) * amp;
  p.x *= aShape.y;
  p.z *= mix(1.0, aShape.y, 0.6);
  if (down > 0.0) {
    float fall = down * 1.5707963 * aShape.w;
    pedJoint(p, n, vec3(0.0), fall);
    p.y += down * 0.11;
  }
  p *= aShape.x;
}
`;

const COLOR_CHUNK = /* glsl */ `
vColor = vec4( 1.0 );
{
  int slot = int(aRig.y + 0.5);
  vec3 tint = aTop;
  if (slot == 0) tint = uSkin[int(aLook.x + 0.5)];
  else if (slot == 2) tint = aLegs;
  else if (slot == 3) tint = uHair[int(aLook.y + 0.5)];
  else if (slot == 4) tint = vec3(0.16, 0.14, 0.13) + aLegs * 0.25;
  else if (slot == 5) tint = uAccent[int(aLook.z + 0.5)];
  vColor.rgb = tint;
}
`;

function colourArray(values: readonly number[]): Vector3[] {
  return values.map(
    (hex) => new Vector3(((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255),
  );
}

/** Lambert material with the gait pose and per-slot colours injected. */
export function createFigureMaterial(): MeshLambertMaterial {
  const material = new MeshLambertMaterial({ color: 0xffffff, vertexColors: true });
  material.name = "pedestrians:figure";
  const uniforms = {
    uSkin: { value: colourArray(SKIN_TONES) },
    uHair: { value: colourArray(HAIR_COLOURS) },
    uAccent: { value: colourArray(ACCENT_COLOURS) },
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${SHADER_HEAD}`)
      .replace(
        "#include <beginnormal_vertex>",
        "vec3 pedPosition = position;\nvec3 objectNormal = normal;\npedPose(pedPosition, objectNormal);\n#ifdef USE_TANGENT\nvec3 objectTangent = vec3( tangent.xyz );\n#endif",
      )
      .replace("#include <begin_vertex>", "vec3 transformed = pedPosition;")
      .replace("#include <color_vertex>", COLOR_CHUNK);
  };
  material.customProgramCacheKey = () => "lisboa-pedestrian-figure-v1";
  return material;
}

export interface FigureLook {
  readonly top: number;
  readonly legs: number;
  readonly skin: number;
  readonly hair: number;
  readonly accent: number;
  readonly variant: number;
  readonly height: number;
  readonly girth: number;
  /** Walk cycle length in metres. */
  readonly stride: number;
}

function hash(value: number): number {
  let x = value >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  return (x ^ (x >>> 16)) >>> 0;
}

/** Deterministic outfit, build and gait from an agent id hash. */
export function figureLook(seed: number): FigureLook {
  const pick = (salt: number, count: number) => hash(seed + salt * 0x9e3779b9) % count;
  const roll = (salt: number) => pick(salt, 1000) / 1000;
  let variant = 0;
  const skirt = roll(1) < 0.24;
  if (skirt) variant |= FIGURE_VARIANT.skirt;
  else if (roll(2) < 0.2) variant |= FIGURE_VARIANT.longCoat;
  if (roll(3) < (skirt ? 0.65 : 0.18)) variant |= FIGURE_VARIANT.longHair;
  if (roll(4) < 0.14) variant |= FIGURE_VARIANT.cap;
  const carry = roll(5);
  if (carry < 0.18) variant |= FIGURE_VARIANT.shoulderBag;
  else if (carry < 0.3) variant |= FIGURE_VARIANT.backpack;
  const elder = roll(6) < 0.12;
  const height = 0.9 + roll(7) * 0.16 - (skirt ? 0.03 : 0);
  return {
    top: pick(8, TOP_COLOURS.length),
    legs: pick(9, LEG_COLOURS.length),
    skin: pick(10, SKIN_TONES.length),
    hair: elder ? 4 : pick(11, HAIR_COLOURS.length - 1),
    accent: pick(12, ACCENT_COLOURS.length),
    variant,
    height,
    girth: 0.9 + roll(13) * 0.28,
    stride: (elder ? 1.05 : 1.3) * height + roll(14) * 0.12,
  };
}
