import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { TreeSpecies } from "./vegetation";

type Crown = readonly [x: number, y: number, z: number, rx: number, ry: number, rz: number];

const spreading: readonly Crown[] = [
  [0, 6.7, 0, 2.45, 1.85, 2.25],
  [1.5, 6.96, 0.48, 1.86, 1.49, 1.59],
  [-1.4, 6.47, -0.75, 1.81, 1.33, 1.68],
  [0.2, 7.24, 1.63, 1.45, 1.31, 1.41],
  [-0.46, 7.64, -1.17, 1.35, 1.48, 1.38],
];

const canopy: Record<
  TreeSpecies,
  {
    bark: string;
    trunkRadius: number;
    forkY: number;
    foliage: readonly string[];
    lobes: readonly Crown[];
  }
> = {
  "stone-pine": {
    bark: "#705848",
    trunkRadius: 0.53,
    forkY: 6.4,
    foliage: ["#5d7548", "#526d44", "#678254"],
    lobes: [
      [0.15, 9.18, 0.2, 3.43, 1.34, 3.05],
      [2.41, 8.82, 0.63, 2.84, 1.08, 2.45],
      [-2.56, 9.05, -0.32, 2.86, 1.14, 2.7],
      [-0.42, 8.96, -2.52, 2.52, 1.27, 2.26],
      [0.45, 9.38, 2.19, 2.73, 1.1, 2.15],
    ],
  },
  eucalyptus: {
    bark: "#b1a695",
    trunkRadius: 0.38,
    forkY: 6.7,
    foliage: ["#76957a", "#638768", "#82a082"],
    lobes: [
      [0, 10.74, 0.27, 1.93, 2.72, 1.75],
      [1.35, 9.73, 0.48, 1.62, 1.91, 1.48],
      [-1.51, 10.4, -0.45, 1.7, 2.37, 1.6],
      [0.29, 8.69, -1.33, 1.38, 1.62, 1.52],
      [-0.44, 11.77, -0.5, 1.32, 1.77, 1.22],
    ],
  },
  broadleaf: {
    bark: "#7e7261",
    trunkRadius: 0.42,
    forkY: 3.55,
    foliage: ["#60824b", "#6e9055", "#567b48"],
    lobes: spreading,
  },
  jacaranda: {
    bark: "#817261",
    trunkRadius: 0.37,
    forkY: 3.7,
    foliage: ["#70875b", "#8b83b4", "#9d8fc7", "#7d739f", "#9d8dbb"],
    lobes: spreading,
  },
};

const TILE = 96;
const ATLAS = TILE * 2;

