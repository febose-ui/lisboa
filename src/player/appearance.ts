import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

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

// Material buckets share one skinned mesh; vertex colours carry the tint, so
// each bucket only fixes how the surface responds to light.
type MaterialKey = "skin" | "cloth" | "denim" | "hair" | "leather" | "metal";
const MATERIAL_ORDER: readonly MaterialKey[] = [
  "skin",
  "cloth",
  "denim",
  "hair",
  "leather",
  "metal",
];

function createMaterial(key: MaterialKey): THREE.MeshStandardMaterial {
  const shared = { vertexColors: true } as const;
  switch (key) {
    case "skin":
      return new THREE.MeshStandardMaterial({ ...shared, roughness: 0.58, metalness: 0.02 });
    case "cloth":
      return new THREE.MeshStandardMaterial({ ...shared, roughness: 0.92, metalness: 0 });
    case "denim":
      return new THREE.MeshStandardMaterial({ ...shared, roughness: 0.96, metalness: 0 });
    case "hair":
      return new THREE.MeshStandardMaterial({ ...shared, roughness: 0.82, metalness: 0 });
    case "leather":
      return new THREE.MeshStandardMaterial({ ...shared, roughness: 0.62, metalness: 0.02 });
    case "metal":
      return new THREE.MeshStandardMaterial({ ...shared, roughness: 0.34, metalness: 0.85 });
  }
}

/** Deterministic hash noise in [0, 1): repeatable geometry for every run. */
function hashNoise(x: number, y: number, z: number): number {
  const n = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453;
  return n - Math.floor(n);
}

