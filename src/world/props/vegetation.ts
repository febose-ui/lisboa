import * as THREE from "three";
import type { GeoArea, TerrainSampler, Vec2 } from "../../contracts";
import { CarvedStone, enableShadows } from "../landmarks/stone";

/**
 * Original instanced Lisbon trees: jacaranda, stone pine and eucalyptus.
 *
 * `scatterTrees` is a deterministic Poisson-ish scatter inside contract
 * `GeoArea` polygons (holes respected, optional road/water exclusions).
 * `buildVegetation` renders one InstancedMesh per species, so a whole Monsanto
 * slope is three draw calls at LOD 0 and the same three at LOD 1.
 */
export type TreeSpecies = "jacaranda" | "stone-pine" | "eucalyptus" | "broadleaf";

export const TREE_SPECIES: readonly TreeSpecies[] = [
  "jacaranda",
  "stone-pine",
  "eucalyptus",
  "broadleaf",
];

export interface TreeInstance {
  readonly species: TreeSpecies;
  readonly x: number;
  readonly z: number;
  readonly y: number;
  readonly heading: number;
  readonly scale: number;
}

export interface TreeScatterOptions {
  /** Stem density per hectare (10,000 m²). Defaults to 120. */
  readonly densityPerHectare?: number;
  readonly minSpacingM?: number;
  readonly seed?: number;
  readonly sampler?: TerrainSampler;
  readonly species?: readonly TreeSpecies[];
  /** Roads, water or plazas that must stay clear. */
  readonly exclusions?: readonly GeoArea[];
  readonly maxTrees?: number;
}

export interface VegetationStats {
  readonly instances: number;
  readonly species: number;
  readonly triangles: number;
  readonly drawCalls: number;
  readonly buildMs: number;
  readonly lod: TreeLod;
}

type TreeLod = 0 | 1 | 2;

export interface VegetationOptions {
  readonly lod?: TreeLod;
  readonly library?: VegetationLibrary;
}

export interface BuiltVegetation {
  readonly group: THREE.Group;
  readonly instances: readonly TreeInstance[];
  readonly lod: TreeLod;
  readonly stats: VegetationStats;
  setLod(lod: TreeLod): void;
}

const JACARANDA = ["#8d7fc4", "#a291d6", "#7d70b4"] as const;
const JACARANDA_GREEN = ["#5f7a52", "#6d8a5b"] as const;
const BROADLEAF = ["#4c6945", "#5f7c4c", "#72865a"] as const;
const PINE = ["#46593a", "#52663f", "#3d4f33"] as const;
const EUCALYPTUS = ["#7d9a7c", "#8aa78a", "#708d74"] as const;
const BARK = ["#6b5540", "#7a6248", "#5c4837"] as const;
const PALE_BARK = ["#a89a86", "#b6a894"] as const;

/** Deterministic 32-bit PRNG. */
export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function insidePolygon(point: Vec2, area: GeoArea): boolean {
  const ring = area.footprint.outer;
  let inside = false;
  for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index++) {
    const a = ring[index];
    const b = ring[previous];
    if (!a || !b) continue;
    if (a.z > point.z === b.z > point.z) continue;
    const x = ((b.x - a.x) * (point.z - a.z)) / (b.z - a.z) + a.x;
    if (point.x < x) inside = !inside;
  }
  if (!inside) return false;
  for (const hole of area.footprint.holes) {
    let inHole = false;
    for (let index = 0, previous = hole.length - 1; index < hole.length; previous = index++) {
      const a = hole[index];
      const b = hole[previous];
      if (!a || !b) continue;
      if (a.z > point.z === b.z > point.z) continue;
      const x = ((b.x - a.x) * (point.z - a.z)) / (b.z - a.z) + a.x;
      if (point.x < x) inHole = !inHole;
    }
    if (inHole) return false;
  }
  return true;
}

function polygonArea(area: GeoArea): number {
  const ring = area.footprint.outer;
  let total = 0;
  for (let index = 0; index < ring.length; index++) {
    const a = ring[index];
    const b = ring[(index + 1) % ring.length];
    if (!a || !b) continue;
    total += a.x * b.z - b.x * a.z;
  }
  return Math.abs(total) / 2;
}

function speciesForArea(
  area: GeoArea,
  random: () => number,
  override?: readonly TreeSpecies[],
): TreeSpecies {
  if (override && override.length > 0) {
    return override[Math.floor(random() * override.length)] ?? override[0] ?? "jacaranda";
  }
  const tags = area.tags;
  const forested =
    tags["natural"] === "wood" ||
    tags["natural"] === "scrub" ||
    tags["landuse"] === "forest" ||
    tags["leisure"] === "nature_reserve";
  if (!forested) return "jacaranda";
  return random() < 0.62 ? "stone-pine" : "eucalyptus";
}

