import { inflateSync } from "node:zlib";

/**
 * Minimal GeoTIFF reader for the Copernicus GLO-30 COG tiles.
 *
 * Copernicus GLO-30 is a classic (non-Big) TIFF, WGS84 geographic, 1 degree
 * per tile at 1 arc-second (3600x3600), Float32, Deflate compressed, tiled
 * 1024x1024 and using the floating-point predictor (predictor 3). This reader
 * implements exactly that subset plus uncompressed/predictor-1 input so the
 * unit tests can build their own fixtures. Anything else fails loudly.
 */

export interface GeoRasterWindow {
  readonly minLon: number;
  readonly minLat: number;
  readonly maxLon: number;
  readonly maxLat: number;
}

export interface GeoRaster {
  readonly minLon: number;
  readonly minLat: number;
  readonly maxLon: number;
  readonly maxLat: number;
  readonly width: number;
  readonly height: number;
  readonly cellSizeLon: number;
  readonly cellSizeLat: number;
  /** Row-major from north to south; NaN marks missing elevation. */
  readonly values: Float32Array;
  readonly noData: number | null;
}

const TAG = {
  imageWidth: 256,
  imageLength: 257,
  bitsPerSample: 258,
  compression: 259,
  samplesPerPixel: 277,
  rowsPerStrip: 278,
  stripOffsets: 273,
  stripByteCounts: 279,
  planarConfig: 284,
  predictor: 317,
  tileWidth: 322,
  tileLength: 323,
  tileOffsets: 324,
  tileByteCounts: 325,
  sampleFormat: 339,
  modelPixelScale: 33550,
  modelTiepoint: 33922,
  geoKeyDirectory: 34735,
  gdalNoData: 42113,
} as const;

const TYPE_SIZE: Readonly<Record<number, number>> = {
  1: 1, // BYTE
  2: 1, // ASCII
  3: 2, // SHORT
  4: 4, // LONG
  5: 8, // RATIONAL
  6: 1, // SBYTE
  7: 1, // UNDEFINED
  8: 2, // SSHORT
  9: 4, // SLONG
  10: 8, // SRATIONAL
  11: 4, // FLOAT
  12: 8, // DOUBLE
  16: 8, // LONG8
  17: 8, // SLONG8
  18: 8, // IFD8
};

interface TiffTag {
  readonly type: number;
  readonly count: number;
  /** File offset of the values: the entry's value field when inline, else the pointed-to data. */
  readonly valueOffset: number;
  readonly inline: boolean;
}

interface Ifd {
  readonly tags: ReadonlyMap<number, TiffTag>;
}

function readUInt16(buffer: Buffer, offset: number, littleEndian: boolean): number {
  return littleEndian ? buffer.readUInt16LE(offset) : buffer.readUInt16BE(offset);
}

function readUInt32(buffer: Buffer, offset: number, littleEndian: boolean): number {
  return littleEndian ? buffer.readUInt32LE(offset) : buffer.readUInt32BE(offset);
}

function readTagValues(buffer: Buffer, tag: TiffTag, littleEndian: boolean): number[] {
  const size = TYPE_SIZE[tag.type];
  if (size === undefined) throw new Error(`unsupported TIFF field type ${tag.type}`);
  const values: number[] = [];
  for (let i = 0; i < tag.count; i += 1) {
    const at = tag.valueOffset + i * size;
    switch (tag.type) {
      case 1:
      case 7:
        values.push(buffer[at] ?? 0);
        break;
      case 3:
      case 8:
        values.push(readUInt16(buffer, at, littleEndian));
        break;
      case 4:
      case 9:
        values.push(readUInt32(buffer, at, littleEndian));
        break;
      case 11:
        values.push(littleEndian ? buffer.readFloatLE(at) : buffer.readFloatBE(at));
        break;
      case 12:
        values.push(littleEndian ? buffer.readDoubleLE(at) : buffer.readDoubleBE(at));
        break;
      default:
        throw new Error(`unsupported TIFF field type ${tag.type}`);
    }
  }
  return values;
}

function readAscii(buffer: Buffer, tag: TiffTag): string {
  return buffer
    .toString("ascii", tag.valueOffset, tag.valueOffset + tag.count)
    .replace(/\0+$/u, "");
}

