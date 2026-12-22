import * as THREE from "three";
import { bakeSurfaces } from "../../../assets/surfaces";
import { kitMesh, type KitMaterials } from "./kit";

/** Monument sculpts from tools/blender/skyline.py, by part name. */
export type Sculpts = Readonly<Partial<Record<string, THREE.Object3D>>>;

/** Side of the square that shares one draw of a repeated part, in metres. */
const SECTION = 40;

export interface SculptSource {
  has(name: string): boolean;
  /** The part with its lighter version beyond `farMetres`, around its own origin. */
  model(name: string, farMetres: number): THREE.LOD;
  /** Copies of one part, in sections that turn lighter and drop out of view on their own. */
  rows(name: string, places: readonly THREE.Matrix4[], farMetres: number): THREE.LOD[];
  dispose(): void;
}

/** One landmark's use of the sculpts; dispose it with the landmark. */
export function sculptSource(sculpts: Sculpts, materials: KitMaterials): SculptSource {
  const made: { dispose(): void }[] = [];

  function geometry(name: string) {
    const part = sculpts[name];
    const surface = part && bakeSurfaces(part, () => ({ slot: "stone" })).get("stone");
    if (!surface) return undefined;
    made.push(surface.geometry);
    return surface.geometry;
  }
  function levels(farMetres: number, make: (suffix: string) => THREE.Mesh | undefined) {
    const lod = new THREE.LOD();
    const near = make("");
    const far = make("-far");
    if (near) lod.addLevel(near, 0);
    if (far) lod.addLevel(far, farMetres, 0.05);
    return lod;
  }

  return {
    has: (name) => sculpts[name] !== undefined,
    model: (name, farMetres) =>
      levels(farMetres, (suffix) => {
        const shape = geometry(name + suffix);
        return shape && kitMesh(shape, materials.matte, name + suffix);
      }),
    rows(name, places, farMetres) {
      const near = geometry(name);
      const far = geometry(`${name}-far`);
      const sections = new Map<string, THREE.Matrix4[]>();
      for (const place of places) {
        const cell = [12, 14].map((i) => Math.floor(place.elements[i]! / SECTION)).join();
        sections.set(cell, [...(sections.get(cell) ?? []), place]);
      }
      return [...sections.values()].map((section) => {
        const centre = new THREE.Vector3();
        for (const place of section)
          centre.add(new THREE.Vector3().setFromMatrixPosition(place).divideScalar(section.length));
        const back = new THREE.Matrix4().makeTranslation(-centre.x, -centre.y, -centre.z);
        const lod = levels(farMetres, (suffix) => {
          const shape = suffix ? far : near;
          if (!shape) return undefined;
          const mesh = new THREE.InstancedMesh(shape, materials.matte, section.length);
          section.forEach((place, index) => mesh.setMatrixAt(index, back.clone().multiply(place)));
          mesh.computeBoundingSphere();
          mesh.name = name + suffix;
          mesh.castShadow = mesh.receiveShadow = true;
          made.push(mesh);
          return mesh;
        });
        lod.position.copy(centre);
        return lod;
      });
    },
    dispose() {
      for (const item of made) item.dispose();
    },
  };
}
