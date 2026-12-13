import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

import { AtlasSlot, atlasUv } from "./tree-atlas";
import type { TreeSpecies } from "./vegetation";

/**
 * Original procedural Lisbon trees.
 *
 * Every species grows a small woody skeleton first: a tapered multi-segment
 * trunk with a root flare, staggered scaffold branches that arc outward in two
 * segments, and (at full detail) thin twigs. Foliage clumps sit on the branch
 * and twig tips, so the canopy is always carried by visible wood instead of
 * floating above a pole. Clumps are foliage anchors, not geometry: each is
 * dressed with alpha-cut spray cards (leaves, needles, fronds or blossom from
 * tree-atlas.ts), so sky shows through the crown. Card normals blend toward
 * the crown ellipsoid and colours carry a baked crown occlusion, so the canopy
 * shades as one volume with a darker heart. The same generator runs at three
 * detail levels with the same crown volume, so distance switches do not pop.
 */

type V3 = readonly [x: number, y: number, z: number];

export interface TreeBranch {
  /** Polyline from the attachment point to the tip; consecutive points share ends. */
  readonly points: readonly V3[];
  /** Stem radius at each point, tapering toward the tip. */
  readonly radii: readonly number[];
  /** 0 trunk, 1 scaffold branch, 2 twig. */
  readonly depth: number;
}

export interface TreeClump {
  readonly centre: V3;
  readonly radii: V3;
  readonly seed: number;
  /** Structural clumps survive into lower detail levels; filler does not. */
  readonly major: boolean;
}

export interface TreeSkeleton {
  readonly branches: readonly TreeBranch[];
  readonly clumps: readonly TreeClump[];
}

interface SpeciesModel {
  readonly bark: string;
  readonly foliage: readonly string[];
  readonly trunkRadius: number;
  /** Total height of the trunk leader in metres before the crown continues. */
  readonly trunkHeight: number;
  /** Fraction of the trunk kept free of scaffold branches. */
  readonly bareTrunk: number;
  /** Scaffold branches along the upper trunk. */
  readonly scaffolds: number;
  /** Horizontal reach of scaffold branches in metres. */
  readonly spread: number;
  /** Upward pitch of scaffold branches, radians from horizontal. */
  readonly pitch: readonly [min: number, max: number];
  /** Twig count per scaffold at full detail. */
  readonly twigs: number;
  /** Canopy clump sizing: base radius and per-species flattening. */
  readonly clump: readonly [min: number, max: number];
  readonly flatten: number;
  /** Extra filler clumps inside the crown volume at full detail. */
  readonly filler: number;
  /** Crown centre height as a fraction of trunk height. */
  readonly crownTop: number;
  readonly seed: number;
}

const MODELS: Record<TreeSpecies, SpeciesModel> = {
  // Pinus pinea: tall sinuous trunk, then a broad flat umbrella of separated pads.
  "stone-pine": {
    bark: "#7d5f4a",
    foliage: ["#5f7350", "#687d58", "#55694a", "#71835e"],
    trunkRadius: 0.34,
    trunkHeight: 8.6,
    bareTrunk: 0.66,
    scaffolds: 5,
    spread: 3.6,
    pitch: [0.22, 0.62],
    twigs: 2,
    clump: [1.05, 1.85],
    flatten: 0.42,
    filler: 5,
    crownTop: 1.08,
    seed: 101,
  },
  // Eucalyptus globulus: tall straight leader, narrow open crown of hanging foliage.
  eucalyptus: {
    bark: "#a99c8b",
    foliage: ["#718a72", "#687f68", "#7c957b", "#5e7462"],
    trunkRadius: 0.25,
    trunkHeight: 11.4,
    bareTrunk: 0.48,
    scaffolds: 6,
    spread: 1.9,
    pitch: [0.5, 1.05],
    twigs: 2,
    clump: [0.55, 0.95],
    flatten: 1.18,
    filler: 4,
    crownTop: 1.02,
    seed: 202,
  },
  // Generic street broadleaf (plane/hackberry-like): low fork, rounded crown.
  broadleaf: {
    bark: "#7d7060",
    foliage: ["#687a50", "#768858", "#5d704a", "#829164"],
    trunkRadius: 0.23,
    trunkHeight: 5.7,
    bareTrunk: 0.42,
    scaffolds: 5,
    spread: 2.55,
    pitch: [0.42, 0.95],
    twigs: 3,
    clump: [0.95, 1.5],
    flatten: 0.68,
    filler: 7,
    crownTop: 1.04,
    seed: 303,
  },
  // Jacaranda mimosifolia: wide spreading dome, lilac blossom in the outer canopy.
  jacaranda: {
    bark: "#7e7060",
    foliage: ["#728b55", "#7f985e", "#667f4d", "#9184bd", "#a091c9"],
    trunkRadius: 0.24,
    trunkHeight: 6.2,
    bareTrunk: 0.4,
    scaffolds: 6,
    spread: 3.2,
    pitch: [0.3, 0.78],
    twigs: 2,
    clump: [0.9, 1.55],
    flatten: 0.62,
    filler: 5,
    crownTop: 1.03,
    seed: 404,
  },
};