function parseIfds(buffer: Buffer): { ifds: Ifd[]; littleEndian: boolean } {
  const byteOrder = buffer.toString("ascii", 0, 2);
  const littleEndian = byteOrder === "II";
  if (!littleEndian && byteOrder !== "MM") throw new Error("not a TIFF file");
  const magic = readUInt16(buffer, 2, littleEndian);
  if (magic === 43) throw new Error("BigTIFF is not supported by this reader");
  if (magic !== 42) throw new Error(`unexpected TIFF magic ${magic}`);

  const ifds: Ifd[] = [];
  let ifdOffset = readUInt32(buffer, 4, littleEndian);
  const seen = new Set<number>();
  while (ifdOffset > 0 && !seen.has(ifdOffset)) {
    seen.add(ifdOffset);
    const count = readUInt16(buffer, ifdOffset, littleEndian);
    const tags = new Map<number, TiffTag>();
    for (let i = 0; i < count; i += 1) {
      const entry = ifdOffset + 2 + i * 12;
      const id = readUInt16(buffer, entry, littleEndian);
      const type = readUInt16(buffer, entry + 2, littleEndian);
      const valueCount = readUInt32(buffer, entry + 4, littleEndian);
      const size = TYPE_SIZE[type];
      if (size === undefined) throw new Error(`unsupported TIFF field type ${type} for tag ${id}`);
      const byteLength = size * valueCount;
      const inline = byteLength <= 4;
      const valueOffset = inline ? entry + 8 : readUInt32(buffer, entry + 8, littleEndian);
      tags.set(id, { type, count: valueCount, valueOffset, inline });
    }
    ifds.push({ tags });
    ifdOffset = readUInt32(buffer, ifdOffset + 2 + count * 12, littleEndian);
  }
  return { ifds, littleEndian };
}

function requiredTag(ifd: Ifd, id: number): TiffTag {
  const tag = ifd.tags.get(id);
  if (tag === undefined) throw new Error(`missing required TIFF tag ${id}`);
  return tag;
}

function tagNumbers(buffer: Buffer, ifd: Ifd, id: number, littleEndian: boolean): number[] {
  return readTagValues(buffer, requiredTag(ifd, id), littleEndian);
}

/** Undo the TIFF floating point predictor (predictor 3) for one block row. */
export function undoFloatingPointPredictor(row: Buffer, width: number): Float32Array {
  const expected = width * 4;
  if (row.length !== expected) {
    throw new Error(`floating point predictor row has ${row.length} bytes, expected ${expected}`);
  }
  const out = new Float32Array(width);
  // Predictor 3 differences the full shuffled row, including the transitions
  // between byte planes. The single-band raster has a sample stride of one.
  const shuffled = Buffer.from(row);
  for (let i = 1; i < shuffled.length; i += 1) {
    shuffled[i] = ((shuffled[i] ?? 0) + (shuffled[i - 1] ?? 0)) & 0xff;
  }
  const bytes = new Uint8Array(4);
  const sample = new DataView(bytes.buffer);
  for (let x = 0; x < width; x += 1) {
    for (let p = 0; p < 4; p += 1) {
      bytes[p] = shuffled[p * width + x] ?? 0;
    }
    out[x] = sample.getFloat32(0, false);
  }
  return out;
}

interface DecodeInfo {
  readonly compression: number;
  readonly predictor: number;
  readonly littleEndian: boolean;
}

function decodeBlock(
  raw: Buffer,
  blockWidth: number,
  blockHeight: number,
  info: DecodeInfo,
): Float32Array {
  const values = new Float32Array(blockWidth * blockHeight);
  if (info.compression === 1) {
    const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    for (let i = 0; i < values.length; i += 1) {
      values[i] = info.littleEndian ? view.getFloat32(i * 4, true) : view.getFloat32(i * 4, false);
    }
    return values;
  }
  if (info.compression !== 8) throw new Error(`unsupported TIFF compression ${info.compression}`);

  const inflated = inflateSync(raw);
  if (info.predictor === 1) {
    const view = new DataView(inflated.buffer, inflated.byteOffset, inflated.byteLength);
    for (let i = 0; i < values.length; i += 1) {
      values[i] = info.littleEndian ? view.getFloat32(i * 4, true) : view.getFloat32(i * 4, false);
    }
    return values;
  }
  if (info.predictor !== 3) throw new Error(`unsupported TIFF predictor ${info.predictor}`);
  const rowBytes = blockWidth * 4;
  for (let y = 0; y < blockHeight; y += 1) {
    const row = inflated.subarray(y * rowBytes, (y + 1) * rowBytes);
    values.set(undoFloatingPointPredictor(row, blockWidth), y * blockWidth);
  }
  return values;
}

/**
 * Read a lon/lat window from a Copernicus-style GeoTIFF into a north-up
 * Float32 raster. Missing samples become NaN.
 */
