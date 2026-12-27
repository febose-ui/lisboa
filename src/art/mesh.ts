import { BufferAttribute, BufferGeometry } from "three";

/** A quantised mesh part as tools/blender/kit.py writes it. */
interface PlainPart {
  readonly position: string;
  readonly normal: string;
  readonly uv: string;
  readonly index: string;
  readonly color?: string;
}
/** The same part after tools/blender/pack-art.mjs, which Vite applies on import. */
interface PackedPart {
  readonly packed: string;
  readonly vertices: number;
  readonly indices: number;
  readonly colored: boolean;
}
export type ArtPart = PlainPart | PackedPart;
/** Mesh parts keyed by material. */
export interface ArtFile {
  readonly unit: number;
  readonly parts: Readonly<Record<string, ArtPart>>;
}

const fromBase64 = (Uint8Array as { fromBase64?: (encoded: string) => Uint8Array<ArrayBuffer> })
  .fromBase64;

function bytes(encoded: string): ArrayBuffer {
  if (fromBase64) return fromBase64(encoded).buffer;
  const text = atob(encoded);
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i);
  return out.buffer;
}

function expand(source: Int16Array | Int8Array | Uint8Array, scale: number) {
  const values = new Float32Array(source.length);
  for (let i = 0; i < source.length; i++) values[i] = source[i]! * scale;
  return values;
}

function unpack({ packed, vertices, indices, colored }: PackedPart) {
  const source = new Uint8Array(bytes(packed));
  const index = new Uint16Array(indices);
  let newest = 0;
  for (let i = 0; i < indices; i++) {
    const vertex = newest - (source[i]! | (source[i + indices]! << 8));
    if (vertex === newest) newest++;
    index[i] = vertex;
  }
  let at = indices * 2;
  const position = new Int16Array(vertices * 3);
  for (let axis = 0; axis < 3; axis++, at += vertices * 2) {
    let value = 0;
    for (let i = 0; i < vertices; i++) {
      const change = source[at + i]! | (source[at + i + vertices]! << 8);
      value += (change >>> 1) ^ -(change & 1);
      position[i * 3 + axis] = value;
    }
  }
  const read = <T extends Int8Array | Uint8Array>(values: T, size: number) => {
    for (let axis = 0; axis < size; axis++, at += vertices) {
      let value = 0;
      for (let i = 0; i < vertices; i++) {
        value += source[at + i]!;
        values[i * size + axis] = value;
      }
    }
    return values;
  };
  const normal = read(new Int8Array(vertices * 3), 3);
  const uv = read(new Uint8Array(vertices * 2), 2);
  const color = colored ? read(new Uint8Array(vertices * 3), 3) : undefined;
  return { position, normal, uv, color, index };
}

function plain(part: PlainPart) {
  return {
    position: new Int16Array(bytes(part.position)),
    normal: new Int8Array(bytes(part.normal)),
    uv: new Uint8Array(bytes(part.uv)),
    color: part.color ? new Uint8Array(bytes(part.color)) : undefined,
    index: new Uint16Array(bytes(part.index)),
  };
}

/** Decode to floats so damage, merging and skinning can edit the vertices. */
export function artGeometry(file: ArtFile, key: string): BufferGeometry {
  const part = file.parts[key];
  if (!part) throw new Error(`Missing art part ${key}`);
  const geometry = new BufferGeometry();
  const { position, normal, uv, color, index } = "packed" in part ? unpack(part) : plain(part);
  geometry.setAttribute("position", new BufferAttribute(expand(position, file.unit), 3));
  geometry.setAttribute("normal", new BufferAttribute(expand(normal, 1 / 127), 3));
  geometry.setAttribute("uv", new BufferAttribute(expand(uv, 1 / 255), 2));
  if (color) geometry.setAttribute("color", new BufferAttribute(expand(color, 1 / 255), 3));
  geometry.setIndex(new BufferAttribute(index, 1));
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
