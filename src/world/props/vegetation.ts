import * as THREE from "three";
import type { GeoArea, TerrainSampler, Vec2 } from "../../contracts";
import { enableShadows } from "../landmarks/stone";
import {
  createFoliageDepthMaterial,
  createFoliageMaterial,
  lodFade,
  type LodFade,
} from "./foliage-material";
import { createTreeTexture } from "./tree-atlas";
import { treeGeometry } from "./tree-model";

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
  /** Dithered cross-fade between LODs, in milliseconds; 0 switches at once. */
  readonly crossFadeMs?: number;
  /**
   * Coarsest LOD that still casts shadows (R9.4: LOD1 is the cheap shadow
   * proxy); -1 casts none. The shadow cross-fades with the mesh.
   */
  readonly shadowMaxLod?: TreeLod | -1;
}

export interface BuiltVegetation {
  readonly group: THREE.Group;
  readonly instances: readonly TreeInstance[];
  readonly lod: TreeLod;
  readonly stats: VegetationStats;
  /** True while an LOD cross-fade is running; call stepFade every frame. */
  readonly fading: boolean;
  setLod(lod: TreeLod, nowMs?: number): void;
  stepFade(nowMs: number): void;
}

/** Fade progress 0..1 for a cross-fade that started at `startMs`. */
export function crossFadeProgress(startMs: number, nowMs: number, durationMs: number) {
  if (!(durationMs > 0)) return 1;
  return Math.min(1, Math.max(0, (nowMs - startMs) / durationMs));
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
  const material = createFoliageMaterial(texture);
  const depthMaterial = createFoliageDepthMaterial(texture);
  return {
    material,
    depthMaterial,
    /** A shadow material for one fading mesh; it shares the depth program. */
    fadeDepthMaterial(fade: LodFade) {
      return createFoliageDepthMaterial(texture, fade);
    },
    /** A material for one fading mesh; it shares the foliage program. */
    fadeMaterial(fade: LodFade) {
      return createFoliageMaterial(texture, fade);
    },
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
      depthMaterial.dispose();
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
    mesh.customDepthMaterial = library.depthMaterial;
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
  const crossFadeMs = Math.max(0, options.crossFadeMs ?? 0);
  const shadowMaxLod = options.shadowMaxLod ?? 0;
  const casts = (level: TreeLod) => level <= shadowMaxLod;
  // During a cross-fade each species draws its previous LOD from a ghost that
  // shares the instance buffers, dithered out as the new LOD dithers in.
  const ghosts = new Map<TreeSpecies, THREE.InstancedMesh>();
  let fade: { start: number; incoming: LodFade; outgoing: LodFade } | undefined;
  let fadeMaterials: THREE.Material[] = [];
  const finishFade = () => {
    if (!fade) return;
    for (const [species, mesh] of meshes) {
      mesh.material = library.material;
      mesh.customDepthMaterial = library.depthMaterial;
      const ghost = ghosts.get(species);
      if (ghost) ghost.visible = false;
    }
    for (const material of fadeMaterials) material.dispose();
    fadeMaterials = [];
    fade = undefined;
  };
  const setLod = (next: TreeLod, nowMs = performance.now()) => {
    if (activeLod === next) return;
    finishFade();
    const previous = activeLod;
    activeLod = next;
    const crossFade = crossFadeMs > 0;
    if (crossFade) {
      const incoming = lodFade(0, 0);
      const outgoing = lodFade(0, 1);
      const inMaterial = library.fadeMaterial(incoming);
      const outMaterial = library.fadeMaterial(outgoing);
      const inDepth = library.fadeDepthMaterial(incoming);
      const outDepth = library.fadeDepthMaterial(outgoing);
      fadeMaterials = [inMaterial, outMaterial, inDepth, outDepth];
      fade = { start: nowMs, incoming, outgoing };
      for (const [species, mesh] of meshes) {
        let ghost = ghosts.get(species);
        if (!ghost) {
          ghost = new THREE.InstancedMesh(mesh.geometry, outMaterial, mesh.count);
          ghost.name = `${mesh.name}:fading`;
          ghost.instanceMatrix = mesh.instanceMatrix;
          ghost.instanceColor = mesh.instanceColor;
          ghost.receiveShadow = true;
          ghosts.set(species, ghost);
          group.add(ghost);
        }
        ghost.geometry = library.geometry(species, previous);
        ghost.material = outMaterial;
        ghost.customDepthMaterial = outDepth;
        ghost.castShadow = casts(previous);
        ghost.boundingSphere = mesh.boundingSphere;
        ghost.visible = true;
        mesh.material = inMaterial;
        mesh.customDepthMaterial = inDepth;
      }
    }
    for (const [species, mesh] of meshes) {
      mesh.castShadow = casts(next);
      mesh.geometry = library.geometry(species, next);
      mesh.computeBoundingSphere();
    }
  };
  const stepFade = (nowMs: number) => {
    if (!fade) return;
    const progress = crossFadeProgress(fade.start, nowMs, crossFadeMs);
    fade.incoming.fade.value = progress;
    fade.outgoing.fade.value = progress;
    if (progress >= 1) finishFade();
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
    get fading() {
      return fade !== undefined;
    },
    setLod,
    stepFade,
  };

  enableShadows(group);
  for (const mesh of meshes.values()) mesh.castShadow = casts(activeLod);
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