export function readGeoTiffWindow(buffer: Buffer, window: GeoRasterWindow): GeoRaster {
  const { ifds, littleEndian } = parseIfds(buffer);
  const ifd = ifds[0];
  if (ifd === undefined) throw new Error("TIFF has no image file directory");

  const width = tagNumbers(buffer, ifd, TAG.imageWidth, littleEndian)[0];
  const height = tagNumbers(buffer, ifd, TAG.imageLength, littleEndian)[0];
  if (width === undefined || height === undefined) throw new Error("TIFF has no raster size");
  const bits = tagNumbers(buffer, ifd, TAG.bitsPerSample, littleEndian)[0] ?? 32;
  const samples = tagNumbers(buffer, ifd, TAG.samplesPerPixel, littleEndian)[0] ?? 1;
  const sampleFormat = tagNumbers(buffer, ifd, TAG.sampleFormat, littleEndian)[0] ?? 1;
  const compression = tagNumbers(buffer, ifd, TAG.compression, littleEndian)[0] ?? 1;
  const predictor = tagNumbers(buffer, ifd, TAG.predictor, littleEndian)[0] ?? 1;
  if (bits !== 32 || sampleFormat !== 3 || samples !== 1) {
    throw new Error(
      `expected single-band 32-bit float samples, got bits=${bits} format=${sampleFormat} samples=${samples}`,
    );
  }

  const scale = readTagValues(buffer, requiredTag(ifd, TAG.modelPixelScale), littleEndian);
  const tiepoint = readTagValues(buffer, requiredTag(ifd, TAG.modelTiepoint), littleEndian);
  const scaleX = scale[0];
  const scaleY = scale[1];
  const tieLon = tiepoint[3];
  const tieLat = tiepoint[4];
  if (
    scaleX === undefined ||
    scaleY === undefined ||
    tieLon === undefined ||
    tieLat === undefined
  ) {
    throw new Error("TIFF is missing a usable model pixel scale / tiepoint");
  }
  if (scaleX <= 0 || scaleY <= 0) throw new Error("rotated or south-up GeoTIFF is not supported");

  const geoKeysTag = ifd.tags.get(TAG.geoKeyDirectory);
  let pixelIsPoint = false;
  if (geoKeysTag !== undefined) {
    const keys = readTagValues(buffer, geoKeysTag, littleEndian);
    for (let i = 4; i + 3 < keys.length; i += 4) {
      if (keys[i + 1] !== 0 || keys[i + 2] !== 1) continue;
      const value = keys[i + 3];
      if (keys[i] === 1025) pixelIsPoint = value === 2;
      if (keys[i] === 2048 && value !== 4326) {
        throw new Error(`expected EPSG:4326 DEM tile, got EPSG:${value}`);
      }
    }
  }

  let noData: number | null = null;
  const noDataTag = ifd.tags.get(TAG.gdalNoData);
  if (noDataTag !== undefined) {
    const text = readAscii(buffer, noDataTag).trim();
    const parsed = Number(text);
    if (text !== "" && Number.isFinite(parsed)) noData = parsed;
  }

  // The returned bounds describe outer pixel edges. In PixelIsPoint tiles the
  // tiepoint is the centre of the first sample, so shift it to the outer edge.
  const rasterMinLon = tieLon - (pixelIsPoint ? scaleX / 2 : 0);
  const rasterMaxLat = tieLat + (pixelIsPoint ? scaleY / 2 : 0);

  const col0 = Math.max(0, Math.floor((window.minLon - rasterMinLon) / scaleX + 1e-9));
  const col1 = Math.min(width, Math.ceil((window.maxLon - rasterMinLon) / scaleX - 1e-9));
  const row0 = Math.max(0, Math.floor((rasterMaxLat - window.maxLat) / scaleY + 1e-9));
  const row1 = Math.min(height, Math.ceil((rasterMaxLat - window.minLat) / scaleY - 1e-9));
  if (col1 <= col0 || row1 <= row0)
    throw new Error("requested window does not intersect the DEM tile");

  const outWidth = col1 - col0;
  const outHeight = row1 - row0;
  const values = new Float32Array(outWidth * outHeight).fill(Number.NaN);

  const tileWidth = ifd.tags.has(TAG.tileWidth)
    ? (tagNumbers(buffer, ifd, TAG.tileWidth, littleEndian)[0] ?? width)
    : width;
  const tileHeight = ifd.tags.has(TAG.tileLength)
    ? (tagNumbers(buffer, ifd, TAG.tileLength, littleEndian)[0] ?? height)
    : (tagNumbers(buffer, ifd, TAG.rowsPerStrip, littleEndian)[0] ?? height);
  const tiled = ifd.tags.has(TAG.tileWidth);
  const offsets = tagNumbers(buffer, ifd, tiled ? TAG.tileOffsets : TAG.stripOffsets, littleEndian);
  const byteCounts = tagNumbers(
    buffer,
    ifd,
    tiled ? TAG.tileByteCounts : TAG.stripByteCounts,
    littleEndian,
  );
  const blocksPerRow = Math.ceil(width / tileWidth);
  const info: DecodeInfo = {
    compression,
    predictor,
    littleEndian,
  };

  const blockCol0 = Math.floor(col0 / tileWidth);
  const blockCol1 = Math.floor((col1 - 1) / tileWidth);
  const blockRow0 = Math.floor(row0 / tileHeight);
  const blockRow1 = Math.floor((row1 - 1) / tileHeight);

  const isMissing = (value: number): boolean =>
    !Number.isFinite(value) || (noData !== null && value === noData) || value < -1000;

  for (let blockRow = blockRow0; blockRow <= blockRow1; blockRow += 1) {
    for (let blockCol = blockCol0; blockCol <= blockCol1; blockCol += 1) {
      const blockIndex = blockRow * blocksPerRow + blockCol;
      const offset = offsets[blockIndex];
      const byteCount = byteCounts[blockIndex];
      if (offset === undefined || byteCount === undefined) {
        throw new Error(`TIFF block ${blockIndex} is missing an offset or byte count`);
      }
      const validWidth = Math.min(tileWidth, width - blockCol * tileWidth);
      const validHeight = Math.min(tileHeight, height - blockRow * tileHeight);
      const storedWidth = tiled ? tileWidth : width;
      const storedHeight = tiled ? tileHeight : validHeight;
      const block = decodeBlock(
        buffer.subarray(offset, offset + byteCount),
        storedWidth,
        storedHeight,
        info,
      );

      const copyCol0 = Math.max(col0, blockCol * tileWidth);
      const copyCol1 = Math.min(col1, blockCol * tileWidth + validWidth);
      const copyRow0 = Math.max(row0, blockRow * tileHeight);
      const copyRow1 = Math.min(row1, blockRow * tileHeight + validHeight);
      for (let row = copyRow0; row < copyRow1; row += 1) {
        const srcRow = (row - blockRow * tileHeight) * storedWidth;
        const dstRow = (row - row0) * outWidth;
        for (let col = copyCol0; col < copyCol1; col += 1) {
          const value = block[srcRow + (col - blockCol * tileWidth)] ?? Number.NaN;
          values[dstRow + (col - col0)] = isMissing(value) ? Number.NaN : value;
        }
      }
    }
  }

  return {
    minLon: rasterMinLon + col0 * scaleX,
    maxLon: rasterMinLon + col1 * scaleX,
    minLat: rasterMaxLat - row1 * scaleY,
    maxLat: rasterMaxLat - row0 * scaleY,
    width: outWidth,
    height: outHeight,
    cellSizeLon: scaleX,
    cellSizeLat: scaleY,
    values,
    noData,
  };
}