/** Deterministic tree scatter inside the supplied areas. */
export function scatterTrees(
  areas: readonly GeoArea[],
  options: TreeScatterOptions = {},
): TreeInstance[] {
  const density = Math.max(1, options.densityPerHectare ?? 120);
  const spacing = Math.max(0.5, options.minSpacingM ?? 5.5);
  const maxTrees = options.maxTrees ?? 20_000;
  const random = mulberry32(options.seed ?? 0x1b5b0a);
  const cellSize = spacing;
  const grid = new Map<string, Vec2[]>();
  const instances: TreeInstance[] = [];
  const exclusions = options.exclusions ?? [];

  const cellKey = (x: number, z: number) =>
    `${Math.floor(x / cellSize)},${Math.floor(z / cellSize)}`;

  const clear = (x: number, z: number): boolean => {
    const cx = Math.floor(x / cellSize);
    const cz = Math.floor(z / cellSize);
    for (let ox = -1; ox <= 1; ox++) {
      for (let oz = -1; oz <= 1; oz++) {
        const bucket = grid.get(`${cx + ox},${cz + oz}`);
        if (!bucket) continue;
        for (const point of bucket) {
          if ((point.x - x) ** 2 + (point.z - z) ** 2 < spacing * spacing) return false;
        }
      }
    }
    return true;
  };

  for (const area of areas) {
    if (instances.length >= maxTrees) break;
    const hectares = polygonArea(area) / 10_000;
    const target = Math.min(
      Math.max(0, Math.floor(hectares * density)),
      Math.max(0, maxTrees - instances.length),
    );
    if (target === 0) continue;
    let minX = Number.POSITIVE_INFINITY;
    let minZ = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxZ = Number.NEGATIVE_INFINITY;
    for (const point of area.footprint.outer) {
      minX = Math.min(minX, point.x);
      maxX = Math.max(maxX, point.x);
      minZ = Math.min(minZ, point.z);
      maxZ = Math.max(maxZ, point.z);
    }
    let planted = 0;
    const attempts = target * 60 + 20;
    for (let attempt = 0; attempt < attempts && planted < target; attempt++) {
      const x = minX + random() * (maxX - minX);
      const z = minZ + random() * (maxZ - minZ);
      const point = { x, z };
      if (!insidePolygon(point, area)) continue;
      if (exclusions.some((exclusion) => insidePolygon(point, exclusion))) continue;
      if (!clear(x, z)) continue;
      const species = speciesForArea(area, random, options.species);
      const y = options.sampler?.getHeightAt(x, z) ?? 0;
      instances.push({
        species,
        x,
        z,
        y,
        heading: random() * Math.PI * 2,
        scale: 0.84 + random() * 0.34,
      });
      const key = cellKey(x, z);
      const bucket = grid.get(key);
      if (bucket) bucket.push(point);
      else grid.set(key, [point]);
      planted += 1;
    }
  }
  return instances;
}

function jacarandaGeometry(lod: 0 | 1, broadleaf = false): THREE.BufferGeometry {
  const stone = new CarvedStone(0.05);
  stone.cylinder(0.26, 0.44, 3.7, lod === 0 ? 7 : 5, { y: 1.85 }, BARK[0]);
  const branchY = [3.1, 3.5, 3.8, 4.1];
  const branchCount = lod === 0 ? 4 : 2;
  for (let index = 0; index < branchCount; index++) {
    const angle = (index / branchCount) * Math.PI * 2 + 0.4;
    stone.cylinder(
      0.09,
      0.16,
      2.3,
      5,
      {
        x: Math.cos(angle) * 0.55,
        y: (branchY[index] ?? 3.4) + 0.85,
        z: Math.sin(angle) * 0.55,
        rotationZ: Math.cos(angle) * 0.55,
        rotationX: -Math.sin(angle) * 0.55,
      },
      BARK[1] ?? BARK[0],
    );
  }
  const clusters: readonly (readonly [number, number, number, number])[] =
    lod === 0
      ? [
          [0, 6.6, 0, 2.15],
          [1.75, 6.9, 0.5, 1.7],
          [-1.65, 6.7, -0.4, 1.75],
          [0.3, 7.5, 1.6, 1.5],
          [-0.4, 7.6, -1.6, 1.55],
          [0, 8.4, 0, 1.35],
          [1.1, 5.9, -1.3, 1.2],
          [-1.2, 6.0, 1.3, 1.15],
        ]
      : [
          [0, 6.8, 0, 2.3],
          [1.5, 7.0, 0.4, 1.7],
          [-0.4, 7.6, -1.4, 1.6],
        ];
  clusters.forEach(([x, y, z, radius], index) => {
    const palette = broadleaf ? BROADLEAF : index < 2 ? JACARANDA_GREEN : JACARANDA;
    stone.sphere(
      radius,
      {
        x,
        y,
        z,
        scaleY: 0.82,
        rotationY: index * 0.7,
      },
      palette[index % palette.length] ?? JACARANDA[0],
      lod === 0 ? 7 : 5,
      lod === 0 ? 5 : 4,
    );
  });
  const geometry = stone.build();
  if (geometry) geometry.name = broadleaf ? "tree-broadleaf" : "tree-jacaranda";
  return geometry ?? new THREE.BufferGeometry();
}

