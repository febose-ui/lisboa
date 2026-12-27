import * as THREE from "three";
import { loadCityModel, type CityModel } from "../../../assets/city-models";
import { bakeSurfaces } from "../../../assets/surfaces";
import { kitMesh } from "./kit";

/** Baked, vertex-coloured parts of one Blender model, by object name. */
export type Sculpts = ReadonlyMap<string, THREE.BufferGeometry>;

/** Side of the square that shares one draw of a repeated part, in metres. */
const SECTION = 48;

const pending = new Map<CityModel, Promise<Sculpts | undefined>>();
const ready = new Map<CityModel, Sculpts>();

/**
 * `?models=0` keeps every procedural stand-in, for side-by-side captures and
 * for checking the fallback on a real renderer.
 */
export const sculptsEnabled = () =>
  typeof location === "undefined" || new URLSearchParams(location.search).get("models") !== "0";

/** Bakes each named part of a loaded model into one vertex-coloured geometry. */
export function bakeSculpts(root: THREE.Object3D): Map<string, THREE.BufferGeometry> {
  const parts = new Map<string, THREE.BufferGeometry>();
  for (const part of root.children) bakePart(parts, part);
  return parts;
}

function bakePart(parts: Map<string, THREE.BufferGeometry>, part: THREE.Object3D) {
  const surface = bakeSurfaces(part, () => ({ slot: "all" })).get("all");
  if (surface) parts.set(part.name, surface.geometry);
}

/** A pause between parts, so a large model never holds a whole frame. */
const breathe = () =>
  new Promise<void>((resolve) => {
    if (typeof requestIdleCallback === "function")
      requestIdleCallback(() => resolve(), { timeout: 60 });
    else setTimeout(resolve, 0);
  });

/** Sculpts that have already arrived, for builders that cannot wait. */
export const readySculpts = (name: CityModel): Sculpts | undefined => ready.get(name);

/**
 * Fetches and bakes a model once. The baked parts stay in memory and are shared
 * by every rebuild; a landmark that unloads only frees their GPU buffers.
 */
export function loadSculpts(name: CityModel): Promise<Sculpts | undefined> {
  if (!sculptsEnabled()) return Promise.resolve(undefined);
  const known = pending.get(name);
  if (known) return known;
  const baking = loadCityModel(name)
    .then(async (root) => {
      if (!root) {
        pending.delete(name);
        return undefined;
      }
      const parts = new Map<string, THREE.BufferGeometry>();
      for (const part of [...root.children]) {
        await breathe();
        bakePart(parts, part);
      }
      ready.set(name, parts);
      return parts;
    })
    .catch((error: unknown) => {
      pending.delete(name);
      console.warn(`Keeping the fallback for ${name}`, error);
      return undefined;
    });
  pending.set(name, baking);
  return baking;
}

export interface SculptSource {
  has(name: string): boolean;
  acquire(name: string): THREE.BufferGeometry | undefined;
  /**
   * The part with its lighter `-far` version beyond `farMetres`, around its own
   * origin. The switch has hysteresis, like the D. José monument's.
   */
  model(name: string, material: THREE.Material, farMetres: number): THREE.LOD;
  /** Copies of one part, in sections that turn lighter and leave the view on their own. */
  rows(
    name: string,
    material: THREE.Material,
    places: readonly THREE.Matrix4[],
    farMetres: number,
  ): THREE.LOD[];
  /** Frees the GPU buffers this landmark used. */
  dispose(): void;
}

const LOD_HYSTERESIS = 0.08;
const users = new WeakMap<THREE.BufferGeometry, number>();

/** One landmark's use of the sculpts; dispose it with the landmark. */
export function sculptSource(parts: Sculpts): SculptSource {
  const used = new Set<THREE.BufferGeometry>();
  const instances = new Set<THREE.InstancedMesh>();

  function geometry(name: string) {
    const shape = parts.get(name);
    if (shape && !used.has(shape)) {
      used.add(shape);
      users.set(shape, (users.get(shape) ?? 0) + 1);
    }
    return shape;
  }
  function levels(farMetres: number, make: (suffix: string) => THREE.Mesh | undefined) {
    const lod = new THREE.LOD();
    const near = make("");
    const far = make("-far");
    if (near) lod.addLevel(near, 0);
    if (far) lod.addLevel(far, near ? farMetres : 0, LOD_HYSTERESIS);
    lod.userData.farMetres = farMetres;
    return lod;
  }

  return {
    has: (name) => parts.has(name),
    acquire: geometry,
    model: (name, material, farMetres) => {
      const lod = levels(farMetres, (suffix) => {
        const shape = geometry(name + suffix);
        return shape && kitMesh(shape, material, name + suffix);
      });
      lod.name = name;
      return lod;
    },
    rows(name, material, places, farMetres) {
      const sections = new Map<string, THREE.Matrix4[]>();
      for (const place of places) {
        const cell = [12, 14].map((i) => Math.floor(place.elements[i]! / SECTION)).join();
        const section = sections.get(cell);
        if (section) section.push(place);
        else sections.set(cell, [place]);
      }
      return [...sections.values()].map((section) => {
        const centre = new THREE.Vector3();
        const point = new THREE.Vector3();
        for (const place of section)
          centre.addScaledVector(point.setFromMatrixPosition(place), 1 / section.length);
        const back = new THREE.Matrix4().makeTranslation(-centre.x, -centre.y, -centre.z);
        const lod = levels(farMetres, (suffix) => {
          const shape = geometry(name + suffix);
          if (!shape) return undefined;
          const mesh = new THREE.InstancedMesh(shape, material, section.length);
          section.forEach((place, index) => mesh.setMatrixAt(index, back.clone().multiply(place)));
          mesh.computeBoundingBox();
          mesh.computeBoundingSphere();
          mesh.name = name + suffix;
          mesh.castShadow = mesh.receiveShadow = true;
          instances.add(mesh);
          return mesh;
        });
        lod.name = `${name}:row`;
        lod.position.copy(centre);
        return lod;
      });
    },
    dispose() {
      for (const instance of instances) instance.dispose();
      instances.clear();
      for (const item of used) {
        const remaining = users.get(item)! - 1;
        if (remaining) users.set(item, remaining);
        else {
          users.delete(item);
          item.dispose();
        }
      }
      used.clear();
    },
  };
}

/** Scales every detail switch under `root` by the preset's LOD multiplier. */
export function setSculptDetail(root: THREE.Object3D, multiplier: number) {
  root.traverse((object) => {
    if (!(object instanceof THREE.LOD) || object.levels.length < 2) return;
    const distances = object.userData.distances as number[] | undefined;
    if (distances) {
      object.levels.forEach((level, i) => {
        level.distance = distances[i]! * multiplier;
      });
      return;
    }
    const base = object.userData.farMetres as number | undefined;
    if (base) object.levels[1]!.distance = base * multiplier;
  });
}