function snapPixelCoordinate(value: number): number {
  const rounded = Math.round(value);
  return Math.abs(value - rounded) < 1e-9 ? rounded : value;
}

/** Bilinear elevation sample in metres, or null where the DEM has no data. */
export function sampleBilinear(
  raster: GeoRaster,
  longitude: number,
  latitude: number,
): number | null {
  if (
    longitude < raster.minLon ||
    longitude > raster.maxLon ||
    latitude < raster.minLat ||
    latitude > raster.maxLat
  ) {
    return null;
  }
  const fx = snapPixelCoordinate((longitude - raster.minLon) / raster.cellSizeLon - 0.5);
  const fy = snapPixelCoordinate((raster.maxLat - latitude) / raster.cellSizeLat - 0.5);
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;

  const at = (x: number, y: number): number | null => {
    const cx = Math.min(raster.width - 1, Math.max(0, x));
    const cy = Math.min(raster.height - 1, Math.max(0, y));
    const value = raster.values[cy * raster.width + cx];
    return value === undefined || Number.isNaN(value) ? null : value;
  };

  const candidates: { value: number; weight: number }[] = [];
  const gather = (x: number, y: number, weight: number): void => {
    if (weight <= 0) return;
    const value = at(x, y);
    if (value !== null) candidates.push({ value, weight });
  };
  gather(x0, y0, (1 - tx) * (1 - ty));
  gather(x0 + 1, y0, tx * (1 - ty));
  gather(x0, y0 + 1, (1 - tx) * ty);
  gather(x0 + 1, y0 + 1, tx * ty);
  if (candidates.length === 0) return null;
  let total = 0;
  let sum = 0;
  for (const candidate of candidates) {
    total += candidate.weight;
    sum += candidate.value * candidate.weight;
  }
  return total > 0 ? sum / total : null;
}
