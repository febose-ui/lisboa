import * as THREE from "three";
import type { GeoArea, TerrainSampler, Vec2 } from "../../contracts";
import { enableShadows } from "../landmarks/stone";
import { createTreeTexture, treeGeometry } from "./tree-model";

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

export function createTreeGeometry(species: TreeSpecies, lod: TreeLod = 0): THREE.BufferGeometry {
  return treeGeometry(species, lod);
}

export function createVegetationLibrary() {
  const models = new Map<string, THREE.BufferGeometry>();
  const texture = createTreeTexture();
  const material = new THREE.MeshLambertMaterial({
    vertexColors: true,
    map: texture,
    alphaTest: 0.44,
    side: THREE.DoubleSide,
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
      texture.dispose();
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
  const tint = new THREE.Color();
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
      // The shared species geometry is one morph; per-instance variety comes
      // from the transform. A slight lean, a vertical stretch traded against
      // the crown width and a free heading make rows of one species read as
      // individual trees. Variation is a pure hash of the mapped position, so
      // streams and reloads are stable and the trunk base stays planted.
      const vary = mulberry32(
        (Math.imul(Math.round(tree.x * 13), 0x9e3779b1) ^
          Math.imul(Math.round(tree.z * 17), 0x85ebca77)) >>>
          0,
      );
      const lean = (vary() - 0.5) * 0.07;
      const leanAzimuth = vary() * Math.PI * 2;
      const heightStretch = 0.9 + vary() * 0.22;
      const widthStretch = 0.94 + vary() * 0.12;
      dummy.position.set(tree.x, tree.y, tree.z);
      dummy.rotation.set(0, tree.heading, 0);
      dummy.rotateOnWorldAxis(
        new THREE.Vector3(Math.cos(leanAzimuth), 0, Math.sin(leanAzimuth)),
        lean,
      );
      dummy.scale.set(
        (tree.scale * widthStretch) / Math.sqrt(heightStretch),
        tree.scale * heightStretch,
        (tree.scale * widthStretch) / Math.sqrt(heightStretch),
      );
      dummy.updateMatrix();
      mesh.setMatrixAt(index, dummy.matrix);
      // Sun exposure and soil vary tree to tree: tint the whole instance a
      // little greener or more olive without ever reaching the bark browns.
      const warmth = vary();
      tint.setRGB(0.82 + vary() * 0.26, 0.88 + vary() * 0.22, 0.78 + warmth * 0.24);
      mesh.setColorAt(index, tint);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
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
    if (activeLod === next) return;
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