function noise(x: number, y: number, seed: number) {
  let bits = Math.imul(x, 0x8da6b343) ^ Math.imul(y, 0xd8163841) ^ Math.imul(seed, 0xcb1ab31f);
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
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      const streak = Math.sin(x * 0.93 + 0.52 * Math.cos(y * 0.068 + x * 0.31));
      const seam = Math.max(0, streak) ** 5;
      paint(0, x, y, 0.72 + noise(x, y, 1) * 0.17 - seam * 0.29);
      paint(1, x, y, 0.53 + noise(x, y, 2) * 0.1);
    }
  }
  for (let slot = 1; slot < 4; slot++) {
    const needles = slot === 2;
    const leaves = slot === 1 ? 600 : needles ? 560 : 380;
    for (let i = 0; i < leaves; i++) {
      const theta = noise(i, slot, 3) * Math.PI * 2;
      const radius = Math.sqrt(noise(i, slot, 4));
      const cx =
        slot === 1 ? noise(i, slot, 6) * TILE : TILE * (0.5 + Math.cos(theta) * radius * 0.37);
      const cy =
        slot === 1 ? noise(i, slot, 7) * TILE : TILE * (0.5 + Math.sin(theta) * radius * 0.34);
      const length = 2.5 + noise(i, slot, 5) * (needles ? 6.4 : 4.3);
      const width = length * (needles ? 0.27 : 0.56);
      const tint = 0.54 + noise(i, slot, 8) * 0.41;
      const ux = Math.cos(theta),
        uy = Math.sin(theta);
      for (let y = Math.max(0, Math.floor(cy - length)); y < Math.min(TILE, cy + length); y++) {
        for (let x = Math.max(0, Math.floor(cx - length)); x < Math.min(TILE, cx + length); x++) {
          const along = ((x - cx) * ux + (y - cy) * uy) / length;
          const across = (-(x - cx) * uy + (y - cy) * ux) / width;
          if (along * along + across * across < 1)
            paint(slot, x, y, tint * (0.89 + 0.11 * Math.abs(along)));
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
  const model = canopy[species];
  const parts: THREE.BufferGeometry[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  const veneer = new THREE.Color();
  function add(part: THREE.BufferGeometry, color: string, slot: number) {
    const uv = part.getAttribute("uv");
    const normals = part.getAttribute("normal");
    const colors = new Float32Array(uv.count * 3);
    for (let i = 0; i < uv.count; i++) {
      const u = (5 + uv.getX(i) * (TILE - 10) + (slot % 2) * TILE) / ATLAS;
      const v = (5 + uv.getY(i) * (TILE - 10) + (slot >> 1) * TILE) / ATLAS;
      uv.setXY(i, u, v);
      const sunFacing = THREE.MathUtils.smoothstep(normals.getY(i), -0.9, 0.85);
      veneer.set(color).multiplyScalar(slot ? 0.82 + sunFacing * 0.22 : 1);
      veneer.toArray(colors, i * 3);
    }
    part.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    parts.push(part);
  }

  function branch(
    start: THREE.Vector3,
    end: THREE.Vector3,
    lower: number,
    upper: number,
    sides: number,
  ) {
    const step = end.clone().sub(start);
    const geometry = new THREE.CylinderGeometry(upper, lower, step.length(), sides, 1, true);
    geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, step.normalize()));
    geometry.translate((start.x + end.x) / 2, (start.y + end.y) / 2, (start.z + end.z) / 2);
    add(geometry, model.bark, 0);
  }

  const root = new THREE.Vector3(0, -0.28, 0);
  const trunk = new THREE.Vector3(0.18, model.forkY * 0.46, -0.15);
  const fork = new THREE.Vector3(-0.15, model.forkY, 0.08);
  const radius = model.trunkRadius;
  if (lod < 2) {
    branch(root, trunk, radius * 1.18, radius * 0.68, lod === 0 ? 8 : 5);
    branch(trunk, fork, radius * 0.69, radius * 0.49, lod === 0 ? 7 : 5);
  }

  const lobes = model.lobes.slice(0, lod === 0 ? 5 : lod === 1 ? 3 : 1);
  lobes.forEach(([x, y, z, rx, ry, rz], i) => {
    const tip = new THREE.Vector3(x, y - ry * 0.17, z);
    if (lod === 2) {
      branch(root, tip, radius, radius * 0.26, 4);
    } else {
      const base = fork.clone().lerp(trunk, (i % 3) * 0.13);
      branch(base, tip, radius * (i === 0 ? 0.51 : 0.32), radius * 0.14, lod === 0 ? 5 : 4);
    }
    const geometry = new THREE.SphereGeometry(
      1,
      lod === 0 ? 8 : lod === 1 ? 6 : 5,
      lod === 0 ? 5 : lod === 1 ? 4 : 3,
    );
    const positions = geometry.getAttribute("position");
    const normals = geometry.getAttribute("normal");
    const normal = new THREE.Vector3();
    const spread = lod === 2 ? 1.34 : 1;
    for (let j = 0; j < positions.count; j++) {
      const px = positions.getX(j),
        py = positions.getY(j),
        pz = positions.getZ(j);
      const ripple = 1 + 0.1 * Math.sin(px * 7.4 + i * 1.3) * Math.cos(py * 7.8 + pz * 4.7);
      positions.setXYZ(
        j,
        x + px * rx * ripple * spread,
        y + py * ry * ripple,
        z + pz * rz * ripple * spread,
      );
      normal.set(px / rx, py / ry, pz / rz).normalize();
      normals.setXYZ(j, normal.x, normal.y, normal.z);
    }
    const color = model.foliage[i % model.foliage.length]!;
    add(geometry, color, 1);

    // Sprays interrupt each lobe's edge and give the light small gaps to pass through.
    const sprays = lod === 0 ? 4 : lod === 1 ? 2 : 0;
    for (let j = 0; j < sprays; j++) {
      const angle = j * 2.4 + i * 0.82;
      const c = Math.cos(angle),
        s = Math.sin(angle);
      const plane = new THREE.PlaneGeometry(rx * 1.05, ry * 1.29)
        .rotateX(-0.36 + j * 0.16)
        .rotateY(-angle + Math.PI * 0.5)
        .translate(x + c * rx * 0.82, y + ry * (j % 2 === 0 ? 0.24 : -0.15), z + s * rz * 0.82);
      add(plane, color, species === "stone-pine" ? 2 : 3);
    }
  });

  const geometry = mergeGeometries(parts)!;
  for (const part of parts) part.dispose();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  geometry.name = `tree-${species}`;
  return geometry;
}