/** Small deterministic PRNG for one species' geometry. */
function rng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function lerp3(a: V3, b: V3, t: number): V3 {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/**
 * Grow the woody skeleton and place foliage clumps on the branch tips.
 * Deterministic per species: the geometry is shared by every instance,
 * and per-instance variety comes from the instance transforms instead.
 */
export function treeSkeleton(species: TreeSpecies, lod: 0 | 1 | 2): TreeSkeleton {
  const model = MODELS[species];
  const random = rng(model.seed);
  const branches: TreeBranch[] = [];
  const clumps: TreeClump[] = [];
  const detail = lod === 0 ? 1 : lod === 1 ? 0.6 : 0.34;

  // Trunk: a root flare, then three tapering segments with a slight organic
  // wander so the stem never reads as a machined pole.
  const wanderX = (random() - 0.5) * 0.6;
  const wanderZ = (random() - 0.5) * 0.6;
  const h = model.trunkHeight;
  const r = model.trunkRadius;
  const baseY = -0.32;
  const trunkPoints: V3[] = [
    [0, baseY, 0],
    [wanderX * 0.16, h * 0.24, wanderZ * 0.16],
    [wanderX * 0.55, h * 0.55, wanderZ * 0.55],
    [wanderX * 0.86 + (random() - 0.5) * 0.3, h * 0.82, wanderZ * 0.86 + (random() - 0.5) * 0.3],
    [wanderX + (random() - 0.5) * 0.34, h, wanderZ + (random() - 0.5) * 0.34],
  ];
  const trunkRadii = [r * 1.38, r * 0.92, r * 0.66, r * 0.46, r * 0.3];
  branches.push({ points: trunkPoints, radii: trunkRadii, depth: 0 });
  const trunkTop = trunkPoints[trunkPoints.length - 1]!;

  // Scaffold branches: staggered along the free upper trunk, golden-angle
  // azimuths so they never pair into a symmetrical candelabra.
  const scaffoldCount = Math.max(2, Math.round(model.scaffolds * (lod === 2 ? 0.6 : 1)));
  const bareTo = h * model.bareTrunk;
  const tips: V3[] = [];
  const minorTips = new Set<V3>();
  const golden = random() * Math.PI * 2;
  for (let i = 0; i < scaffoldCount; i++) {
    // Attachment height staggers between the bare line and the leader top.
    const t = scaffoldCount === 1 ? 1 : 0.28 + (0.72 * i) / (scaffoldCount - 1);
    const attachY = bareTo + (h - bareTo) * t;
    // Find the trunk point at this height by walking the polyline.
    let attach: V3 = trunkTop;
    for (let s = 0; s < trunkPoints.length - 1; s++) {
      const a = trunkPoints[s]!,
        b = trunkPoints[s + 1]!;
      if (attachY >= a[1] && attachY <= b[1]) {
        attach = lerp3(a, b, (attachY - a[1]) / Math.max(1e-6, b[1] - a[1]));
        break;
      }
    }
    const azimuth = golden + i * 2.39996 + (random() - 0.5) * 0.5;
    const pitch = model.pitch[0] + random() * (model.pitch[1] - model.pitch[0]);
    const reach = model.spread * (0.62 + random() * 0.55) * (lod === 2 ? 0.94 : 1);
    const rise = Math.sin(pitch);
    const out = Math.cos(pitch);
    const dirX = Math.cos(azimuth),
      dirZ = Math.sin(azimuth);
    // Two segments: the first climbs steeply, the second reaches outward and
    // levels off, giving the elbowed arc real scaffold branches have.
    const parentRadius =
      trunkRadii[Math.min(s3index(attachY, h), trunkRadii.length - 1)] ?? r * 0.4;
    const startRadius = Math.min(parentRadius * 0.85, r * 0.42);
    const mid: V3 = [
      attach[0] + dirX * reach * 0.34 * out,
      attach[1] + reach * 0.52 * rise,
      attach[2] + dirZ * reach * 0.34 * out,
    ];
    const tip: V3 = [
      attach[0] + dirX * reach * out + (random() - 0.5) * 0.5,
      attach[1] + reach * rise * (0.78 + random() * 0.3) + reach * 0.08,
      attach[2] + dirZ * reach * out + (random() - 0.5) * 0.5,
    ];
    branches.push({
      points: [attach, mid, tip],
      radii: [startRadius, startRadius * 0.58, startRadius * 0.3],
      depth: 1,
    });
    tips.push(tip);

    // Twigs fork off the outer half of the scaffold and carry their own clumps.
    const twigCount = lod === 0 ? model.twigs : lod === 1 ? 1 : 0;
    for (let tw = 0; tw < twigCount; tw++) {
      const from = lerp3(mid, tip, 0.45 + random() * 0.4);
      const side = random() < 0.5 ? -1 : 1;
      const twigAzimuth = azimuth + side * (0.5 + random() * 0.7);
      const length = reach * (0.24 + random() * 0.2);
      const twigTip: V3 = [
        from[0] + Math.cos(twigAzimuth) * length * 0.8,
        from[1] + length * (0.35 + random() * 0.45),
        from[2] + Math.sin(twigAzimuth) * length * 0.8,
      ];
      branches.push({
        points: [from, twigTip],
        radii: [startRadius * 0.32, startRadius * 0.14],
        depth: 2,
      });
      tips.push(twigTip);
      minorTips.add(twigTip);
    }
  }

  function s3index(y: number, height: number): number {
    return Math.max(0, Math.min(3, Math.floor((y / height) * 4)));
  }

  // Foliage clumps sit on the woody tips. Their shapes follow the species:
  // pines flatten into wide pads, eucalyptus hangs in elongated vertical
  // clusters, broadleaf and jacaranda round out.
  const clumpScale = lod === 0 ? 1 : lod === 1 ? 1.28 : 1.55;
  tips.forEach((tip, i) => {
    const minor = minorTips.has(tip);
    const size =
      (model.clump[0] + random() * (model.clump[1] - model.clump[0])) *
      clumpScale *
      (1.14 - (i % 3) * 0.09) *
      (minor ? 0.62 : 1);
    const seed = model.seed * 7 + i * 13;
    clumps.push({
      centre: [
        tip[0] + (random() - 0.5) * 0.6,
        tip[1] + size * 0.12,
        tip[2] + (random() - 0.5) * 0.6,
      ],
      radii: [size, size * model.flatten * (0.8 + random() * 0.4), size * (0.82 + random() * 0.36)],
      seed,
      major: !minor,
    });
  });

  // Filler clumps close the inner crown at full detail so light still finds
  // gaps; at low detail they merge into a few larger masses instead.
  const fillerCount = Math.max(lod === 2 ? 1 : 2, Math.round(model.filler * detail));
  const crownY = h * model.crownTop;
  for (let i = 0; i < fillerCount; i++) {
    const angle = random() * Math.PI * 2;
    const radius = model.spread * (0.18 + random() * 0.5);
    const size =
      (model.clump[0] * 0.9 + random() * (model.clump[1] - model.clump[0])) *
      clumpScale *
      (lod === 2 ? 1.24 : 1);
    clumps.push({
      centre: [
        trunkTop[0] + Math.cos(angle) * radius,
        crownY + (random() - 0.35) * size * model.flatten * 1.3,
        trunkTop[2] + Math.sin(angle) * radius,
      ],
      radii: [
        size,
        size * model.flatten * (0.82 + random() * 0.36),
        size * (0.85 + random() * 0.3),
      ],
      seed: model.seed * 11 + i * 29,
      major: lod !== 0,
    });
  }

  // Street broadleaf crowns are pruned into one continuous mass in Lisbon.
  // Add a noisy inner shell spanning the scaffold tips; the smaller tip bunches
  // and alpha cards then break its rim instead of floating as separate balls.
  if (species === "broadleaf" || species === "jacaranda") {
    const width = species === "jacaranda" ? 0.86 : 0.72;
    const height = species === "jacaranda" ? 0.5 : 0.52;
    clumps.push({
      centre: [trunkTop[0], crownY + model.clump[1] * 0.1, trunkTop[2]],
      radii: [
        model.spread * width,
        model.spread * model.flatten * height,
        model.spread * (width - 0.08),
      ],
      seed: model.seed * 23 + 5,
      major: true,
    });
  }

  if (lod === 2) {
    // Keep only the major masses so the far silhouette stays sparse but wide.
    return { branches, clumps: clumps.filter((clump) => clump.major) };
  }
  return { branches, clumps };
}

/** Per-species foliage card dressing. */
interface CardStyle {
  readonly slot: AtlasSlot;
  /** Card edge length in metres at full detail. */
  readonly size: number;
  /** Height over width of each card. */
  readonly aspect: number;
  /** 0 cards face outward from the crown; 1 cards lie flat facing the sky. */
  readonly flat: number;
  /** 0 card "up" follows the outward direction; 1 it follows world up (hanging sprays). */
  readonly hang: number;
  /** Fraction of outer cards dressed as blossom, using the lilac tints. */
  readonly blossom: number;
}

const CARD_STYLES: Record<TreeSpecies, CardStyle> = {
  "stone-pine": { slot: AtlasSlot.Needles, size: 1.55, aspect: 1, flat: 0.62, hang: 0, blossom: 0 },
  eucalyptus: {
    slot: AtlasSlot.Lanceolate,
    size: 1.15,
    aspect: 1.45,
    flat: 0,
    hang: 0.85,
    blossom: 0,
  },
  broadleaf: { slot: AtlasSlot.Broadleaf, size: 1.3, aspect: 1, flat: 0.12, hang: 0, blossom: 0 },
  jacaranda: { slot: AtlasSlot.Pinnate, size: 1.4, aspect: 1, flat: 0.18, hang: 0, blossom: 0.36 },
};

/** Triangle ceilings per detail level (see vegetation.test.ts) and target card counts. */
const TRIANGLE_CAP = [1100, 760, 420] as const;
const CARD_TARGET = [330, 210, 120] as const;
const CARD_SCALE = [1, 1.3, 1.8] as const;

export interface CrownVolume {
  readonly centre: V3;
  readonly radii: V3;
}

/** Axis-aligned ellipsoid enclosing every foliage clump: the crown's lighting volume. */
export function crownVolume(clumps: readonly TreeClump[]): CrownVolume {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const { centre, radii } of clumps)
    for (let axis = 0; axis < 3; axis++) {
      min[axis] = Math.min(min[axis]!, centre[axis]! - radii[axis]!);
      max[axis] = Math.max(max[axis]!, centre[axis]! + radii[axis]!);
    }
  return {
    centre: [(min[0]! + max[0]!) / 2, (min[1]! + max[1]!) / 2, (min[2]! + max[2]!) / 2],
    radii: [(max[0]! - min[0]!) / 2, (max[1]! - min[1]!) / 2, (max[2]! - min[2]!) / 2],
  };
}