/** Two-octave value noise in [-1, 1] used for fabric and skin micro-variation. */
function softNoise(x: number, y: number, z: number): number {
  return (
    (hashNoise(x, y, z) - 0.5) * 1.2 +
    (hashNoise(x * 2.7 + 5.1, y * 2.7 + 1.7, z * 2.7 + 3.3) - 0.5) * 0.8
  );
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function gauss(distance: number, radius: number): number {
  return Math.exp(-(distance * distance) / (radius * radius));
}

type Ring = readonly [
  y: number,
  width: number,
  depth: number,
  z?: number,
  x?: number,
  power?: number,
];

/**
 * Vertical stack of superellipse cross-sections. `power` shapes the section:
 * 2 is elliptical, higher values flatten the front, back and sides towards a
 * rounded rectangle, which reads as tailored cloth rather than a tube.
 * Rings may drift in x/z so the silhouette can lean and asymmetric sections
 * are possible. Both ends are capped.
 */
export function sweep(rings: readonly Ring[], sides = 18): THREE.BufferGeometry {
  // Build from the bottom up even for limbs authored from shoulder/hip to tip.
  // Descending rings otherwise wind the whole surface inside out.
  if (rings[0]![0] > rings[rings.length - 1]![0]) rings = [...rings].reverse();
  const positions: number[] = [];
  for (const [y, width, depth, z = 0, x = 0, power = 2] of rings) {
    const exponent = 2 / power;
    for (let side = 0; side < sides; side++) {
      const angle = (side / sides) * Math.PI * 2;
      const c = Math.cos(angle);
      const s = Math.sin(angle);
      positions.push(
        x + width * Math.sign(c) * Math.pow(Math.abs(c), exponent),
        y,
        z + depth * Math.sign(s) * Math.pow(Math.abs(s), exponent),
      );
    }
  }
  const indices: number[] = [];
  for (let ring = 0; ring < rings.length - 1; ring++) {
    for (let side = 0; side < sides; side++) {
      const a = ring * sides + side;
      const b = ring * sides + ((side + 1) % sides);
      indices.push(a, a + sides, b, b, a + sides, b + sides);
    }
  }
  const top = (rings.length - 1) * sides;
  for (let side = 1; side < sides - 1; side++) {
    indices.push(0, side, side + 1, top, top + side + 1, top + side);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * Mutates vertex positions in local bone space with `shape` and recomputes
 * smooth normals. This is the sculpting hook: anatomical landmarks, cloth
 * folds and asymmetries are all painted on with falloff functions.
 */
function sculpt(
  geometry: THREE.BufferGeometry,
  shape: (x: number, y: number, z: number, out: THREE.Vector3) => void,
): THREE.BufferGeometry {
  const position = geometry.getAttribute("position");
  const out = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    shape(position.getX(i), position.getY(i), position.getZ(i), out);
    position.setXYZ(i, out.x, out.y, out.z);
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
  return geometry;
}

interface BendSpec {
  readonly bone: THREE.Bone;
  readonly jointY: number;
  readonly blend: number;
  /** Blend upward into the second bone instead of downward (neck, waist). */
  readonly flip?: boolean;
}

interface PieceOptions {
  readonly bend?: BendSpec;
  /** Extra per-vertex shade multiplier painted in local bone space. */
  readonly tone?: (x: number, y: number, z: number) => number;
  /** Amplitude of the deterministic fabric/skin shade noise. */
  readonly noise?: number;
}

export function createPlayerAppearance(group: THREE.Group, parts: PlayerBones) {
  group.updateMatrixWorld(true);
  const bones = [parts.hips, parts.torso, parts.head];
  for (const { shoulder, forearm } of parts.arms) bones.push(shoulder, forearm);
  for (const { thigh, shin, foot } of parts.legs) bones.push(thigh, shin, foot);
  const buckets = new Map<MaterialKey, THREE.BufferGeometry[]>();
  for (const key of MATERIAL_ORDER) buckets.set(key, []);
  let clothVertices = 0;
  const cloth: { index: number; shade: number }[] = [];
  const tint = new THREE.Color();

  function add(
    shape: THREE.BufferGeometry,
    bone: THREE.Bone,
    color: string,
    material: MaterialKey,
    options: PieceOptions = {},
  ) {
    shape.deleteAttribute("uv");
    const position = shape.getAttribute("position");
    const normals = shape.getAttribute("normal");
    const colors = new Float32Array(position.count * 3);
    const joints = new Uint16Array(position.count * 4);
    const weights = new Float32Array(position.count * 4);
    const primary = bones.indexOf(bone);
    const secondary = options.bend ? bones.indexOf(options.bend.bone) : primary;
    tint.set(color);
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i);
      const y = position.getY(i);
      const z = position.getZ(i);
      let shade = 0.965 + Math.max(-1, Math.min(1, normals.getY(i))) * 0.035;
      if (options.tone) shade *= options.tone(x, y, z);
      if (options.noise) shade *= 1 + softNoise(x * 34, y * 34, z * 34) * options.noise;
      if (color === JACKET) cloth.push({ index: clothVertices + i, shade });
      colors.set([tint.r * shade, tint.g * shade, tint.b * shade], i * 3);
      let weight = 0;
      if (options.bend) {
        const t = THREE.MathUtils.smoothstep(
          y,
          options.bend.jointY - options.bend.blend,
          options.bend.jointY + options.bend.blend,
        );
        weight = options.bend.flip ? t : 1 - t;
      }
      joints.set([primary, secondary, 0, 0], i * 4);
      weights.set([1 - weight, weight, 0, 0], i * 4);
    }
    // Keep facial landmarks and hair attached as the crown is shortened.
    if (bone === parts.head) shape.scale(1.05, 0.89, 1);
    shape.applyMatrix4(bone.matrixWorld);
    shape.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    shape.setAttribute("skinIndex", new THREE.BufferAttribute(joints, 4));
    shape.setAttribute("skinWeight", new THREE.BufferAttribute(weights, 4));
    if (material === "cloth") clothVertices += position.count;
    buckets.get(material)!.push(shape);
  }

  function oval(
    bone: THREE.Bone,
    color: string,
    material: MaterialKey,
    radii: [number, number, number],
    at: [number, number, number],
    options: PieceOptions = {},
    widthSegments = 12,
    heightSegments = 9,
  ) {
    add(
      new THREE.SphereGeometry(1, widthSegments, heightSegments).scale(...radii).translate(...at),
      bone,
      color,
      material,
      options,
    );
  }

  const { hips, torso, head } = parts;

  // ------------------------------------------------------------------
  // Pelvis and waistband: shaped seat, a real crotch inseam and a belt.
  // ------------------------------------------------------------------
  const pelvis = sweep(
    [
      [0.078, 0.148, 0.098, 0.004, 0, 2.3],
      [0.052, 0.156, 0.106, 0.006, 0, 2.3],
      [0.014, 0.16, 0.114, 0.01, 0, 2.25],
      [-0.03, 0.155, 0.117, 0.014, 0, 2.2],
      [-0.078, 0.144, 0.112, 0.012, 0, 2.15],
      [-0.124, 0.126, 0.102, 0.006, 0, 2.1],
      [-0.158, 0.104, 0.088, 0.0, 0, 2.05],
    ],
    22,
  );
  sculpt(pelvis, (x, y, z, out) => {
    // Buttocks: two rounded lobes low on the back half.
    const seat =
      gauss(Math.hypot(Math.abs(x) - 0.066, y + 0.072), 0.072) * smoothstep(0.02, 0.07, z);
    // Hip bones sit higher and wider than the seat.
    const hip = gauss(Math.hypot(Math.abs(x) - 0.14, y - 0.01), 0.06);
    // The inseam pulls the lower middle up between the legs, gently so the
    // leg tubes below never open a hole at the fork.
    const inseam = smoothstep(0.075, 0.0, Math.abs(x)) * smoothstep(-0.09, -0.16, y);
    out.set(x * (1 + hip * 0.05), y + inseam * 0.013, z + seat * 0.024 - inseam * 0.004);
  });
  add(pelvis, hips, DENIM, "denim", {
    noise: 0.05,
    tone: (x, y) => {
      // Crotch and the shadow under the waistband.
      const crotch = smoothstep(0.09, 0.0, Math.abs(x)) * smoothstep(-0.06, -0.16, y);
      const waist = smoothstep(0.055, 0.078, y);
      return (1 - crotch * 0.18) * (1 - waist * 0.12);
    },
  });
  // Crotch gusset: a filler deep in the fork, matching the denim, so the leg
  // tubes stay closed against the pelvis in every stride.
  oval(hips, DENIM, "denim", [0.042, 0.036, 0.04], [0, -0.105, 0.024], {
    tone: () => 0.9,
  });

  // Belt: a shallow band with a small bright buckle on the front centre.
  add(
    sweep(
      [
        [0.062, 0.153, 0.104, 0.004, 0, 2.4],
        [0.088, 0.152, 0.102, 0.004, 0, 2.4],
      ],
      22,
    ),
    hips,
    "#2e2620",
    "leather",
    { noise: 0.03 },
  );
  add(
    new THREE.BoxGeometry(0.036, 0.024, 0.008).translate(0, 0.075, -0.102),
    hips,
    "#8f8a7c",
    "metal",
  );

  // Back patch pockets with a stitch-shaded rim.
  for (const side of [-1, 1]) {
    const pocket = new THREE.BoxGeometry(0.104, 0.1, 0.016, 2, 2, 1);
    sculpt(pocket, (x, y, z, out) => {
      const round = Math.max(Math.abs(x) / 0.052, Math.abs(y) / 0.05);
      out.set(x, y, z - Math.max(0, round - 0.72) * 0.012);
    });
    pocket.rotateX(0.1);
    pocket.translate(side * 0.077, -0.045, 0.108);
    add(pocket, hips, "#384656", "denim", { noise: 0.05 });
  }

  // ------------------------------------------------------------------
  // Jacket: superellipse sections shaped into chest, waist and shoulders.
  // ------------------------------------------------------------------
  const jacketRings: Ring[] = [
    [-0.052, 0.172, 0.104, 0.002, 0, 2.5],
    [-0.02, 0.171, 0.105, 0.002, 0, 2.5],
    [0.02, 0.166, 0.102, 0.002, 0, 2.45],
    [0.07, 0.158, 0.099, 0.001, 0, 2.4],
    [0.12, 0.154, 0.098, 0, 0, 2.35],
    [0.17, 0.158, 0.102, -0.001, 0, 2.35],
    [0.22, 0.168, 0.109, -0.002, 0, 2.35],
    [0.27, 0.178, 0.115, -0.003, 0, 2.3],
    [0.32, 0.176, 0.116, -0.004, 0, 2.2],
    [0.37, 0.177, 0.117, -0.004, 0, 2.15],
    [0.42, 0.17, 0.112, -0.003, 0, 2.12],
    [0.46, 0.154, 0.102, -0.001, 0, 2.08],
    [0.49, 0.138, 0.089, 0.002, 0, 2.1],
    [0.515, 0.108, 0.072, 0.004, 0, 2.05],
    [0.53, 0.082, 0.058, 0.005, 0, 2],
  ];
  const jacket = sweep(jacketRings, 26);
  // The trapezius drop shared by the jacket and collar so both slope
  // together from the neck base towards the shoulder line.
  const trapeziusDrop = (x: number, y: number) =>
    smoothstep(0.04, 0.19, Math.abs(x)) * smoothstep(0.38, 0.53, y) * 0.066;
  sculpt(jacket, (x, y, z, out) => {
    let px = x;
    let py = y;
    let pz = z;
    py -= trapeziusDrop(x, y);
    // Pectorals: soft paired volume on the upper chest front.
    const pec = gauss(Math.hypot(Math.abs(x) - 0.068, (y - 0.365) * 1.5), 0.07);
    if (z < 0) pz -= pec * 0.012 * smoothstep(0, -0.08, z);
    // Latissimus width mid-back.
    const lat = gauss(Math.hypot(Math.abs(x) - 0.13, (y - 0.33) * 1.2), 0.07);
    if (z > 0) pz += lat * 0.008;
    // Soft cloth: fine horizontal fold compression around the waist.
    const fold = Math.sin(y * 55 + softNoise(x * 8, y * 8, z * 8) * 3) * 0.0016;
    const waistBand = smoothstep(0.05, 0.16, y) * (1 - smoothstep(0.3, 0.42, y));
    const radial = Math.hypot(x, z) || 1;
    px += (x / radial) * fold * waistBand;
    pz += (z / radial) * fold * waistBand;
    out.set(px, py, pz);
  });
  add(jacket, torso, JACKET, "cloth", {
    noise: 0.045,
    tone: (x, y, z) => {
      // Armpit shadow, hem shadow and a faint centre-back seam.
      const armpit =
        smoothstep(0.1, 0.19, Math.abs(x)) *
        smoothstep(0.34, 0.44, y) *
        (1 - smoothstep(0.44, 0.5, y));
      const underarm = armpit * smoothstep(0.02, 0.06, Math.abs(z)) * 0.0 + armpit * 0.14;
      const hem = smoothstep(0.02, -0.05, y) * 0.1;
      const backSeam = smoothstep(0.012, 0.0, Math.abs(x)) * smoothstep(0.06, 0.12, z) * 0.12;
      return 1 - underarm - hem - backSeam;
    },
  });

  // Ribbed hem band hugging the jacket bottom.
  add(
    sweep(
      [
        [-0.056, 0.169, 0.102, 0.002, 0, 2.5],
        [-0.028, 0.173, 0.105, 0.002, 0, 2.5],
        [-0.004, 0.169, 0.103, 0.002, 0, 2.45],
      ],
      26,
    ),
    torso,
    RIBBING,
    "cloth",
    {
      noise: 0.07,
      tone: (x, y) => 1 - smoothstep(-0.02, -0.056, y) * 0.16,
    },
  );

  // Zipper: cloth tape following the chest curve, metal teeth and a puller.
  const zipTape = sweep(
    [
      [-0.045, 0.009, 0.004, -0.105],
      [0.06, 0.009, 0.004, -0.103],
      [0.17, 0.0095, 0.004, -0.105],
      [0.28, 0.0095, 0.004, -0.117],
      [0.38, 0.009, 0.004, -0.121],
      [0.46, 0.0085, 0.004, -0.106],
    ],
    8,
  );
  add(zipTape.translate(0, 0, -0.006), torso, "#57524a", "cloth");
  const zipTeeth = sweep(
    [
      [-0.045, 0.0028, 0.003, -0.1065],
      [0.06, 0.0028, 0.003, -0.1045],
      [0.17, 0.003, 0.003, -0.1065],
      [0.28, 0.003, 0.003, -0.1185],
      [0.38, 0.0028, 0.003, -0.1225],
      [0.46, 0.0026, 0.003, -0.1075],
    ],
    6,
  );
  add(zipTeeth.translate(0, 0, -0.008), torso, "#a9a49a", "metal");
  add(
    new THREE.BoxGeometry(0.009, 0.026, 0.005).translate(0, 0.035, -0.11),
    torso,
    "#8f8a7c",
    "metal",
  );

  // Welt pockets: slanted slit openings low on the front.
  for (const side of [-1, 1]) {
    add(
      new THREE.BoxGeometry(0.088, 0.012, 0.01)
        .rotateZ(side * 0.38)
        .translate(side * 0.104, 0.035, -0.085),
      torso,
      RIBBING,
      "cloth",
    );
    // Pocket lip highlight strip just above the slit.
    add(
      new THREE.BoxGeometry(0.086, 0.006, 0.008)
        .rotateZ(side * 0.38)
        .translate(side * 0.106, 0.048, -0.088),
      torso,
      JACKET,
      "cloth",
      { noise: 0.05 },
    );
  }

  // Stand collar: a ribbed band hugging the neck base, sharing the jacket's
  // trapezius drop so it never floats free of the shoulders.
  const collar = sweep(
    [
      [0.468, 0.146, 0.109, 0.004, 0, 2.2],
      [0.512, 0.125, 0.094, 0.004, 0, 2.2],
      [0.545, 0.096, 0.078, 0.004, 0, 2.1],
    ],
    22,
  );
  sculpt(collar, (x, y, z, out) => {
    out.set(x, y - trapeziusDrop(x, y) * 0.9, z);
  });
  add(collar, torso, RIBBING, "cloth", {
    noise: 0.08,
    tone: (x, y, z) => 1 - (z > 0 ? 0.08 : 0),
  });

  // A sliver of t-shirt at the front of the collar opening.
  add(
    sweep(
      [
        [0.452, 0.068, 0.05, -0.01, 0, 2.1],
        [0.486, 0.074, 0.054, -0.008, 0, 2.1],
      ],
      18,
    ),
    torso,
    "#d8d2c4",
    "cloth",
    { noise: 0.02 },
  );

  // Neck: blends upwards into the head so turns twist the skin, not cloth.
  const neck = sweep(
    [
      [0.44, 0.068, 0.062, 0.004, 0, 2.1],
      [0.5, 0.058, 0.055, 0.002, 0, 2.05],
      [0.56, 0.052, 0.05, 0.001, 0, 2],
      [0.62, 0.05, 0.049, 0.002, 0, 2],
      [0.685, 0.048, 0.048, 0.004, 0, 2],
    ],
    16,
  );
  sculpt(neck, (x, y, z, out) => {
    // Trapezius wedge: the base spreads sideways and melts into the shoulders.
    const spread = smoothstep(0.54, 0.44, y);
    // Throat slightly forward, tilt back towards the skull.
    const lean = smoothstep(0.56, 0.68, y) * 0.006;
    out.set(x * (1 + spread * 1.05), y, z + spread * 0.012 - lean);
  });
  add(neck, torso, SKIN, "skin", {
    bend: { bone: head, jointY: 0.665, blend: 0.05, flip: true },
    noise: 0.03,
    tone: (x, y, z) => {
      const throat = smoothstep(0.5, 0.66, y) * smoothstep(0.0, -0.04, z) * 0.1;
      const jaw = smoothstep(0.6, 0.685, y) * 0.16;
      return 1 - throat - jaw;
    },
  });

  // Satchel: the strap is a swept band that hugs the chest and back
  // diagonally instead of a straight box floating over the curved torso.
  const strapFront = sweep(
    [
      [0.495, 0.0185, 0.0075, -0.055, 0.092, 2],
      [0.42, 0.0185, 0.0075, -0.111, 0.062, 2],
      [0.34, 0.0185, 0.0075, -0.124, 0.018, 2],
      [0.26, 0.0185, 0.0075, -0.114, -0.026, 2],
      [0.17, 0.0185, 0.0075, -0.104, -0.066, 2],
      [0.08, 0.0185, 0.0075, -0.095, -0.1, 2],
      [0.0, 0.0185, 0.0075, -0.082, -0.122, 2],
    ],
    8,
  );
  add(strapFront.translate(0, 0, -0.013), torso, "#5c4535", "leather", { noise: 0.04 });
  const strapBack = sweep(
    [
      [0.47, 0.0185, 0.0075, 0.068, 0.092, 2],
      [0.42, 0.0185, 0.0075, 0.1, 0.056, 2],
      [0.34, 0.0185, 0.0075, 0.114, 0.01, 2],
      [0.26, 0.0185, 0.0075, 0.112, -0.036, 2],
      [0.17, 0.0185, 0.0075, 0.104, -0.078, 2],
      [0.08, 0.0185, 0.0075, 0.094, -0.112, 2],
    ],
    8,
  );
  add(strapBack.translate(0, 0, 0.008), torso, "#5c4535", "leather", { noise: 0.04 });
  const satchel = sweep(
    [
      [-0.055, 0.092, 0.042],
      [-0.033, 0.108, 0.058],
      [0.1, 0.115, 0.062],
      [0.135, 0.1, 0.05],
    ],
    14,
  );
  sculpt(satchel, (x, y, z, out) => {
    // Rounded flap: pull the upper front down and outwards.
    const flap = smoothstep(0.02, 0.12, y) * smoothstep(0.0, -0.04, z);
    out.set(x, y - flap * 0.012, z - flap * 0.008);
  });
  satchel.rotateZ(-0.12);
  satchel.translate(-0.2, 0.005, 0.11);
  add(satchel, torso, "#775944", "leather", {
    noise: 0.05,
    tone: (x, y) => 1 - smoothstep(0.0, -0.06, y) * 0.12,
  });
  add(
    new THREE.BoxGeometry(0.026, 0.024, 0.008).translate(-0.196, 0.068, 0.168),
    torso,
    "#8f8a7c",
    "metal",
  );

  // ------------------------------------------------------------------
  // Head: sculpted skull with jaw, cheekbones, brow and eye sockets.
  // ------------------------------------------------------------------
  const skull = sweep(
    [
      [-0.118, 0.026, 0.03, -0.032, 0, 2],
      [-0.105, 0.044, 0.05, -0.028, 0, 2.1],
      [-0.088, 0.058, 0.064, -0.02, 0, 2.15],
      [-0.066, 0.067, 0.073, -0.013, 0, 2.2],
      [-0.044, 0.072, 0.079, -0.007, 0, 2.2],
      [-0.02, 0.075, 0.083, -0.003, 0, 2.2],
      [0.004, 0.076, 0.085, 0, 0, 2.2],
      [0.028, 0.075, 0.086, 0.002, 0, 2.2],
      [0.052, 0.072, 0.085, 0.004, 0, 2.15],
      [0.076, 0.066, 0.08, 0.006, 0, 2.1],
      [0.098, 0.056, 0.07, 0.006, 0, 2.05],
      [0.118, 0.042, 0.054, 0.005, 0, 2],
      [0.134, 0.026, 0.034, 0.003, 0, 2],
      [0.142, 0.012, 0.016, 0.001, 0, 2],
    ],
    26,
  );
  sculpt(skull, (x, y, z, out) => {
    let px = x;
    const py = y;
    let pz = z;
    const front = smoothstep(0.0, -0.05, z); // 1 on the face plane
    // Eye sockets: shallow paired indentations below the brow.
    for (const side of [-1, 1]) {
      const socket = gauss(Math.hypot(x - side * 0.035, (y - 0.006) * 1.25), 0.024);
      pz += socket * front * 0.0075;
      // Cheekbones catch light just below and outside the sockets.
      const cheek = gauss(Math.hypot(x - side * 0.052, (y + 0.028) * 1.4), 0.026);
      pz -= cheek * front * 0.004;
      px += cheek * side * 0.002;
    }
    // Brow ridge: a continuous shallow bar above the sockets.
    const brow = gauss((y - 0.022) * 1.8, 0.017) * smoothstep(0.085, 0.02, Math.abs(x));
    pz -= brow * front * 0.004;
    // Jaw taper: narrow the lower face in width, then a small chin knob.
    if (y < -0.02) {
      const taper = smoothstep(-0.02, -0.11, y);
      px *= 1 - taper * 0.09 * smoothstep(0.02, 0.06, Math.abs(x));
    }
    const chin = gauss(Math.hypot(x * 1.6, (y + 0.096) * 1.3), 0.026);
    pz -= chin * front * 0.007;
    // Mouth area: gentle mound for the lips, painted by tone later.
    const mouth = gauss(Math.hypot(x * 1.35, (y + 0.052) * 2.1), 0.026);
    pz -= mouth * front * 0.0035;
    // Flatten the sides of the cranium a touch; widen the back of the skull.
    px *= 1 - smoothstep(0.03, 0.09, y) * 0.03;
    if (z > 0.03 && y > -0.04 && y < 0.07) pz += 0.004 * gauss((y - 0.015) * 1.4, 0.05);
    // Under-jaw: pull the floor of the jaw back towards the neck.
    if (y < -0.085) pz += smoothstep(-0.085, -0.118, y) * front * 0.018;
    out.set(px, py, pz);
  });
  add(skull, head, SKIN, "skin", {
    noise: 0.025,
    tone: (x, y, z) => {
      let shade = 1;
      // Eye socket shadowing, temple shade and the lip tint band.
      for (const side of [-1, 1]) {
        shade -=
          gauss(Math.hypot(x - side * 0.035, (y - 0.004) * 1.3), 0.026) *
          smoothstep(0, -0.05, z) *
          0.14;
      }
      const lips =
        gauss(Math.hypot(x * 1.5, (y + 0.052) * 2.4), 0.024) * smoothstep(0.01, -0.04, z);
      shade -= lips * 0.1;
      const underJaw = smoothstep(-0.07, -0.115, y) * 0.2;
      const hairlineShade = smoothstep(0.05, 0.11, y) * 0.08;
      return shade - underJaw - hairlineShade;
    },
  });

  // Nose: a vertical wedge growing out of the face plane — narrow bridge,
  // rounded tip protruding well past the cheeks, nostril wings at the base.
  const nose = sweep(
    [
      [0.02, 0.009, 0.007, -0.084, 0, 2],
      [0.006, 0.0095, 0.009, -0.0885, 0, 2],
      [-0.008, 0.0105, 0.011, -0.0915, 0, 2],
      [-0.02, 0.0115, 0.012, -0.093, 0, 2.2],
      [-0.028, 0.015, 0.011, -0.0895, 0, 2.3],
      [-0.036, 0.0155, 0.008, -0.084, 0, 2.2],
      [-0.042, 0.011, 0.005, -0.081, 0, 2],
    ],
    14,
  );
  sculpt(nose, (x, y, z, out) => {
    // Nostril wings flare sideways at the base; the tip rounds forward.
    const wings = gauss((y + 0.032) * 2.2, 0.012) * smoothstep(0.004, 0.013, Math.abs(x));
    const tip = gauss(Math.hypot(x * 2.2, (y + 0.022) * 1.6), 0.013);
    out.set(x + Math.sign(x) * wings * 0.0035, y, z - tip * 0.004 + wings * 0.001);
  });
  add(nose, head, SKIN, "skin", {
    noise: 0.02,
    tone: (x, y) => 1 - smoothstep(-0.028, -0.042, y) * smoothstep(0.0, 0.01, Math.abs(x)) * 0.2,
  });

  // Lips: one shallow wide shell flush with the face — enough to catch a
  // warmer tone and a centre shadow line without reading as a prosthetic.
  const lips = new THREE.SphereGeometry(1, 14, 8);
  sculpt(lips, (x, y, z, out) => {
    // Two soft lobes below a flatter upper lip, widest across the mouth.
    const upper = y > 0 ? 0.32 : 0.5;
    const pinch = gauss(x * 3.2, 0.5) * 0.2; // narrow the middle slightly
    out.set(x * 0.0245, y * 0.0085 * upper * (1 - pinch * 0.4), z * 0.006);
  });
  lips.translate(0, -0.0525, -0.0845);
  add(lips, head, "#a96a52", "skin", {
    noise: 0.02,
    tone: (x, y) => 1 - smoothstep(0.0, -0.006, y + 0.0525) * 0.0 - (y < -0.053 ? 0.16 : 0.05),
  });

  // Ears: flattened shells pressed against the skull with a rim shade.
  for (const side of [-1, 1]) {
    const ear = new THREE.SphereGeometry(1, 12, 9);
    sculpt(ear, (x, y, z, out) => {
      // Curl the rim: outer edge folds forward, lobe softens the bottom.
      const rim = smoothstep(0.4, 0.95, Math.hypot(x * 1.4, z)) * Math.max(0, y);
      out.set(x * 0.011, y * 0.03, z * 0.021 - rim * 0.004);
    });
    ear.rotateY(side * 0.28);
    ear.rotateZ(side * -0.1);
    ear.translate(side * 0.0795, -0.004, 0.008);
    add(ear, head, SKIN, "skin", {
      noise: 0.02,
      tone: (x, y, z) => 1 - gauss(Math.hypot(y + 0.002, z - 0.008), 0.012) * 0.22,
    });
  }

  // Eyes: small wet spheres set into the sockets with a dark iris.
  for (const side of [-1, 1]) {
    oval(head, "#eadfcd", "skin", [0.0148, 0.0067, 0.0052], [side * 0.032, 0.0045, -0.076]);
    oval(head, "#3a2718", "skin", [0.007, 0.0072, 0.0032], [side * 0.032, 0.004, -0.079]);
    oval(head, "#11100e", "skin", [0.0031, 0.0032, 0.0018], [side * 0.032, 0.004, -0.081]);
    oval(head, "#fff9ea", "skin", [0.0015, 0.0015, 0.0008], [side * 0.0298, 0.0062, -0.0824]);
    // Upper eyelid: a thin skin shell overlapping the eyeball top.
    const lid = new THREE.SphereGeometry(1, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.42);
    lid.scale(0.0165, 0.009, 0.0095);
    lid.rotateX(-0.5);
    lid.translate(side * 0.032, 0.0085, -0.074);
    add(lid, head, SKIN, "skin", { noise: 0.02 });
    // Brow: a narrow tapered tuft following the brow ridge.
    const browTuft = sweep(
      [
        [-0.011, 0.0028, 0.0028],
        [-0.004, 0.004, 0.0032],
        [0.005, 0.0042, 0.003],
        [0.012, 0.0024, 0.0024],
      ],
      6,
    );
    sculpt(browTuft, (x, y, z, out) => out.set(x, y + x * x * 8, z));
    browTuft.rotateZ(Math.PI / 2 + side * 0.16);
    browTuft.rotateY(side * 0.35);
    browTuft.translate(side * 0.032, 0.024, -0.0806);
    add(browTuft, head, "#241c15", "hair", { noise: 0.1 });
  }

  // ------------------------------------------------------------------
  // Hair: a scalp shell with a shaped hairline, volume and strand noise.
  // ------------------------------------------------------------------
  const hairGeo = new THREE.SphereGeometry(1, 30, 20);
  sculpt(hairGeo, (x, y, z, out) => {
    // Start from an ellipsoid hugging the cranium, centred high and back.
    let px = x * 0.084;
    let py = y * 0.104 + 0.048;
    let pz = z * 0.0895 + 0.006;
    const azimuth = Math.atan2(z, x); // 0 = +X side, ±PI = -X, front is -Z
    // Hairline height by direction: high on the forehead, low at the nape,
    // intermediate over the ears. Front is azimuth -PI/2 (z negative).
    const frontness = Math.max(0, -Math.sin(azimuth));
    const backness = Math.max(0, Math.sin(azimuth));
    const hairline =
      0.062 * frontness - 0.052 * backness + 0.01 * (1 - Math.abs(Math.sin(azimuth)));
    // Sink everything below the hairline inside the skull so it disappears.
    if (py < hairline) {
      const sink = smoothstep(hairline, hairline - 0.035, py);
      px *= 1 - sink * 0.32;
      py = py * (1 - sink * 0.25) - sink * 0.02;
      pz *= 1 - sink * 0.3;
    }
    // Volume: lift the crown and add a slight sweep backwards.
    const crown = smoothstep(0.04, 0.12, py);
    py += crown * 0.007;
    pz += crown * 0.004;
    // Strand clumping: low-frequency radial noise plus a fine grain.
    const radial = Math.hypot(px, pz) || 1;
    const clump =
      softNoise(Math.atan2(pz, px) * 3.1, py * 16, 1.7) * 0.0032 +
      softNoise(px * 90, py * 90, pz * 90) * 0.0012;
    px += (px / radial) * clump;
    pz += (pz / radial) * clump;
    py += clump * 0.5;
    out.set(px, py, pz);
  });
  add(hairGeo, head, HAIR, "hair", {
    noise: 0.09,
    tone: (x, y, z) => {
      // Darker towards the nape and above the ears, lighter on top.
      const topLight = smoothstep(0.05, 0.13, y) * 0.14;
      const nape = smoothstep(0.0, -0.04, y) * smoothstep(0.0, 0.05, z) * 0.18;
      return 1 + topLight - nape;
    },
  });

  // ------------------------------------------------------------------
  // Arms: deltoid cap, sleeve tapering to a ribbed cuff, proper hands.
  // ------------------------------------------------------------------
  for (const { shoulder, forearm } of parts.arms) {
    const side = Math.sign(shoulder.position.x) || 1;
    // The top rings dome inwards so the deltoid reads as a rounded cap
    // instead of a flat-topped slab; maximum width sits mid-deltoid.
    const sleeve = sweep(
      [
        [0.041, 0.049, 0.045, 0, side * -0.068, 2],
        [0.021, 0.061, 0.058, 0, side * -0.042, 2.1],
        [0.0, 0.056, 0.059, 0, side * -0.014, 2.15],
        [-0.04, 0.055, 0.058, 0, side * -0.007, 2.15],
        [-0.09, 0.045, 0.052, 0, side * 0.005, 2.1],
        [-0.14, 0.046, 0.052, 0, side * 0.003, 2.1],
        [-0.19, 0.044, 0.048, 0, 0, 2.05],
        [-0.24, 0.0445, 0.046, 0, 0, 2.05],
        [-0.27, 0.044, 0.045, 0, 0, 2],
        [-0.3, 0.0465, 0.047, 0, 0, 2],
        [-0.34, 0.049, 0.048, 0, 0, 2],
        [-0.39, 0.044, 0.043, 0, 0, 2],
        [-0.44, 0.039, 0.038, 0, 0, 2],
        [-0.485, 0.036, 0.035, 0, 0, 2],
      ],
      20,
    );
    sculpt(sleeve, (x, y, z, out) => {
      let px = x;
      const py = y;
      let pz = z;
      // Biceps/triceps: the upper arm is deeper than it is wide.
      const upperArm = smoothstep(-0.05, -0.12, y) * (1 - smoothstep(-0.2, -0.27, y));
      pz += z * upperArm * 0.08;
      // Elbow wrinkles: compressed folds around the joint.
      const elbow = gauss((y + 0.27) * 2.4, 0.1);
      const angle = Math.atan2(z, x);
      const wrinkle = Math.sin(angle * 3 + y * 40) * 0.0022 * elbow;
      const radial = Math.hypot(x, z) || 1;
      px += (x / radial) * wrinkle;
      pz += (z / radial) * wrinkle;
      out.set(px, py, pz);
    });
    add(sleeve, shoulder, JACKET, "cloth", {
      bend: { bone: forearm, jointY: forearm.position.y, blend: 0.075 },
      noise: 0.045,
      tone: (x, y, z) => {
        const inner = smoothstep(0.0, -0.04, x * side) * smoothstep(-0.05, -0.2, y) * 0.12;
        const elbowShade = gauss((y + 0.27) * 2.5, 0.09) * smoothstep(0.0, 0.03, z) * 0.1;
        return 1 - inner - elbowShade;
      },
    });

    // Ribbed cuff on the forearm so the bend never opens the sleeve end.
    add(
      sweep(
        [
          [-0.245, 0.041, 0.041, 0, 0, 2.1],
          [-0.225, 0.044, 0.044, 0, 0, 2.1],
          [-0.205, 0.042, 0.042, 0, 0, 2.1],
        ],
        16,
      ),
      forearm,
      RIBBING,
      "cloth",
      { noise: 0.08 },
    );

    // Hand: palm, four fingers held together in a relaxed curl and a thumb.
    // Palm width runs along z (the palm faces the thigh), thickness along x.
    oval(forearm, SKIN, "skin", [0.023, 0.048, 0.029], [0, -0.259, 0]);
    const palm = new THREE.SphereGeometry(1, 14, 12);
    sculpt(palm, (x, y, z, out) => {
      // An ellipsoid squared into a palm: longer than wide, thicker at the
      // wrist heel, narrowing towards the knuckles.
      let px = x * 0.0165;
      const py = y * 0.049;
      let pz = z * 0.04;
      const along = y; // -1 finger end .. +1 wrist end
      // Knuckle end slightly wider than the finger root, wrist narrower.
      pz *= 1 + along * 0.1;
      // Heel of the hand: a soft swelling towards the wrist on the palm side.
      const heel = gauss(Math.hypot((along - 0.55) * 1.4, z * 1.1), 0.55);
      px -= heel * 0.004 * side;
      // Flatten the palm plane a little, round the back of the hand.
      if (x * side < 0) px *= 0.82;
      out.set(px, py, pz);
    });
    palm.translate(0, -0.312, 0.002);
    add(palm, forearm, SKIN, "skin", {
      noise: 0.03,
      tone: (x, y) => 1 - smoothstep(-0.32, -0.36, y) * 0.05,
    });
    // Fingers: capsules stepped in length, clustered close and curled forwards
    // into the relaxed soft-fist silhouette.
    const fingerLengths = [0.044, 0.05, 0.046, 0.035];
    const fingerZ = [-0.024, -0.0085, 0.007, 0.0215];
    for (let finger = 0; finger < 4; finger++) {
      const length = fingerLengths[finger]!;
      const fingerGeo = new THREE.CapsuleGeometry(0.0076, length, 3, 8);
      sculpt(fingerGeo, (x, y, z, out) => {
        const tipTaper = 1 - smoothstep(0.0, -length / 2 - 0.008, y) * 0.3;
        out.set(x * tipTaper, y, z * tipTaper);
      });
      const curl = 0.42 + finger * 0.05;
      fingerGeo.rotateX(curl);
      fingerGeo.translate(
        -0.0015 * side,
        -0.356 - length * 0.19,
        fingerZ[finger]! - Math.sin(curl) * length * 0.36,
      );
      add(fingerGeo, forearm, SKIN, "skin", { noise: 0.03 });
    }
    // Thumb: shorter, thicker, resting against the palm front edge.
    const thumb = new THREE.CapsuleGeometry(0.0088, 0.032, 3, 8);
    thumb.rotateX(0.55);
    thumb.rotateZ(side * 0.5);
    thumb.translate(side * -0.013, -0.318, -0.026);
    add(thumb, forearm, SKIN, "skin", { noise: 0.03 });
  }

  // ------------------------------------------------------------------
  // Legs: shaped thighs and calves in denim, ending in a slight hem break.
  // ------------------------------------------------------------------
  for (const { thigh, shin, foot } of parts.legs) {
    const legSide = Math.sign(thigh.position.x) || 1;
    const leg = sweep(
      [
        [0.045, 0.089, 0.089, 0.004, -legSide * 0.007, 2.2],
        [-0.03, 0.088, 0.085, 0.004, -legSide * 0.008, 2.2],
        [-0.11, 0.084, 0.079, 0.002, -legSide * 0.007, 2.2],
        [-0.19, 0.079, 0.073, 0, -legSide * 0.005, 2.2],
        [-0.27, 0.073, 0.067, 0, -legSide * 0.002, 2.15],
        [-0.35, 0.065, 0.06, 0, 0, 2.1],
        [-0.42, 0.06, 0.055, 0, 0, 2.1],
        [-0.49, 0.062, 0.057, 0.004, 0, 2.1],
        [-0.57, 0.065, 0.059, 0.008, 0, 2.1],
        [-0.65, 0.06, 0.054, 0.006, 0, 2.1],
        [-0.72, 0.052, 0.047, 0.003, 0, 2.1],
        [-0.78, 0.047, 0.043, 0.001, 0, 2.1],
        [-0.83, 0.052, 0.047, 0, 0, 2.15],
      ],
      20,
    );
    sculpt(leg, (x, y, z, out) => {
      let px = x;
      const py = y;
      let pz = z;
      // Calf muscle sits high and towards the back.
      const calf = gauss((y + 0.58) * 1.9, 0.09) * smoothstep(0.0, 0.04, z);
      pz += calf * 0.01;
      // Quadriceps fullness on the front of the thigh.
      const quad = gauss((y + 0.18) * 1.5, 0.1) * smoothstep(0.0, -0.04, z);
      pz -= quad * 0.006;
      // Back-of-knee crease shading is painted; here a small tendon pinch.
      const kneeBack = gauss((y + 0.45) * 3, 0.05) * smoothstep(0.0, 0.03, z);
      pz += kneeBack * 0.004;
      // Hem break: slight horizontal fold compression above the shoe.
      const hemZone = smoothstep(-0.72, -0.8, y);
      const angle = Math.atan2(z, x);
      const fold = Math.sin(angle * 4 + 0.8) * 0.002 * hemZone;
      const radial = Math.hypot(x, z) || 1;
      px += (x / radial) * fold;
      pz += (z / radial) * fold;
      out.set(px, py, pz);
    });
    add(leg, thigh, DENIM, "denim", {
      bend: { bone: shin, jointY: shin.position.y, blend: 0.11 },
      noise: 0.05,
      tone: (x, y, z) => {
        // Inner-thigh contact shadow, knee crease and seat-of-pants shading.
        const innerThigh = smoothstep(0.03, 0.0, Math.abs(z)) * 0;
        const inseamShade =
          smoothstep(0.0, -0.05, x * Math.sign(thigh.position.x) * -1) *
          smoothstep(-0.02, -0.14, y) *
          (1 - smoothstep(-0.2, -0.32, y)) *
          0.14;
        const kneeShade = gauss((y + 0.45) * 2.6, 0.06) * smoothstep(0.0, 0.03, z) * 0.12;
        const hemShade = smoothstep(-0.74, -0.83, y) * 0.1;
        return 1 - inseamShade - kneeShade - hemShade - innerThigh;
      },
    });

    // --------------------------------------------------------------
    // Sneaker: sculpted sole touching the ground, padded upper, laces.
    // --------------------------------------------------------------
    const sole = new THREE.BoxGeometry(0.082, 0.028, 0.252, 4, 2, 10);
    sculpt(sole, (x, y, z, out) => {
      // Narrower heel, widest at the ball, toe spring lifting the front tip
      // and a slight lengthwise arch curve under the midfoot.
      const heelness = smoothstep(0.02, 0.1, z);
      const ballness = gauss(z + 0.062, 0.05);
      const toeCap = smoothstep(-0.085, -0.126, z);
      const width = 1 - heelness * 0.18 + ballness * 0.08 - toeCap * 0.3;
      const spring = toeCap * toeCap * 0.02 + smoothstep(0.095, 0.126, z) * 0.005;
      const arch = gauss(z - 0.02, 0.045) * 0.006 * smoothstep(0.02, 0.04, Math.abs(x));
      out.set(x * width, y + spring + (y < 0 ? arch : 0), z);
    });
    sole.translate(0, -0.0555, -0.048);
    add(sole, foot, "#c9c4b6", "denim", {
      noise: 0.02,
      tone: (x, y) => (1 - smoothstep(-0.05, -0.07, y) * 0.24) * 0.93,
    });

    // Upper: cross-sections along the foot length, rotated to lie horizontal.
    // Toe tip low and narrow, ball wide, instep rising to the padded ankle
    // collar, heel rounded off at the back.
    const upper = sweep(
      [
        [-0.145, 0.026, 0.016, 0, 0, 2.2],
        [-0.125, 0.037, 0.024, 0, 0, 2.3],
        [-0.095, 0.044, 0.03, 0, 0, 2.3],
        [-0.06, 0.0465, 0.036, 0, 0, 2.3],
        [-0.025, 0.044, 0.044, 0, 0, 2.25],
        [0.01, 0.04, 0.05, 0, 0, 2.2],
        [0.042, 0.0375, 0.054, 0, 0, 2.15],
        [0.07, 0.036, 0.052, 0, 0, 2.1],
        [0.092, 0.033, 0.042, 0, 0, 2.1],
        [0.104, 0.026, 0.03, 0, 0, 2],
      ],
      18,
    );
    // Stand the sweep on end: ring axis becomes the foot length axis, section
    // width stays across the foot, section depth becomes height.
    upper.rotateX(Math.PI / 2);
    upper.translate(0, -0.007, -0.028);
    add(upper, foot, "#b8b2a4", "leather", {
      noise: 0.05,
      tone: (x, y, z) => {
        const toeShade = smoothstep(-0.1, -0.16, z) * 0.1;
        const collarShade = smoothstep(0.03, 0.045, y) * 0.12;
        const soleLine = smoothstep(-0.028, -0.042, y) * 0.1;
        return 1 - toeShade - collarShade - soleLine;
      },
    });

    // Lace panel and three lace bars across the instep.
    add(
      new THREE.BoxGeometry(0.036, 0.007, 0.088).rotateX(-0.34).translate(0, 0.024, -0.048),
      foot,
      "#a39c8d",
      "leather",
      { noise: 0.04 },
    );
    for (let lace = 0; lace < 3; lace++) {
      add(
        new THREE.BoxGeometry(0.03, 0.0038, 0.008)
          .rotateX(-0.34)
          .translate(0, 0.011 + lace * 0.0115, -0.077 + lace * 0.018),
        foot,
        "#e6e1d4",
        "cloth",
      );
    }
    // Heel counter cupping the back of the shoe.
    add(
      new THREE.BoxGeometry(0.062, 0.045, 0.012).rotateX(0.14).translate(0, -0.014, 0.066),
      foot,
      "#a8a191",
      "leather",
      { noise: 0.04 },
    );
  }

  // ------------------------------------------------------------------
  // Merge per material, then into one grouped skinned mesh.
  // ------------------------------------------------------------------
  const mergedBuckets: THREE.BufferGeometry[] = [];
  const materials: THREE.MeshStandardMaterial[] = [];
  let offset = 0;
  let clothStart = 0;
  for (const key of MATERIAL_ORDER) {
    const pieces = buckets.get(key)!;
    if (!pieces.length) continue;
    const merged = pieces.length === 1 ? pieces[0]! : mergeGeometries(pieces);
    for (const piece of pieces) if (piece !== merged) piece.dispose();
    // The final merge groups pieces by material, not by authoring order.
    if (key === "cloth") clothStart = offset;
    offset += merged.getAttribute("position").count;
    mergedBuckets.push(merged);
    materials.push(createMaterial(key));
  }
  const geometry = mergeGeometries(mergedBuckets, true);
  for (const piece of mergedBuckets) piece.dispose();
  const mesh = new THREE.SkinnedMesh(geometry, materials);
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
        colours.setXYZ(clothStart + index, tint.r * shade, tint.g * shade, tint.b * shade);
      colours.needsUpdate = true;
    },
    dispose() {
      geometry.dispose();
      for (const material of materials) material.dispose();
      mesh.skeleton.dispose();
    },
  };
}
