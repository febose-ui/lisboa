import * as THREE from "three";
import { bakeSurfaces } from "../../assets/surfaces";

type Slot = "painted" | "metal" | "glass" | "lamp" | "cabin";

const METALS = new Set(["chrome", "steel", "brass"]);

function slotOf(name: string): Slot {
  if (name === "glass") return "glass";
  if (name === "headlight") return "lamp";
  if (name.startsWith("cabin-")) return "cabin";
  return METALS.has(name) ? "metal" : "painted";
}

export interface SculptedVehicle {
  /** Another copy for the fleet; copies share geometry and materials. */
  copy(): THREE.Object3D;
  /** 0 by day, 1 at night: headlamps, route boards and the light inside. */
  setLamps(lamps: number): void;
  dispose(): void;
}

/**
 * A vehicle from tools/blender/transit.py: `name` close up, `name-far` beyond
 * `farMetres` as one mesh with dark windows.
 */
export function sculptedVehicle(
  root: THREE.Object3D,
  name: string,
  { farMetres, shadows = false }: { farMetres: number; shadows?: boolean },
): SculptedVehicle | undefined {
  const near = root.getObjectByName(name);
  if (!near) return undefined;
  const lit: { material: THREE.MeshStandardMaterial; day: number; night: number }[] = [];
  const owned: { dispose(): void }[] = [];

  function level(part: THREE.Object3D, slots: (material: string) => Slot) {
    const group = new THREE.Group();
    for (const [slot, { geometry }] of bakeSurfaces(part, (material) => ({
      slot: slots(material),
    }))) {
      const glass = slot === "glass";
      const material = new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: glass ? 0.08 : slot === "metal" ? 0.35 : 0.46,
        metalness: slot === "metal" ? 0.7 : 0,
        transparent: glass,
        opacity: glass ? 0.42 : 1,
      });
      if (slot === "lamp") {
        material.emissive.set("#ffe2ad");
        lit.push({ material, day: 0.35, night: 1.1 });
      } else if (slot === "cabin") {
        material.emissive.set("#ffb765");
        lit.push({ material, day: 0, night: 0.17 });
      }
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = `${name}:${slot}`;
      mesh.castShadow = shadows && !glass;
      mesh.receiveShadow = true;
      owned.push(geometry, material);
      group.add(mesh);
    }
    return group;
  }

  const object = new THREE.LOD();
  object.addLevel(level(near, slotOf), 0);
  const far = root.getObjectByName(`${name}-far`);
  if (far)
    object.addLevel(
      level(far, (material) => (slotOf(material) === "lamp" ? "lamp" : "painted")),
      farMetres,
      0.06,
    );
  return {
    copy: () => object.clone(),
    setLamps(lamps) {
      for (const { material, day, night } of lit)
        material.emissiveIntensity = day + (night - day) * lamps;
    },
    dispose() {
      for (const item of owned) item.dispose();
    },
  };
}
