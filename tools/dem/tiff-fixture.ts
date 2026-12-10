import { deflateSync } from "node:zlib";

/**
 * Tiny deterministic GeoTIFF writer used by unit tests. It produces the same
 * subset the reader supports: Float32 samples, tiled, Deflate, optional
 * floating-point predictor 3, WGS84 georeferencing.
 */
export interface TiffFixtureOptions {
  readonly width: number;
  readonly height: number;
  readonly tileWidth: number;
  readonly tileHeight: number;
  readonly values: Float32Array;
  readonly scaleX?: number;
  readonly scaleY?: number;
  readonly tieLon?: number;
  readonly tieLat?: number;
  readonly noData?: number | null;
  readonly predictor?: 1 | 3;
  readonly compression?: 1 | 8;
}

const SHORT = 3;
const LONG = 4;
const DOUBLE = 12;
const ASCII = 2;

interface Entry {
  readonly tag: number;
  readonly type: number;
  readonly count: number;
  data: Buffer;
}

function entry(tag: number, type: number, values: readonly number[] | string): Entry {
  if (typeof values === "string") {
    const text = Buffer.from(`${values}\0`, "ascii");
    return { tag, type: ASCII, count: text.length, data: text };
  }
  if (type === SHORT) {
    const data = Buffer.alloc(values.length * 2);
    values.forEach((value, index) => data.writeUInt16LE(value, index * 2));
    return { tag, type, count: values.length, data };
  }
  if (type === LONG) {
    const data = Buffer.alloc(values.length * 4);
    values.forEach((value, index) => data.writeUInt32LE(value, index * 4));
    return { tag, type, count: values.length, data };
  }
  if (type === DOUBLE) {
    const data = Buffer.alloc(values.length * 8);
    values.forEach((value, index) => data.writeDoubleLE(value, index * 8));
    return { tag, type, count: values.length, data };
  }
  throw new Error(`unsupported fixture type ${type}`);
}

function encodeTile(
  values: Float32Array,
  imageWidth: number,
  x0: number,
  y0: number,
  width: number,
  height: number,
  predictor: 1 | 3,
  compression: 1 | 8,
): Buffer {
  const raw = Buffer.alloc(width * height * 4);
  if (predictor === 1) {
    const view = new DataView(raw.buffer);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        view.setFloat32((y * width + x) * 4, values[(y0 + y) * imageWidth + x0 + x] ?? 0, true);
      }
    }
    return compression === 8 ? deflateSync(raw) : raw;
  }
  const planes = [
    Buffer.alloc(width),
    Buffer.alloc(width),
    Buffer.alloc(width),
    Buffer.alloc(width),
  ];
  const floatBytes = new Uint8Array(4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const view = new DataView(floatBytes.buffer);
      view.setFloat32(0, values[(y0 + y) * imageWidth + x0 + x] ?? 0, false);
      for (let p = 0; p < 4; p += 1) {
        const plane = planes[p];
        if (plane !== undefined) plane[x] = floatBytes[p] ?? 0;
      }
    }
    for (const plane of planes) {
      for (let x = width - 1; x >= 1; x -= 1) {
        plane[x] = ((plane[x] ?? 0) - (plane[x - 1] ?? 0)) & 0xff;
      }
    }
    for (let p = 0; p < 4; p += 1) {
      const plane = planes[p];
      if (plane !== undefined) plane.copy(raw, y * width * 4 + p * width);
    }
  }
  return compression === 8 ? deflateSync(raw) : raw;
}

