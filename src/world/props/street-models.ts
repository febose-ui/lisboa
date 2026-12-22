import type { BufferGeometry, Object3D } from "three";
import { bakeSurfaces } from "../../assets/surfaces";

/** Pieces sculpted by tools/blender/street.py. Lit parts are named `<piece>-glass`. */
export const STREET_MODELS = [
  "lamp",
  "lamp-glass",
  "street-lamp",
  "street-lamp-glass",
  "signal",
  "signal-glass",
  "bench",
  "bin",
  "bollard",
  "kiosk",
  "kiosk-glass",
  // Distance levels of the pieces above.
  "lamp-1",
  "lamp-2",
  "street-lamp-1",
  "signal-1",
  "signal-2",
  "bench-1",
  "bench-2",
  "bin-1",
  "bin-2",
  "bollard-1",
  "bollard-2",
  "kiosk-1",
  "kiosk-2",
] as const;

export type StreetModel = (typeof STREET_MODELS)[number];

const models = new Map<StreetModel, BufferGeometry>();

/** Installs the sculpts; a missing piece keeps its procedural stand-in. */
export function registerStreetModels(root: Object3D): void {
  for (const geometry of models.values()) geometry.dispose();
  models.clear();
  for (const name of STREET_MODELS) {
    const part = root.getObjectByName(name);
    const surface = part && bakeSurfaces(part, () => ({ slot: name })).get(name);
    if (surface) models.set(name, surface.geometry);
  }
}

/** A copy the caller owns and disposes. */
export function streetModel(name: StreetModel): BufferGeometry | undefined {
  return models.get(name)?.clone();
}
