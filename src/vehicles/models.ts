import { BufferAttribute, Mesh, type BufferGeometry, type Material, type Object3D } from "three";
import { bakeSurfaces } from "../assets/surfaces";
import type { VehicleType } from "../contracts";

/** Clear panes need blending; everything else on a vehicle is one draw. */
export type VehicleSurface = "solid" | "glass";
export type VehicleParts = ReadonlyMap<VehicleSurface, BufferGeometry>;

export interface VehicleModel {
  readonly body: VehicleParts;
  readonly wheel: VehicleParts;
  readonly driver?: VehicleParts;
  /** No interior or shut lines, dark windows. */
  readonly bodyMid?: VehicleParts;
  readonly wheelMid?: VehicleParts;
  readonly driverMid?: VehicleParts;
  /** One small mesh with the wheels fused in. */
  readonly bodyFar?: VehicleParts;
  readonly driverFar?: VehicleParts;
}

/** What the `finish` attribute's last channel tells the shader about a vertex. */
export const FINISH_ROLE = {
  plain: 0,
  paint: 1,
  roof: 2,
  headlight: 3,
  taillight: 4,
  lacquer: 5,
} as const;

interface Finish {
  readonly roughness: number;
  readonly metalness: number;
  /** Share of the reflection environment, 0 to 1. */
  readonly shine: number;
  readonly role: keyof typeof FINISH_ROLE;
}

const MATTE: Finish = { roughness: 0.78, metalness: 0, shine: 0.1, role: "plain" };
const FINISHES: Readonly<Record<string, Finish>> = {
  body: { roughness: 0.3, metalness: 0.25, shine: 1, role: "paint" },
  roof: { roughness: 0.3, metalness: 0.25, shine: 1, role: "roof" },
  enamel: { roughness: 0.3, metalness: 0.1, shine: 1, role: "lacquer" },
  helmet: { roughness: 0.3, metalness: 0, shine: 0.8, role: "lacquer" },
  chrome: { roughness: 0.2, metalness: 1, shine: 0.95, role: "plain" },
  alloy: { roughness: 0.34, metalness: 0.9, shine: 0.95, role: "plain" },
  pane: { roughness: 0.08, metalness: 0.3, shine: 1, role: "plain" },
  accent: { roughness: 0.25, metalness: 0, shine: 0.6, role: "plain" },
  amber: { roughness: 0.2, metalness: 0, shine: 0.7, role: "plain" },
  reverse: { roughness: 0.2, metalness: 0, shine: 0.7, role: "plain" },
  headlight: { roughness: 0.12, metalness: 0, shine: 1, role: "headlight" },
  taillight: { roughness: 0.2, metalness: 0, shine: 0.7, role: "taillight" },
  trim: { roughness: 0.62, metalness: 0, shine: 0.25, role: "plain" },
};

const models = new Map<VehicleType, VehicleModel>();

function readPart(root: Object3D, name: string): VehicleParts | undefined {
  const part = root.getObjectByName(name);
  if (!part) return undefined;
  part.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    const geometry = object.geometry as BufferGeometry;
    const finish = FINISHES[(object.material as Material).name] ?? MATTE;
    const count = geometry.getAttribute("position").count;
    const data = new Uint8Array(count * 4);
    for (let index = 0; index < count; index++) {
      data[index * 4] = Math.round(finish.roughness * 255);
      data[index * 4 + 1] = Math.round(finish.metalness * 255);
      data[index * 4 + 2] = Math.round(finish.shine * 255);
      data[index * 4 + 3] = FINISH_ROLE[finish.role];
    }
    geometry.setAttribute("finish", new BufferAttribute(data, 4, true));
  });
  const surfaces = bakeSurfaces<VehicleSurface>(
    part,
    (material) => ({
      slot: material === "glass" ? "glass" : "solid",
      // The livery is the game's to choose, so its colour stays out of the vertices.
      repaint: material === "body" || material === "roof",
    }),
    ["finish"],
  );
  return new Map(Array.from(surfaces, ([slot, { geometry }]) => [slot, geometry]));
}

/**
 * Installs a Blender model (tools/blender/cars.py) for a vehicle type. Types
 * without one keep the procedural body.
 */
export function registerVehicleModel(type: VehicleType, root: Object3D): void {
  const body = readPart(root, type);
  const wheel = readPart(root, "wheel");
  if (!body || !wheel) throw new Error(`The ${type} model has no body or wheel`);
  models.set(type, {
    body,
    wheel,
    driver: readPart(root, "driver"),
    bodyMid: readPart(root, `${type}-mid`),
    wheelMid: readPart(root, "wheel-mid"),
    driverMid: readPart(root, "driver-mid"),
    bodyFar: readPart(root, `${type}-far`),
    driverFar: readPart(root, "driver-far"),
  });
}

export function vehicleModel(type: VehicleType): VehicleModel | undefined {
  return models.get(type);
}

export function clearVehicleModels(): void {
  for (const model of models.values()) {
    for (const parts of Object.values(model) as (VehicleParts | undefined)[]) {
      for (const geometry of parts?.values() ?? []) geometry.dispose();
    }
  }
  models.clear();
}
