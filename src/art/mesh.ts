import { BufferAttribute, BufferGeometry } from "three";

/** Quantised mesh parts written by tools/blender/kit.py, keyed by material. */
export interface ArtPart {
  readonly position: string;
  readonly normal: string;
  readonly uv: string;
  readonly index: string;
  readonly color?: string;
}
export interface ArtFile {
  readonly unit: number;
  readonly parts: Readonly<Record<string, ArtPart>>;
}

function bytes(encoded: string): ArrayBuffer {
  const text = atob(encoded);
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i);
  return out.buffer;
}

/** Decode to floats so damage, merging and skinning can edit the vertices. */
export function artGeometry(file: ArtFile, key: string): BufferGeometry {
  const part = file.parts[key];
  if (!part) throw new Error(`Missing art part ${key}`);
  const geometry = new BufferGeometry();
  const position = Float32Array.from(new Int16Array(bytes(part.position)), (v) => v * file.unit);
  const normal = Float32Array.from(new Int8Array(bytes(part.normal)), (v) => v / 127);
  geometry.setAttribute("position", new BufferAttribute(position, 3));
  geometry.setAttribute("normal", new BufferAttribute(normal, 3));
  const uv = Float32Array.from(new Uint8Array(bytes(part.uv)), (v) => v / 255);
  geometry.setAttribute("uv", new BufferAttribute(uv, 2));
  if (part.color) {
    const color = Float32Array.from(new Uint8Array(bytes(part.color)), (v) => v / 255);
    geometry.setAttribute("color", new BufferAttribute(color, 3));
  }
  geometry.setIndex(new BufferAttribute(new Uint16Array(bytes(part.index)), 1));
  geometry.normalizeNormals();
  return geometry;
}

/** Reflect a part for the other side, restoring its outward winding. */
export function mirrorX(geometry: BufferGeometry): BufferGeometry {
  geometry.scale(-1, 1, 1);
  const index = geometry.index!;
  for (let i = 0; i < index.count; i += 3) {
    const b = index.getX(i + 1);
    index.setX(i + 1, index.getX(i + 2));
    index.setX(i + 2, b);
  }
  return geometry;
}
