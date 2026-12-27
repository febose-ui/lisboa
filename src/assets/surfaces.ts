import {
  Color,
  BufferAttribute,
  BufferGeometry,
  Mesh,
  type InterleavedBufferAttribute,
  type MeshStandardMaterial,
  type Object3D,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { setStaticBounds } from "./static-bounds";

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

function transformable(attribute: Attribute) {
  if (!attribute.normalized) return attribute.clone();
  const copy = new BufferAttribute(new Float32Array(attribute.count * 3), 3);
  for (let i = 0; i < attribute.count; i++)
    copy.setXYZ(i, attribute.getX(i), attribute.getY(i), attribute.getZ(i));
  return copy;
}

function mergeParts(parts: BufferGeometry[]) {
  const vertices = parts.reduce((count, part) => count + part.getAttribute("position").count, 0);
  const corners = parts.reduce((count, part) => count + (part.index?.count ?? 0), 0);
  if (!corners) return mergeGeometries(parts, false);
  const indices = vertices > 65535 ? new Uint32Array(corners) : new Uint16Array(corners);
  let offset = 0;
  let cursor = 0;
  for (const part of parts) {
    const index = part.index;
    if (!index) return null;
    for (let i = 0; i < index.count; i++) indices[cursor++] = offset + index.getX(i);
    offset += part.getAttribute("position").count;
    part.setIndex(null);
  }
  const merged = parts.length === 1 ? parts[0] : mergeGeometries(parts, false);
  return merged?.setIndex(new BufferAttribute(indices, 1));
}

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
    const original = object.geometry as BufferGeometry;
    const source = new BufferGeometry();
    for (const name of ["position", "normal"]) {
      const attribute = original.getAttribute(name);
      if (attribute) source.setAttribute(name, transformable(attribute));
    }
    for (const name of extras) {
      const attribute = original.getAttribute(name);
      if (attribute) source.setAttribute(name, attribute.clone());
    }
    source.applyMatrix4(object.matrixWorld);
    source.setIndex(original.index);
    const occlusion = original.getAttribute("color") as Attribute | undefined;
    const count = source.getAttribute("position").count;
    const colors = new Float32Array(count * 3);
    const { r, g, b } = repaint ? { r: 1, g: 1, b: 1 } : material.color;
    for (let index = 0; index < count; index++) {
      colors[index * 3] = r * (occlusion?.getX(index) ?? 1);
      colors[index * 3 + 1] = g * (occlusion?.getY(index) ?? 1);
      colors[index * 3 + 2] = b * (occlusion?.getZ(index) ?? 1);
    }
    source.setAttribute("color", new BufferAttribute(colors, 3));
    const group = groups.get(slot);
    if (group) group.parts.push(source);
    else groups.set(slot, { parts: [source], color: material.color.clone() });
  });
  const surfaces = new Map<Slot, Surface>();
  for (const [slot, { parts, color }] of groups) {
    const geometry = mergeParts(parts);
    if (!geometry) throw new Error(`Model surfaces for "${slot}" could not be merged`);
    setStaticBounds(geometry);
    surfaces.set(slot, { geometry, color });
  }
  return surfaces;
}