export function makeGeoTiff(options: TiffFixtureOptions): Buffer {
  const {
    width,
    height,
    tileWidth,
    tileHeight,
    values,
    scaleX = 0.001,
    scaleY = 0.001,
    tieLon = -9.25,
    tieLat = 38.78,
    noData = null,
    predictor = 3,
    compression = 8,
  } = options;
  if (values.length !== width * height) throw new Error("fixture raster size mismatch");
  if (width % tileWidth !== 0 || height % tileHeight !== 0) {
    throw new Error("fixture dimensions must divide evenly into tiles");
  }

  const tilesX = width / tileWidth;
  const tilesY = height / tileHeight;
  const tiles = new Map<number, Buffer>();
  const offsets: number[] = [];
  const byteCounts: number[] = [];
  for (let tileY = 0; tileY < tilesY; tileY += 1) {
    for (let tileX = 0; tileX < tilesX; tileX += 1) {
      const index = tileY * tilesX + tileX;
      const encoded = encodeTile(
        values,
        width,
        tileX * tileWidth,
        tileY * tileHeight,
        tileWidth,
        tileHeight,
        predictor,
        compression,
      );
      tiles.set(index, encoded);
      offsets.push(0);
      byteCounts.push(encoded.length);
    }
  }

  const entries: Entry[] = [
    entry(256, SHORT, [width]),
    entry(257, SHORT, [height]),
    entry(258, SHORT, [32]),
    entry(259, SHORT, [compression]),
    entry(262, SHORT, [1]),
    entry(277, SHORT, [1]),
    entry(284, SHORT, [1]),
    entry(317, SHORT, [predictor]),
    entry(322, SHORT, [tileWidth]),
    entry(323, SHORT, [tileHeight]),
    entry(324, LONG, offsets),
    entry(325, LONG, byteCounts),
    entry(339, SHORT, [3]),
    entry(33550, DOUBLE, [scaleX, scaleY, 0]),
    entry(33922, DOUBLE, [0, 0, 0, tieLon, tieLat, 0]),
    entry(34735, SHORT, [1, 1, 0, 3, 1024, 0, 1, 2, 1025, 0, 1, 1, 2048, 0, 1, 4326]),
  ];
  if (noData !== null) entries.push(entry(42113, ASCII, String(noData)));

  const sorted = [...entries].sort((a, b) => a.tag - b.tag);
  const ifdSize = 2 + sorted.length * 12 + 4;
  let extraOffset = 8 + ifdSize;
  const extraChunks: Buffer[] = [];
  const externals = new Map<number, number>();
  for (const item of sorted) {
    if (item.data.length > 4) {
      externals.set(item.tag, extraOffset);
      extraChunks.push(item.data);
      extraOffset += item.data.length;
      if (extraOffset % 2 !== 0) {
        extraChunks.push(Buffer.alloc(1));
        extraOffset += 1;
      }
    }
  }

  const tileDataStart = extraOffset;
  let cursor = tileDataStart;
  for (let index = 0; index < offsets.length; index += 1) {
    offsets[index] = cursor;
    cursor += byteCounts[index] ?? 0;
  }
  // Rewrite the tile offset array in place now that tile positions are known.
  const offsetsEntry = sorted.find((item) => item.tag === 324);
  if (offsetsEntry !== undefined) entry(324, LONG, offsets).data.copy(offsetsEntry.data, 0);

  const header = Buffer.alloc(8);
  header.write("II", 0, "ascii");
  header.writeUInt16LE(42, 2);
  header.writeUInt32LE(8, 4);

  const ifd = Buffer.alloc(ifdSize);
  ifd.writeUInt16LE(sorted.length, 0);
  sorted.forEach((item, index) => {
    const at = 2 + index * 12;
    ifd.writeUInt16LE(item.tag, at);
    ifd.writeUInt16LE(item.type, at + 2);
    ifd.writeUInt32LE(item.count, at + 4);
    const external = externals.get(item.tag);
    if (external !== undefined) {
      ifd.writeUInt32LE(external, at + 8);
    } else {
      item.data.copy(ifd, at + 8, 0, Math.min(4, item.data.length));
    }
  });
  ifd.writeUInt32LE(0, 2 + sorted.length * 12);

  const parts: Buffer[] = [header, ifd, ...extraChunks];
  for (let index = 0; index < offsets.length; index += 1) {
    const tile = tiles.get(index);
    if (tile !== undefined) parts.push(tile);
  }
  return Buffer.concat(parts);
}
