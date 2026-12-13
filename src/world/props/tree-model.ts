import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { TreeSpecies } from "./vegetation";

/**
 * Original procedural Lisbon trees.
 *
 * Every species grows a small woody skeleton first: a tapered multi-segment
 * trunk with a root flare, staggered scaffold branches that arc outward in two
 * segments, and (at full detail) thin twigs. Foliage clumps sit on the branch
 * and twig tips, so the canopy is always carried by visible wood instead of
 * floating above a pole. Clumps are noise-displaced ellipsoids — lumpy and
 * clustered rather than smooth balloons — with alpha-tested foliage sprig
 * cards breaking the silhouette. The same generator runs at three detail
 * levels, keeping the canopy extents close so distance switches do not pop.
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

/** Integer lattice hash in [0, 1). */
function hash3(x: number, y: number, z: number, seed: number): number {
  let bits =
    Math.imul(x, 0x8da6b343) ^
    Math.imul(y, 0xd8163841) ^
    Math.imul(z, 0x9e3779b1) ^
    Math.imul(seed, 0xcb1ab31f);
  bits = Math.imul(bits ^ (bits >>> 16), 0x7feb352d);
  return ((bits ^ (bits >>> 15)) >>> 0) / 4294967296;
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

/** Trilinear value noise in [-1, 1]; a pure function of position and seed. */
function noise3(x: number, y: number, z: number, seed: number): number {
  const xi = Math.floor(x),
    yi = Math.floor(y),
    zi = Math.floor(z);
  const xf = smooth(x - xi),
    yf = smooth(y - yi),
    zf = smooth(z - zi);
  let total = 0;
  for (let dz = 0; dz <= 1; dz++) {
    for (let dy = 0; dy <= 1; dy++) {
      for (let dx = 0; dx <= 1; dx++) {
        const weight = (dx ? xf : 1 - xf) * (dy ? yf : 1 - yf) * (dz ? zf : 1 - zf);
        total += weight * hash3(xi + dx, yi + dy, zi + dz, seed);
      }
    }
  }
  return total * 2 - 1;
}

/** Two octaves of value noise in roughly [-1, 1]. */
function fbm3(x: number, y: number, z: number, seed: number): number {
  return (
    noise3(x, y, z, seed) * 0.68 +
    noise3(x * 2.13 + 5.7, y * 2.13 + 1.3, z * 2.13 + 9.1, seed) * 0.32
  );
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
    const width = species === "jacaranda" ? 0.96 : 0.9;
    const height = species === "jacaranda" ? 0.58 : 0.68;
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

const TILE = 96;
const ATLAS = TILE * 2;

function noise(x: number, y: number, seed: number, salt = 0) {
  let bits =
    Math.imul(x, 0x8da6b343) ^
    Math.imul(y, 0xd8163841) ^
    Math.imul(seed, 0xcb1ab31f) ^
    Math.imul(salt, 0x9e3779b1);
  bits = Math.imul(bits ^ (bits >>> 16), 0x7feb352d);
  return ((bits ^ (bits >>> 15)) >>> 0) / 4294967296;
}

export function createTreeTexture() {
  const pixels = new Uint8Array(ATLAS * ATLAS * 4);
  function paint(slot: number, x: number, y: number, tint: number, coverage = 1) {
    const index = ((y + (slot >> 1) * TILE) * ATLAS + x + (slot % 2) * TILE) * 4;
    pixels.fill(Math.round(tint * 255), index, index + 3);
    pixels[index + 3] = Math.round(coverage * 255);
  }

  // Bark: deep vertical fissures with horizontal plate breaks, so trunks read
  // as rough corticated wood rather than a striped cylinder.
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      const column = Math.sin(x * 0.62 + 1.7 * Math.sin(y * 0.05 + x * 0.11));
      const fissure = Math.max(0, column) ** 6;
      const plate = Math.max(0, Math.sin(y * 0.34 + x * 0.06 + 2.2 * Math.sin(x * 0.09))) ** 8;
      const grain = noise(x, y, 1) * 0.16 + noise(x >> 1, y >> 2, 5) * 0.1;
      paint(0, x, y, 0.74 + grain - fissure * 0.38 - plate * 0.12);
    }
  }

  // Slot 1 is the opaque canopy core: a dark shaded base crowded with small
  // overlapping leaves, so the inner clumps read as deep foliage, not noise.
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      const shade = 0.42 + noise(x >> 2, y >> 2, 9) * 0.18 + noise(x, y, 2) * 0.07;
      paint(1, x, y, shade);
    }
  }
  for (let i = 0; i < 620; i++) {
    const cx = noise(i, 1, 6) * TILE;
    const cy = noise(i, 1, 7) * TILE;
    const theta = noise(i, 1, 3) * Math.PI * 2;
    const length = 2.6 + noise(i, 1, 5) * 4.6;
    const width = length * (0.42 + noise(i, 1, 11) * 0.3);
    // Clustered brightness: leaves in the same patch share a sunlit or
    // shaded mood, so the canopy texture reads as bunches, not static.
    const patch = noise(Math.floor(cx / 14), Math.floor(cy / 14), 12);
    const tint = (0.5 + noise(i, 1, 8) * 0.5) * (0.68 + patch * 0.62);
    const ux = Math.cos(theta),
      uy = Math.sin(theta);
    for (let y = Math.max(0, Math.floor(cy - length)); y < Math.min(TILE, cy + length); y++) {
      for (let x = Math.max(0, Math.floor(cx - length)); x < Math.min(TILE, cx + length); x++) {
        const along = ((x - cx) * ux + (y - cy) * uy) / length;
        const across = (-(x - cx) * uy + (y - cy) * ux) / width;
        if (along * along + across * across < 1)
          paint(1, x, y, tint * (0.86 + 0.14 * Math.abs(along)));
      }
    }
  }

  // Slots 2 and 3 are alpha-cut foliage pom-poms for the silhouette cards:
  // dense overlapping leaves in the middle thinning to sky at the edges,
  // so a card reads as a bunch of foliage rather than a printed quad.
  for (let slot = 2; slot < 4; slot++) {
    const needles = slot === 2;
    const clusters = 3;
    for (let cluster = 0; cluster < clusters; cluster++) {
      const ox = TILE * (0.2 + noise(cluster, slot, 21) * 0.6);
      const oy = TILE * (0.2 + noise(cluster, slot, 22) * 0.6);
      const leaves = needles ? 84 : 58;
      for (let leaf = 0; leaf < leaves; leaf++) {
        // Radial distribution: most leaves near the heart of the bunch.
        const leafTheta = noise(leaf, cluster, slot * 3 + 1) * Math.PI * 2;
        const reach = Math.sqrt(noise(leaf, cluster, slot * 3 + 2)) * TILE * 0.27;
        const cx = ox + Math.cos(leafTheta) * reach * 0.9;
        const cy = oy + Math.sin(leafTheta) * reach * 0.82;
        const length = needles
          ? 3.2 + noise(leaf, slot, 5) * 5.2
          : 2.6 + noise(leaf, slot, 5) * 4.2;
        const width = length * (needles ? 0.22 : 0.68);
        // Tips of the bunch catch the sun; the heart stays shaded.
        const tint = (0.42 + (reach / (TILE * 0.27)) * 0.52) * (0.68 + noise(leaf, slot, 8) * 0.62);
        const leafThetaOut =
          leafTheta + (noise(leaf, cluster, 7) - 0.5) * (needles ? 0.24 : 1.1) + (needles ? 0 : 0);
        const ux = Math.cos(leafThetaOut),
          uy = Math.sin(leafThetaOut);
        for (let y = Math.max(0, Math.floor(cy - length)); y < Math.min(TILE, cy + length); y++) {
          for (let x = Math.max(0, Math.floor(cx - length)); x < Math.min(TILE, cx + length); x++) {
            const along = ((x - cx) * ux + (y - cy) * uy) / length;
            const across = (-(x - cx) * uy + (y - cy) * ux) / width;
            if (along * along + across * across < 1)
              paint(slot, x, y, tint * (0.88 + 0.12 * Math.abs(along)));
          }
        }
      }
    }
  }

  const texture = new THREE.DataTexture(pixels, ATLAS, ATLAS);
  texture.name = "lisbon-tree-bark-and-leaves";
  texture.generateMipmaps = true;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.needsUpdate = true;
  return texture;
}

