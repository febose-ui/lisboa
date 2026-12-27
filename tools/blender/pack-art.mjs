/**
 * Lossless packing for the meshes in src/art, applied by Vite as they are
 * imported. Vertices are stored in the order triangles first use them, so
 * indices become short steps back and neighbouring values differ by little.
 * `src/art/mesh.ts` reverses it. The files written by Blender stay plain.
 */
function low(values) {
  return Buffer.from(values.map((value) => value & 255));
}

function wide(values) {
  return Buffer.concat([low(values), low(values.map((value) => value >> 8))]);
}

function typed(encoded, Type) {
  const bytes = Buffer.from(encoded, "base64");
  return new Type(new Uint8Array(bytes).buffer);
}

function packPart(part) {
  const index = typed(part.index, Uint16Array);
  const place = new Map();
  const steps = [];
  for (const vertex of index) {
    const newest = place.size;
    const at = place.get(vertex) ?? newest;
    if (at === newest) place.set(vertex, newest);
    steps.push(newest - at);
  }
  const order = [...place.keys()];
  const streams = [wide(steps)];
  const add = (values, size, encode) => {
    for (let axis = 0; axis < size; axis++) {
      let last = 0;
      const changes = order.map((vertex) => {
        const change = values[vertex * size + axis] - last;
        last += change;
        return change;
      });
      streams.push(encode(changes));
    }
  };
  // Changes wrap at 16 bits, as the decoder's Int16Array does.
  const zigzag = (changes) =>
    wide(changes.map((change) => (change << 16) >> 16).map((step) => (step << 1) ^ (step >> 31)));
  add(typed(part.position, Int16Array), 3, zigzag);
  add(typed(part.normal, Int8Array), 3, low);
  add(typed(part.uv, Uint8Array), 2, low);
  if (part.color) add(typed(part.color, Uint8Array), 3, low);
  return {
    packed: Buffer.concat(streams).toString("base64"),
    vertices: order.length,
    indices: index.length,
    colored: Boolean(part.color),
  };
}

export function packArt({ unit, parts }) {
  return {
    unit,
    parts: Object.fromEntries(Object.entries(parts).map(([key, part]) => [key, packPart(part)])),
  };
}

export function packedArt() {
  return {
    name: "lisboa-packed-art",
    enforce: "pre",
    transform(code, id) {
      if (!/\/src\/art\/[^/]+\.json$/.test(id)) return;
      return { code: JSON.stringify(packArt(JSON.parse(code))), map: null };
    },
  };
}