/**
 * Baked crown occlusion for a point: 0.64 at the heart of the crown rising to 1
 * at its skin, with the underside a little darker. Wood and leaves share it,
 * so inner branches sit in shade and the outer foliage stays lit.
 */
export function crownOcclusion(volume: CrownVolume, x: number, y: number, z: number) {
  const dx = (x - volume.centre[0]) / volume.radii[0];
  const dy = (y - volume.centre[1]) / volume.radii[1];
  const dz = (z - volume.centre[2]) / volume.radii[2];
  const depth = Math.hypot(dx, dy, dz);
  const shell = THREE.MathUtils.smoothstep(depth, 0.12, 0.95);
  const underside =
    0.84 + 0.16 * THREE.MathUtils.smoothstep(dy / Math.max(depth, 1e-3), -0.75, 0.5);
  return depth > 1.4 ? 1 : (0.64 + 0.36 * shell) * underside;
}

export function treeGeometry(species: TreeSpecies, lod: 0 | 1 | 2): THREE.BufferGeometry {
  const model = MODELS[species];
  const style = CARD_STYLES[species];
  const skeleton = treeSkeleton(species, lod);
  const volume = crownVolume(skeleton.clumps);
  const parts: THREE.BufferGeometry[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  const tint = new THREE.Color();

  // Wood: open tapered cylinders per branch segment, bark tile, crown-occluded.
  let woodTriangles = 0;
  const woodSides = lod === 0 ? [8, 6, 4] : lod === 1 ? [6, 5, 4] : [5, 4, 3];
  for (const branch of skeleton.branches) {
    const sides = woodSides[branch.depth] ?? 4;
    if (lod === 2 && branch.depth === 2) continue;
    for (let s = 0; s < branch.points.length - 1; s++) {
      const a = branch.points[s]!,
        b = branch.points[s + 1]!;
      const step = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      const length = step.length();
      if (length < 1e-4) continue;
      const geometry = new THREE.CylinderGeometry(
        branch.radii[s + 1] ?? 0.05,
        branch.radii[s] ?? 0.06,
        length,
        sides,
        1,
        true,
      );
      geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, step.normalize()));
      geometry.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
      // Bark tiles around the stem and along its length at about 1.6 m per repeat.
      const uv = geometry.getAttribute("uv");
      const positions = geometry.getAttribute("position");
      const colors = new Float32Array(uv.count * 3);
      const repeat = Math.max(1, Math.round(length / 1.6));
      for (let i = 0; i < uv.count; i++) {
        const [u, v] = atlasUv(AtlasSlot.Bark, uv.getX(i), (uv.getY(i) * repeat) % 1.0001);
        uv.setXY(i, u, v);
        const occlusion = crownOcclusion(
          volume,
          positions.getX(i),
          positions.getY(i),
          positions.getZ(i),
        );
        // A touch darker at the root flare where soil and moss collect.
        const ground = 0.78 + 0.22 * THREE.MathUtils.smoothstep(positions.getY(i), -0.3, 1.2);
        tint.set(model.bark).multiplyScalar(occlusion * ground);
        tint.toArray(colors, i * 3);
      }
      geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
      woodTriangles += (geometry.index?.count ?? positions.count) / 3;
      parts.push(geometry);
    }
  }

  // Foliage: alpha-cut spray cards carried by the clumps on branch tips.
  // Cards light as one volume: their normals blend toward the crown ellipsoid
  // normal, so the canopy shades as a rounded mass while the alpha cut keeps
  // leaves, needles and sky gaps sharp in the silhouette.
  const cardCount = Math.min(CARD_TARGET[lod], Math.floor((TRIANGLE_CAP[lod] - woodTriangles) / 2));
  const weights = skeleton.clumps.map(({ radii }) => (radii[0] * radii[1] * radii[2]) ** (2 / 3));
  const weightSum = weights.reduce((sum, w) => sum + w, 0);
  const random = rng(model.seed * 31 + lod);
  const leaves = model.foliage.filter((_, i) => !(style.blossom > 0 && i >= 3));
  const blossoms = style.blossom > 0 ? model.foliage.slice(3) : [];
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const centre = new THREE.Vector3(),
    outward = new THREE.Vector3(),
    cardNormal = new THREE.Vector3(),
    cardUp = new THREE.Vector3(),
    cardRight = new THREE.Vector3(),
    volumeNormal = new THREE.Vector3(),
    corner = new THREE.Vector3();
  let emitted = 0;
  let carry = 0;
  // A share of the cards dresses the whole crown shell, so separate tip
  // clumps merge into one canopy instead of reading as round lobes.
  const shell: TreeClump = {
    centre: volume.centre,
    radii: [volume.radii[0] * 0.92, volume.radii[1] * 0.9, volume.radii[2] * 0.92],
    seed: model.seed * 37,
    major: true,
  };
  const anchors = [...skeleton.clumps, shell];
  const shellCards = Math.round(cardCount * 0.3);
  anchors.forEach((clump, clumpIndex) => {
    // Largest-remainder share of the card budget, by clump surface.
    const share =
      clump === shell
        ? shellCards
        : ((cardCount - shellCards) * weights[clumpIndex]!) / weightSum + carry;
    let cards = Math.floor(share);
    if (clump !== shell) carry = share - cards;
    if (clumpIndex === anchors.length - 1) cards = cardCount - emitted;
    for (let card = 0; card < cards; card++) {
      // Direction: fibonacci shell with jitter, then a radius biased outward.
      const spiral = (card + 0.5) / cards;
      const polar = Math.acos(1 - 2 * spiral);
      const azimuth = card * 2.39996 + random() * 0.8 + clumpIndex;
      outward.set(
        Math.sin(polar) * Math.cos(azimuth),
        Math.cos(polar),
        Math.sin(polar) * Math.sin(azimuth),
      );
      const reach = clump === shell ? 0.72 + 0.28 * random() : 0.35 + 0.65 * Math.sqrt(random());
      centre.set(
        clump.centre[0] + outward.x * clump.radii[0] * reach,
        clump.centre[1] + outward.y * clump.radii[1] * reach,
        clump.centre[2] + outward.z * clump.radii[2] * reach,
      );
      // Orientation: broadside to the outside world, optionally laid flat.
      cardNormal
        .set(
          outward.x + (random() - 0.5) * 0.9,
          outward.y + (random() - 0.5) * 0.9,
          outward.z + (random() - 0.5) * 0.9,
        )
        .normalize()
        .lerp(up, style.flat)
        .normalize();
      // Card "up" (toward leaf tips) points away from the branch, or down for
      // hanging sprays, then is made perpendicular to the card normal.
      cardUp.copy(outward).lerp(up, style.hang).addScalar(0).normalize();
      if (style.hang > 0) cardUp.multiplyScalar(-1).lerp(outward, 0.15);
      cardUp.addScaledVector(cardNormal, -cardUp.dot(cardNormal));
      if (cardUp.lengthSq() < 1e-6) cardUp.set(1, 0, 0).addScaledVector(cardNormal, -cardNormal.x);
      cardUp.normalize().applyAxisAngle(cardNormal, (random() - 0.5) * 1.2);
      cardRight.crossVectors(cardUp, cardNormal).normalize();
      const size = style.size * CARD_SCALE[lod] * (0.8 + random() * 0.4);
      const half = [size / 2, (size * style.aspect) / 2];
      // Blossom concentrates in the sunlit outer crown.
      const depth = Math.hypot(
        (centre.x - volume.centre[0]) / volume.radii[0],
        (centre.y - volume.centre[1]) / volume.radii[1],
        (centre.z - volume.centre[2]) / volume.radii[2],
      );
      const bloom = blossoms.length > 0 && depth > 0.55 && random() < style.blossom;
      const slot = bloom ? AtlasSlot.Blossom : style.slot;
      const palette = bloom ? blossoms : leaves;
      const hue = palette[Math.floor(random() * palette.length)]!;
      const brightness = 0.86 + random() * 0.28;
      const base = positions.length / 3;
      for (const [sx, sy] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ] as const) {
        corner
          .copy(centre)
          .addScaledVector(cardRight, sx * half[0]!)
          .addScaledVector(cardUp, sy * half[1]!);
        positions.push(corner.x, corner.y, corner.z);
        volumeNormal
          .set(
            (corner.x - volume.centre[0]) / volume.radii[0] ** 2,
            (corner.y - volume.centre[1]) / volume.radii[1] ** 2,
            (corner.z - volume.centre[2]) / volume.radii[2] ** 2,
          )
          .normalize();
        // Keep a fifth of the card's own facing so neighbouring cards differ.
        const facing = cardNormal.dot(volumeNormal) < 0 ? -0.22 : 0.22;
        volumeNormal.addScaledVector(cardNormal, facing).normalize();
        normals.push(volumeNormal.x, volumeNormal.y, volumeNormal.z);
        // Tile v grows downward in the painted atlas: the card top is v = 0.
        const [u, v] = atlasUv(slot, (sx + 1) / 2, (1 - sy) / 2);
        uvs.push(u, v);
        const occlusion = crownOcclusion(volume, corner.x, corner.y, corner.z);
        tint.set(hue).multiplyScalar(brightness * occlusion);
        colors.push(tint.r, tint.g, tint.b);
      }
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
      emitted++;
    }
  });
  const foliage = new THREE.BufferGeometry();
  foliage.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  foliage.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  foliage.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  foliage.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  foliage.setIndex(indices);
  parts.push(foliage);

  const geometry = mergeGeometries(parts)!;
  for (const part of parts) part.dispose();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  geometry.name = `tree-${species}`;
  return geometry;
}
