import type { VehicleSpec } from "./specs";

/** What a bullet met on a car. `engine` is bodywork with the engine behind it. */
export type VehiclePart = "body" | "engine" | "glass" | "lamp" | "tyre" | "wheel" | "rider";

/** Integrity lost per hit, as a multiple of the weapon's panel damage. */
const WEAR: Readonly<Record<VehiclePart, number>> = {
  body: 1,
  engine: 4,
  glass: 0.25,
  lamp: 0.25,
  tyre: 0.25,
  wheel: 0.5,
  rider: 0,
};

export function bulletWear(part: VehiclePart, panelDamage: number) {
  return WEAR[part] * panelDamage;
}

/** Rolling radius and grip left on a burst tyre, and the drag of its carcass. */
export const FLAT_TYRE = { radius: 0.76, grip: 0.55, drag: 0.045 } as const;

/** Is this chassis-space point on the panels around the engine? */
export function overEngine(
  spec: Pick<VehicleSpec, "type" | "halfExtents">,
  point: { readonly y: number; readonly z: number },
) {
  const along = point.z / spec.halfExtents.z;
  switch (spec.type) {
    case "motorbike":
      return Math.abs(along) < 0.45 && point.y < 0.15;
    case "tuktuk":
    case "bus":
      return along > 0.72 && point.y < 0.6;
    case "van":
      return along < -0.7 && point.y < 0.45;
    default:
      return along < -0.45 && point.y < 0.45;
  }
}
