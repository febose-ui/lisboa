import * as THREE from "three";
import { loadCityModel, type CityModel } from "../../assets/city-models";
import { bakeSurfaces } from "../../assets/surfaces";
import { markMoving } from "../../rendering/motion-vectors";

/**
 * The Blender transit models (tools/blender/glb/transit.py and funicular.py),
 * baked into one mesh per shading slot. Every car of a model shares geometry,
 * and every model shares these materials.
 */
type Slot = "painted" | "metal" | "glass" | "lamp" | "cabin";
export type TransitModel = Extract<CityModel, "tram" | "ferry" | "gloria" | "lavra" | "bica">;

const METALS = new Set(["chrome", "steel", "brass"]);

function slotOf(name: string): Slot {
  if (name === "glass") return "glass";
  if (name === "headlight") return "lamp";
  if (name.startsWith("cabin-")) return "cabin";
  return METALS.has(name) ? "metal" : "painted";
}

export function createSculptMaterials() {
  const surface = (roughness: number, metalness = 0, emissive?: string) =>
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness,
      metalness,
      ...(emissive ? { emissive, emissiveIntensity: 0 } : {}),
    });
  const materials: Record<Slot, THREE.MeshStandardMaterial> = {
    painted: surface(0.48, 0, "#ffe3b6"),
    metal: surface(0.35, 0.7),
    lamp: surface(0.46, 0, "#ffe2ad"),
    cabin: surface(0.55, 0, "#ffb765"),
    // The same recipe as the procedural tram's panes: clear from the cab.
    glass: new THREE.MeshStandardMaterial({
      color: "#7398a0",
      roughness: 0.14,
      metalness: 0.18,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
    }),
  };
  materials.painted.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <emissivemap_fragment>",
      "#include <emissivemap_fragment>\ntotalEmissiveRadiance *= diffuseColor.rgb * (0.65 + 0.35 * inverseTransformDirection(normal, viewMatrix).y);",
    );
  };
  return {
    ...materials,
    /** 0 by day, 1 at night: headlamps, route boards and the light inside. */
    setLamps(lamps: number) {
      materials.lamp.emissiveIntensity = 0.35 + 0.75 * lamps;
      materials.painted.emissiveIntensity = 0.085 * lamps;
      materials.cabin.emissiveIntensity = 0.17 * lamps;
    },
    dispose() {
      for (const material of Object.values(materials)) material.dispose();
    },
  };
}
export type SculptMaterials = ReturnType<typeof createSculptMaterials>;

/** A finished car: put `object` in the vehicle group; its -Z end leads (or is downhill). */
export interface SculptedCar {
  readonly object: THREE.LOD;
  /** Stands a funicular's cabins upright on a frame pitched by `pitch` (nose down negative). */
  level(pitch: number): void;
}

/** Camera distances beyond which the single-mesh version takes over. */
const FAR_METRES = { tram: 70, ferry: 260, gloria: 55, lavra: 55, bica: 55 } as const;
/** The steps between cabins close up on the flat and open on the steepest street. */
const MAX_LEAN = 0.31;

interface Kit {
  car(lodScale?: () => number): SculptedCar;
  dispose(): void;
}

/** Bakes a loaded model once; undefined when it lacks the expected parts. */
export function bakeTransitModel(
  root: THREE.Object3D,
  name: TransitModel,
  materials: SculptMaterials,
  shadows: boolean,
): Kit | undefined {
  const body = root.getObjectByName(name);
  if (!body) return undefined;
  const geometries: THREE.BufferGeometry[] = [];

  function bake(part: THREE.Object3D, slots: (material: string) => Slot, upright = false) {
    let source = part;
    if (upright) {
      // Bake a cabin around its own floor centre, which it turns about.
      source = part.clone(true);
      source.position.set(0, 0, 0);
      source.rotation.set(0, 0, 0);
    }
    const group = new THREE.Group();
    for (const [slot, { geometry }] of bakeSurfaces(source, (material) => ({
      slot: slots(material),
    }))) {
      const mesh = new THREE.Mesh(geometry, materials[slot]);
      mesh.name = `${name}:${slot}`;
      mesh.castShadow = shadows && slot !== "glass";
      mesh.receiveShadow = true;
      geometries.push(geometry);
      group.add(mesh);
    }
    return group;
  }

  const near = bake(body, slotOf);
  const cabins = [0, 1, 2].flatMap((index) => {
    const part = root.getObjectByName(`${name}-cabin-${index}`);
    if (!part) return [];
    // Small brass fittings join the paint, so a car is not a dozen draws.
    const cabin = bake(part, (m) => (METALS.has(m) ? "painted" : slotOf(m)), true);
    cabin.position.copy(part.position);
    cabin.rotation.copy(part.rotation);
    return [cabin];
  });
  const distant = root.getObjectByName(`${name}-far`);
  const far =
    distant && bake(distant, (m) => (slotOf(m) === "lamp" && name !== "bica" ? "lamp" : "painted"));

  return {
    car(lodScale) {
      const object = new THREE.LOD();
      const detailed = near.clone();
      const standing = cabins.map((cabin) => {
        const copy = cabin.clone();
        detailed.add(copy);
        return copy;
      });
      object.addLevel(detailed, 0);
      const farDistance = () => FAR_METRES[name] * (lodScale?.() ?? 1);
      if (far) object.addLevel(far.clone(), farDistance(), 0.06);
      markMoving(object);
      return {
        object,
        level(pitch) {
          const distant = object.levels[1];
          if (distant) distant.distance = farDistance();
          const lean = Math.max(0, Math.min(MAX_LEAN, -pitch));
          for (const cabin of standing) cabin.rotation.x = lean;
        },
      };
    },
    dispose() {
      for (const geometry of geometries) geometry.dispose();
    },
  };
}

/** After a failed download the fallback stays up this long before another try. */
const RETRY_MS = 30_000;

/**
 * Loads each model the first time one of its vehicles comes near. Until then,
 * and whenever a file cannot be fetched, callers keep their procedural model.
 */
export function createSculptLibrary(
  options: { shadows: boolean; lodScale?: () => number },
  load: (name: TransitModel) => Promise<THREE.Object3D | undefined> = loadCityModel,
) {
  const materials = createSculptMaterials();
  materials.setLamps(0);
  const kits = new Map<TransitModel, Kit>();
  const waiting = new Map<TransitModel, number>();
  let disposed = false;

  return {
    setLamps: materials.setLamps,
    /** A new car of `name`, or undefined while its model is still on the way. */
    car(name: TransitModel): SculptedCar | undefined {
      const kit = kits.get(name);
      if (kit) return kit.car(options.lodScale);
      if ((waiting.get(name) ?? 0) > performance.now()) return undefined;
      waiting.set(name, Infinity);
      void load(name).then((root) => {
        if (disposed) return;
        const baked = root && bakeTransitModel(root, name, materials, options.shadows);
        if (baked) kits.set(name, baked);
        else waiting.set(name, performance.now() + RETRY_MS);
      });
      return undefined;
    },
    dispose() {
      disposed = true;
      for (const kit of kits.values()) kit.dispose();
      materials.dispose();
    },
  };
}
export type SculptLibrary = ReturnType<typeof createSculptLibrary>;