function stonePineGeometry(lod: 0 | 1): THREE.BufferGeometry {
  const stone = new CarvedStone(0.05);
  stone.cylinder(0.3, 0.62, 7.4, lod === 0 ? 7 : 5, { y: 3.7, rotationZ: 0.05 }, BARK[0]);
  stone.cylinder(
    0.14,
    0.24,
    2.6,
    5,
    {
      x: 0.6,
      y: 7.7,
      z: 0.2,
      rotationZ: -0.5,
    },
    BARK[2] ?? BARK[0],
  );
  const canopy: readonly (readonly [number, number, number, number])[] =
    lod === 0
      ? [
          [0, 9.2, 0, 3.9],
          [2.4, 8.9, 0.7, 2.9],
          [-2.5, 9.0, -0.5, 3.0],
          [0.4, 9.0, 2.6, 2.7],
          [-0.5, 9.1, -2.7, 2.6],
          [1.2, 8.7, -1.6, 2.3],
        ]
      : [
          [0, 9.2, 0, 4.1],
          [2.2, 9.0, 0.4, 2.7],
          [-2.1, 9.0, -0.6, 2.6],
        ];
  canopy.forEach(([x, y, z, radius], index) => {
    stone.sphere(
      radius,
      {
        x,
        y,
        z,
        scaleY: 0.42,
        rotationY: index * 0.5,
      },
      PINE[index % PINE.length] ?? PINE[0],
      lod === 0 ? 7 : 5,
      lod === 0 ? 4 : 3,
    );
  });
  const geometry = stone.build();
  if (geometry) geometry.name = "tree-stone-pine";
  return geometry ?? new THREE.BufferGeometry();
}

function eucalyptusGeometry(lod: 0 | 1): THREE.BufferGeometry {
  const stone = new CarvedStone(0.05);
  stone.cylinder(0.2, 0.38, 8.2, lod === 0 ? 7 : 5, { y: 4.1 }, PALE_BARK[0]);
  for (const side of [-1, 1]) {
    stone.cylinder(
      0.07,
      0.13,
      2.2,
      5,
      {
        x: side * 0.4,
        y: 8.1,
        z: side * 0.2,
        rotationZ: side * 0.32,
      },
      PALE_BARK[1] ?? PALE_BARK[0],
    );
  }
  const canopy: readonly (readonly [number, number, number, number, number])[] =
    lod === 0
      ? [
          [0, 10.2, 0, 2.5, 1.2],
          [1.6, 9.6, 0.5, 1.8, 1.5],
          [-1.7, 9.8, -0.4, 1.9, 1.4],
          [0.3, 8.6, -1.7, 1.6, 1.6],
          [-0.3, 11.2, 0.4, 1.5, 1.1],
        ]
      : [
          [0, 10.3, 0, 2.6, 1.25],
          [1.7, 9.7, 0.4, 1.8, 1.5],
        ];
  canopy.forEach(([x, y, z, radius, scaleY], index) => {
    stone.sphere(
      radius,
      {
        x,
        y,
        z,
        scaleY,
        scaleX: 0.9,
        rotationY: index * 0.6,
      },
      EUCALYPTUS[index % EUCALYPTUS.length] ?? EUCALYPTUS[0],
      lod === 0 ? 6 : 4,
      lod === 0 ? 5 : 3,
    );
  });
  const geometry = stone.build();
  if (geometry) geometry.name = "tree-eucalyptus";
  return geometry ?? new THREE.BufferGeometry();
}

const BUILDERS: Readonly<Record<TreeSpecies, (lod: 0 | 1) => THREE.BufferGeometry>> = {
  broadleaf: (lod) => jacarandaGeometry(lod, true),
  jacaranda: jacarandaGeometry,
  "stone-pine": stonePineGeometry,
  eucalyptus: eucalyptusGeometry,
};