export function treeGeometry(species: TreeSpecies, lod: 0 | 1 | 2): THREE.BufferGeometry {
  const model = MODELS[species];
  const skeleton = treeSkeleton(species, lod);
  const parts: THREE.BufferGeometry[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  const veneer = new THREE.Color();

  function finish(part: THREE.BufferGeometry, color: string, slot: number, jitterSeed = 0) {
    const uv = part.getAttribute("uv");
    const normals = part.getAttribute("normal");
    const positions = part.getAttribute("position");
    const colors = new Float32Array(uv.count * 3);
    for (let i = 0; i < uv.count; i++) {
      const u = (5 + uv.getX(i) * (TILE - 10) + (slot % 2) * TILE) / ATLAS;
      const v = (5 + uv.getY(i) * (TILE - 10) + (slot >> 1) * TILE) / ATLAS;
      uv.setXY(i, u, v);
      const sunFacing = THREE.MathUtils.smoothstep(normals.getY(i), -0.9, 0.85);
      const sparkle = slot
        ? (noise(positions.getX(i) * 31, positions.getZ(i) * 31, jitterSeed) - 0.5) * 0.17
        : 0;
      veneer
        .set(color)
        .multiplyScalar(
          slot === 1
            ? 0.54 + sunFacing * 0.4 + sparkle
            : slot
              ? 0.88 + sunFacing * 0.32 + sparkle
              : 1,
        );
      veneer.toArray(colors, i * 3);
    }
    part.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    parts.push(part);
  }

  const woodSides = lod === 0 ? [8, 6, 4] : lod === 1 ? [6, 5, 4] : [5, 4, 3];
  for (const branch of skeleton.branches) {
    const sides = woodSides[branch.depth] ?? 4;
    // Far trees drop their twigs entirely and thin the scaffold wood.
    if (lod === 2 && branch.depth === 2) continue;
    for (let s = 0; s < branch.points.length - 1; s++) {
      const a = branch.points[s]!,
        b = branch.points[s + 1]!;
      const start = new THREE.Vector3(a[0], a[1], a[2]);
      const end = new THREE.Vector3(b[0], b[1], b[2]);
      const step = end.clone().sub(start);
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
      finish(geometry, model.bark, 0);
    }
  }

  // Foliage clumps: noise-displaced ellipsoids. Displacement is a function of
  // the unit direction, so sphere seams and poles stay welded, and two octaves
  // of noise clump the surface instead of rippling it evenly.
  const sphereDetail =
    lod === 0 ? ([7, 5] as const) : lod === 1 ? ([6, 4] as const) : ([5, 4] as const);
  const cardCounts = lod === 0 ? 11 : lod === 1 ? 6 : 5;
  // The displaced core is only the shaded interior mass; the pom-pom cards
  // carry the surface, so the skin can sit well inside the foliage shell.
  const coreShrink = lod === 2 ? 0.6 : lod === 1 ? 0.66 : 0.7;
  skeleton.clumps.forEach((clump, clumpIndex) => {
    const [cx, cy, cz] = clump.centre;
    const [rx, ry, rz] = clump.radii;
    // Minor twig-tip bunches are pure cards at full detail: airy outer
    // foliage without an interior skin. Low detail keeps a core everywhere
    // so the far canopy never melts into specks.
    const skinned = clump.major || lod === 2;
    const cards = Math.max(2, Math.round(cardCounts * (skinned ? 1 : 0.55)));
    if (!skinned) {
      for (let card = 0; card < cards; card++) {
        emitCard(card, cards, clump, clumpIndex, rx, ry, rz);
      }
      return;
    }
    const geometry = new THREE.SphereGeometry(1, sphereDetail[0], sphereDetail[1]);
    const positions = geometry.getAttribute("position");
    const normals = geometry.getAttribute("normal");
    const normal = new THREE.Vector3();
    for (let j = 0; j < positions.count; j++) {
      const px = positions.getX(j),
        py = positions.getY(j),
        pz = positions.getZ(j);
      // Low-frequency lumps shape the pads; a sharper octave breaks the rim.
      const lumps = fbm3(px * 1.6 + clump.seed, py * 1.6, pz * 1.6, clump.seed);
      const detailNoise = noise3(px * 4.4, py * 4.4, pz * 4.4, clump.seed + 3);
      const ripple = 1 + lumps * (lod === 2 ? 0.42 : 0.3) + detailNoise * 0.2;
      positions.setXYZ(
        j,
        cx + px * rx * ripple * coreShrink,
        cy + py * ry * ripple * coreShrink,
        cz + pz * rz * ripple * coreShrink,
      );
      // Foliage lighting: keep the ellipsoid normal but roughen it, so the
      // mass still shades as a canopy while leaves sparkle individually.
      normal
        .set(px / rx, py / ry, pz / rz)
        .normalize()
        .add(
          new THREE.Vector3(
            noise3(j, clumpIndex, 1, clump.seed) * 0.26,
            noise3(j, clumpIndex, 2, clump.seed) * 0.2,
            noise3(j, clumpIndex, 3, clump.seed) * 0.26,
          ),
        )
        .normalize();
      normals.setXYZ(j, normal.x, normal.y, normal.z);
    }
    const color = model.foliage[clumpIndex % model.foliage.length]!;
    finish(geometry, color, 1, clump.seed);

    // Pom-pom cards wrap the clump in a fibonacci shell: the skyline is made
    // of leaf bunches with sky between them, not a continuous balloon skin.
    for (let card = 0; card < cards; card++) {
      emitCard(card, cards, clump, clumpIndex, rx, ry, rz);
    }
  });

  function emitCard(
    card: number,
    cards: number,
    clump: TreeClump,
    clumpIndex: number,
    rx: number,
    ry: number,
    rz: number,
  ) {
    const [cx, cy, cz] = clump.centre;
    const seed = clump.seed + card * 17;
    // Even spherical coverage with deterministic jitter.
    const spiral = (card + 0.5) / cards;
    const phi = Math.acos(1 - 2 * spiral) - Math.PI / 2;
    const theta = card * 2.39996 + noise(card, clumpIndex, 1, seed) * 0.9;
    const jitter = (noise(card, clumpIndex, 2, seed) - 0.5) * 0.5;
    const nx = Math.cos(theta) * Math.cos(phi + jitter),
      ny = Math.sin(phi + jitter),
      nz = Math.sin(theta) * Math.cos(phi + jitter);
    const surface = 0.52 + noise(card, clumpIndex, 3, seed) * 0.34;
    const width = rx * ((lod === 2 ? 0.85 : 0.6) + noise(card, clumpIndex, 4, seed) * 0.42);
    const plane = new THREE.PlaneGeometry(width, width * (species === "eucalyptus" ? 1.2 : 0.95));
    // Face the card outward from the clump centre with a random twist, so
    // foliage bunches are seen broadside instead of edge-on.
    const outward = new THREE.Vector3(
      nx + (noise(card, clumpIndex, 8, seed) - 0.5) * 0.55,
      ny + (noise(card, clumpIndex, 9, seed) - 0.5) * 0.55,
      nz + (noise(card, clumpIndex, 10, seed) - 0.5) * 0.55,
    ).normalize();
    plane.rotateZ(noise(card, clumpIndex, 6, seed) * Math.PI * 2);
    plane.applyQuaternion(
      new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), outward),
    );
    plane.translate(cx + nx * rx * surface, cy + ny * ry * surface, cz + nz * rz * surface);
    const color = model.foliage[clumpIndex % model.foliage.length]!;
    const cardColor = new THREE.Color(color).multiplyScalar(
      0.82 + noise(card, clumpIndex, 7, seed) * 0.38,
    );
    finish(plane, `#${cardColor.getHexString()}`, species === "stone-pine" ? 2 : 3, seed);
  }

  const geometry = mergeGeometries(parts)!;
  for (const part of parts) part.dispose();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  geometry.name = `tree-${species}`;
  return geometry;
}
