import {
  Color,
  Float32BufferAttribute,
  Mesh,
  type BufferAttribute,
  type BufferGeometry,
  type InterleavedBufferAttribute,
  type MeshStandardMaterial,
  type Object3D,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export interface Surface {
  readonly geometry: BufferGeometry;
  /** Base colour of the first source material, for slots painted at runtime. */
  readonly color: Color;
}

export interface SurfaceSlot<Slot extends string> {
  readonly slot: Slot;
  /** Leave the base colour out of the vertices so the game can repaint it. */
  readonly repaint?: boolean;
}

type Attribute = BufferAttribute | InterleavedBufferAttribute;

/**
 * Collapses a Blender model into one geometry per shading slot.
 *
 * The sculpts carry a dozen flat-coloured materials and baked occlusion in
 * COLOR_0. Multiplying each base colour into the vertices keeps the look and
 * turns dozens of draw calls per object into a handful.
 */
export function bakeSurfaces<Slot extends string>(
  root: Object3D,
  slotOf: (material: string) => SurfaceSlot<Slot>,
  extras: readonly string[] = [],
): Map<Slot, Surface> {
  const groups = new Map<Slot, { parts: BufferGeometry[]; color: Color }>();
  root.updateWorldMatrix(true, true);
  root.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    const material = object.material as MeshStandardMaterial;
    const { slot, repaint = false } = slotOf(material.name);
    const source = (object.geometry as BufferGeometry).clone().applyMatrix4(object.matrixWorld);
    const occlusion = source.getAttribute("color") as Attribute | undefined;
    const count = source.getAttribute("position").count;
    const colors = new Float32Array(count * 3);
    const { r, g, b } = repaint ? { r: 1, g: 1, b: 1 } : material.color;
    for (let index = 0; index < count; index++) {
      colors[index * 3] = r * (occlusion?.getX(index) ?? 1);
      colors[index * 3 + 1] = g * (occlusion?.getY(index) ?? 1);
      colors[index * 3 + 2] = b * (occlusion?.getZ(index) ?? 1);
    }
    source.setAttribute("color", new Float32BufferAttribute(colors, 3));
    const keep = new Set(["position", "normal", "color", ...extras]);
    for (const name of Object.keys(source.attributes)) {
      if (!keep.has(name)) source.deleteAttribute(name);
    }
    const group = groups.get(slot);
    if (group) group.parts.push(source);
    else groups.set(slot, { parts: [source], color: material.color.clone() });
  });
  const surfaces = new Map<Slot, Surface>();
  for (const [slot, { parts, color }] of groups) {
    const geometry = mergeGeometries(parts, false);
    for (const part of parts) part.dispose();
    if (!geometry) throw new Error(`Model surfaces for "${slot}" could not be merged`);
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    surfaces.set(slot, { geometry, color });
  }
  return surfaces;
}