function distantTree(species: TreeSpecies) {
  const stone = new CarvedStone(0.05);
  const pine = species === "stone-pine";
  const tall = pine || species === "eucalyptus";
  const height = pine ? 8.3 : tall ? 8.8 : 5.2;
  const trunk = species === "eucalyptus" ? PALE_BARK[0] : BARK[0];
  const leaves = pine ? PINE[0] : tall ? EUCALYPTUS[0] : BROADLEAF[0];
  stone.cylinder(0.22, 0.39, height, 4, { y: height / 2 }, trunk);
  stone.sphere(
    pine ? 4.7 : tall ? 3.2 : 3.3,
    { y: tall ? height + 1.1 : height + 1.7, scaleY: pine ? 0.43 : tall ? 1.2 : 0.77 },
    leaves,
    5,
    3,
  );
  return stone.build() ?? new THREE.BufferGeometry();
}

export function createTreeGeometry(species: TreeSpecies, lod: TreeLod = 0): THREE.BufferGeometry {
  if (lod === 2) return distantTree(species);
  return BUILDERS[species](lod);
}

export function createVegetationLibrary() {
  const models = new Map<string, THREE.BufferGeometry>();
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.92,
    flatShading: true,
  });
  return {
    material,
    geometry(species: TreeSpecies, lod: TreeLod) {
      const key = `${species}:${lod}`;
      let geometry = models.get(key);
      if (!geometry) {
        geometry = createTreeGeometry(species, lod);
        models.set(key, geometry);
      }
      return geometry;
    },
    dispose() {
      for (const geometry of models.values()) geometry.dispose();
      models.clear();
      material.dispose();
    },
  };
}

type VegetationLibrary = ReturnType<typeof createVegetationLibrary>;

function trianglesOf(geometry: THREE.BufferGeometry): number {
  const position = geometry.getAttribute("position");
  if (!position) return 0;
  return Math.round(geometry.index ? geometry.index.count / 3 : position.count / 3);
}

export function buildVegetation(
  instances: readonly TreeInstance[],
  options: VegetationOptions = {},
): BuiltVegetation {
  const started = performance.now();
  const lod = options.lod ?? 0;
  const library = options.library ?? createVegetationLibrary();
  const group = new THREE.Group();
  group.name = "vegetation";
  const meshes = new Map<TreeSpecies, THREE.InstancedMesh>();
  const grouped = new Map<TreeSpecies, TreeInstance[]>();
  for (const instance of instances) {
    const list = grouped.get(instance.species);
    if (list) list.push(instance);
    else grouped.set(instance.species, [instance]);
  }
  const dummy = new THREE.Object3D();
  for (const species of TREE_SPECIES) {
    const list = grouped.get(species);
    if (!list || list.length === 0) continue;
    const mesh = new THREE.InstancedMesh(
      library.geometry(species, lod),
      library.material,
      list.length,
    );
    mesh.name = `vegetation:${species}`;
    list.forEach((tree, index) => {
      dummy.position.set(tree.x, tree.y, tree.z);
      dummy.rotation.set(0, tree.heading, 0);
      dummy.scale.setScalar(tree.scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(index, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    meshes.set(species, mesh);
  }

  const buildMs = performance.now() - started;
  const computeStats = (activeLod: TreeLod): VegetationStats => {
    let triangles = 0;
    for (const mesh of meshes.values()) {
      triangles += trianglesOf(mesh.geometry) * mesh.count;
    }
    return {
      instances: instances.length,
      species: meshes.size,
      triangles,
      drawCalls: meshes.size,
      buildMs,
      lod: activeLod,
    };
  };

  let activeLod = lod;
  const setLod = (next: TreeLod) => {
    activeLod = next;
    for (const [species, mesh] of meshes) {
      mesh.geometry = library.geometry(species, next);
      mesh.computeBoundingSphere();
    }
  };

  const built: BuiltVegetation = {
    group,
    instances,
    get lod() {
      return activeLod;
    },
    get stats() {
      return computeStats(activeLod);
    },
    setLod,
  };

  enableShadows(group);
  if (!options.library) group.userData.ownedLibrary = library;
  return built;
}

export function disposeVegetation(vegetation: BuiltVegetation): void {
  const library = vegetation.group.userData.ownedLibrary as VegetationLibrary | undefined;
  vegetation.group.traverse((object) => {
    if (object instanceof THREE.InstancedMesh) object.dispose();
  });
  vegetation.group.removeFromParent();
  vegetation.group.clear();
  library?.dispose();
}
