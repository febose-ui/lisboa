#!/usr/bin/env node
/**
 * Regenerates the real-terrain fixtures from Mapzen 1 arc-second
 * Skadi terrain tiles. Only this script and the resulting JSON fixtures are committed;
 * the ~25 MB HGT sources stay in `.cache/srtm`.
 *
 * Usage: node src/world/terrain/fixtures/generate.mjs
 *
 * See the Tilezen terms linked in the fixture metadata and the terrain demo.
 */
import { createRequire } from "node:module";
import { mkdirSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";

const require = createRequire(import.meta.url);
const proj4 = require("proj4");

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "..", "..", "..", "..");
const cacheDir = join(repoRoot, ".cache", "srtm");

const CRS = "EPSG:32629";
proj4.defs(CRS, "+proj=utm +zone=29 +datum=WGS84 +units=m +no_defs");

const ORIGIN = { easting: 488132.60158269166, northing: 4284340.070580035 };
const CHUNK = 250;
const SAMPLE_SPACING = 10;
const COLUMNS = CHUNK / SAMPLE_SPACING + 1;

const REGIONS = [
  {
    file: "alfama-2x2.json",
    name: "Alfama and Castelo",
    columns: [1, 2],
    rows: [-3, -2],
  },
  {
    file: "monsanto-2x2.json",
    name: "Monsanto ridge",
    columns: [-20, -19],
    rows: [-11, -10],
  },
];

const SOURCE = {
  name: "Mapzen Terrain Tiles (Skadi)",
  url: "https://s3.amazonaws.com/elevation-tiles-prod/skadi/N38/N38W010.hgt.gz",
  license: "https://github.com/tilezen/joerd/blob/master/docs/attribution.md",
  attribution:
    "Elevation: Mapzen Terrain Tiles. European terrain uses Copernicus EU-DEM data and information funded by the European Union. SRTM terrain courtesy of USGS, NASA and NGA.",
  version: "N38W010, 2016-04-24",
};

function toLatLon(x, z) {
  const easting = ORIGIN.easting + x;
  const northing = ORIGIN.northing - z;
  const [longitude, latitude] = proj4(CRS, "EPSG:4326", [easting, northing]);
  return { latitude, longitude };
}

function hgtPath(name) {
  mkdirSync(cacheDir, { recursive: true });
  const path = join(cacheDir, `${name}.hgt`);
  if (existsSync(path)) return path;
  const url = `https://s3.amazonaws.com/elevation-tiles-prod/skadi/N38/${name}.hgt.gz`;
  console.log(`downloading ${url}`);
  const compressed = require("node:child_process").execFileSync("curl", ["-sSfL", url], {
    maxBuffer: 64 * 1024 * 1024,
  });
  writeFileSync(path, gunzipSync(compressed));
  return path;
}

const HGT_SIZE = 3601;
const hgt = readFileSync(hgtPath("N38W010"));
const VOID = -32768;

function sampleHgt(row, column) {
  if (row < 0 || column < 0 || row >= HGT_SIZE || column >= HGT_SIZE) return null;
  const value = hgt.readInt16BE((row * HGT_SIZE + column) * 2);
  return value === VOID ? null : value;
}

function heightAt(latitude, longitude) {
  // HGT row 0 is 39°N, column 0 is 10°W, one arc-second per cell.
  const row = (39 - latitude) * 3600;
  const column = (longitude + 10) * 3600;
  const row0 = Math.floor(row);
  const column0 = Math.floor(column);
  const tr = row - row0;
  const tc = column - column0;
  const corners = [
    [sampleHgt(row0, column0), 1 - tr, 1 - tc],
    [sampleHgt(row0, column0 + 1), 1 - tr, tc],
    [sampleHgt(row0 + 1, column0), tr, 1 - tc],
    [sampleHgt(row0 + 1, column0 + 1), tr, tc],
  ];
  let sum = 0;
  let weight = 0;
  for (const [value, a, b] of corners) {
    if (value === null) continue;
    const w = a * b;
    sum += value * w;
    weight += w;
  }
  return weight > 0 ? sum / weight : 0;
}

function encodeTile(column, row) {
  const bounds = {
    minX: column * CHUNK,
    minZ: row * CHUNK,
    maxX: (column + 1) * CHUNK,
    maxZ: (row + 1) * CHUNK,
  };
  const samples = [];
  let minHeight = Number.POSITIVE_INFINITY;
  let maxHeight = Number.NEGATIVE_INFINITY;
  for (let r = 0; r < COLUMNS; r++) {
    const z = bounds.minZ + r * SAMPLE_SPACING;
    for (let c = 0; c < COLUMNS; c++) {
      const x = bounds.minX + c * SAMPLE_SPACING;
      const { latitude, longitude } = toLatLon(x, z);
      const height = Math.round(heightAt(latitude, longitude) * 10) / 10;
      samples.push(Math.round(height * 10));
      if (height < minHeight) minHeight = height;
      if (height > maxHeight) maxHeight = height;
    }
  }
  const bytes = Buffer.from(new Int16Array(samples).buffer);
  return {
    id: `${column},${row}`,
    bounds,
    columns: COLUMNS,
    rows: COLUMNS,
    encoding: "int16-decimetres-base64",
    minHeight,
    maxHeight,
    samples: bytes.toString("base64"),
  };
}

for (const region of REGIONS) {
  const tiles = [];
  for (const row of region.rows) {
    for (const column of region.columns) tiles.push(encodeTile(column, row));
  }
  const fixture = {
    contractVersion: "0.1.0",
    name: region.name,
    source: SOURCE,
    horizontalCrs: CRS,
    resample: `${SAMPLE_SPACING} m bilinear from 1 arc-second Skadi samples; per-tile grids include both edges`,
    tiles,
  };
  const out = join(here, region.file);
  writeFileSync(out, `${JSON.stringify(fixture, null, 2)}\n`);
  console.log(`${region.file}: ${tiles.length} tiles`);
}
