import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { readGeoTiffWindow, sampleBilinear, undoFloatingPointPredictor } from "./geotiff";
import { makeGeoTiff } from "./tiff-fixture";

const HERE = dirname(fileURLToPath(import.meta.url));
const REAL_DEM = join(HERE, "../../.cache/dem/Copernicus_DSM_COG_10_N38_00_W010_00_DEM.tif");

function fixtureValues(): Float32Array {
  const width = 16;
  const height = 8;
  const values = new Float32Array(width * height);
  for (let row = 0; row < height; row += 1) {
    for (let column = 0; column < width; column += 1) {
      values[row * width + column] = row * 100 + column;
    }
  }
  return values;
}

describe("GeoTIFF reader", () => {
  it("accumulates predictor differences across byte-plane boundaries", () => {
    const row = Buffer.from([0x3f, 0x01, 0x80, 0xc0, 0x80, 0x40, 0xc0, 0, 0, 0, 0, 0]);
    expect(Array.from(undoFloatingPointPredictor(row, 3))).toEqual([1, 2, -3]);
  });

  it("uses the tiepoint as a sample centre for PixelIsPoint", () => {
    const raster = readGeoTiffWindow(
      makeGeoTiff({
        width: 16,
        height: 8,
        tileWidth: 4,
        tileHeight: 4,
        values: fixtureValues(),
        pixelIsPoint: true,
      }),
      {
        minLon: -9.2505,
        maxLon: -9.2345,
        minLat: 38.7725,
        maxLat: 38.7805,
      },
    );
    expect(sampleBilinear(raster, -9.25, 38.78)).toBeCloseTo(0, 10);
    expect(sampleBilinear(raster, -9.248, 38.779)).toBeCloseTo(102, 10);
  });

  it("decodes deflate + floating point predictor tiles", () => {
    const width = 16;
    const height = 8;
    const values = fixtureValues();
    const buffer = makeGeoTiff({
      width,
      height,
      tileWidth: 4,
      tileHeight: 4,
      values,
      scaleX: 0.001,
      scaleY: 0.001,
      tieLon: -9.25,
      tieLat: 38.78,
    });
    const raster = readGeoTiffWindow(buffer, {
      minLon: -9.25,
      minLat: 38.772,
      maxLon: -9.234,
      maxLat: 38.78,
    });
    expect(raster.width).toBe(width);
    expect(raster.height).toBe(height);
    expect(raster.cellSizeLon).toBeCloseTo(0.001, 12);
    for (let index = 0; index < values.length; index += 1) {
      expect(raster.values[index]).toBeCloseTo(values[index] ?? Number.NaN, 3);
    }
    // Bilinear sample at the centre of pixel (column 2, row 1).
    expect(sampleBilinear(raster, -9.25 + 2.5 * 0.001, 38.78 - 1.5 * 0.001)).toBeCloseTo(
      100 + 2,
      3,
    );
  });

  it("reads a sub-window with north-up row order", () => {
    const width = 16;
    const height = 8;
    const values = fixtureValues();
    const buffer = makeGeoTiff({
      width,
      height,
      tileWidth: 4,
      tileHeight: 4,
      values,
      scaleX: 0.001,
      scaleY: 0.001,
      tieLon: -9.25,
      tieLat: 38.78,
    });
    const raster = readGeoTiffWindow(buffer, {
      minLon: -9.25 + 2 * 0.001,
      minLat: 38.78 - 6 * 0.001,
      maxLon: -9.25 + 6 * 0.001,
      maxLat: 38.78 - 2 * 0.001,
    });
    expect(raster.width).toBe(4);
    expect(raster.height).toBe(4);
    expect(raster.values[0]).toBeCloseTo(200 + 2, 3);
    expect(raster.values[raster.values.length - 1]).toBeCloseTo(500 + 5, 3);
  });

  it("supports uncompressed predictor 1", () => {
    const width = 8;
    const height = 4;
    const values = new Float32Array(width * height).map((_, index) => index * 2.5);
    const buffer = makeGeoTiff({
      width,
      height,
      tileWidth: 4,
      tileHeight: 2,
      values,
      predictor: 1,
      compression: 1,
    });
    const raster = readGeoTiffWindow(buffer, {
      minLon: -9.25,
      minLat: 38.776,
      maxLon: -9.242,
      maxLat: 38.78,
    });
    expect(raster.values[0]).toBeCloseTo(0, 3);
    expect(raster.values[1]).toBeCloseTo(2.5, 3);
    expect(raster.values[raster.values.length - 1]).toBeCloseTo(77.5, 3);
  });

  it("maps no-data samples to null", () => {
    const width = 8;
    const height = 4;
    const values = fixtureValues().slice(0, width * height);
    values[5] = -9999;
    const buffer = makeGeoTiff({
      width,
      height,
      tileWidth: 4,
      tileHeight: 2,
      values,
      noData: -9999,
    });
    const raster = readGeoTiffWindow(buffer, {
      minLon: -9.25,
      minLat: 38.776,
      maxLon: -9.242,
      maxLat: 38.78,
    });
    expect(Number.isNaN(raster.values[5])).toBe(true);
    expect(raster.noData).toBe(-9999);
    expect(sampleBilinear(raster, -9.25 + 5.5 * 0.001, 38.78 - 0.5 * 0.001)).toBeNull();
  });

  it.skipIf(!existsSync(REAL_DEM))("samples the cached real Copernicus DEM", () => {
    const buffer = readFileSync(REAL_DEM);
    const raster = readGeoTiffWindow(buffer, {
      minLon: -9.25,
      minLat: 38.68,
      maxLon: -9.12,
      maxLat: 38.78,
    });
    expect(raster.values.length).toBe(raster.width * raster.height);
    let valid = 0;
    for (const value of raster.values) if (!Number.isNaN(value)) valid += 1;
    expect(valid).toBeGreaterThan(0.9 * raster.values.length);
    const praca = sampleBilinear(raster, -9.13649, 38.707616);
    const monsanto = sampleBilinear(raster, -9.19, 38.7286);
    expect(praca).not.toBeNull();
    expect(praca ?? -99).toBeGreaterThanOrEqual(-5);
    expect(praca ?? 999).toBeLessThan(30);
    expect(monsanto ?? -99).toBeGreaterThan(80);
    // Independent libtiff readings at the same PixelIsPoint lattice samples.
    for (const [column, row, height] of [
      [3108, 1052, 2.98870349],
      [2880, 1008, 163.44624329],
      [2933, 975, 198.01010132],
    ] as const) {
      expect(sampleBilinear(raster, -10 + column / 3600, 39 - row / 3600)).toBeCloseTo(height, 4);
    }
  });
});
