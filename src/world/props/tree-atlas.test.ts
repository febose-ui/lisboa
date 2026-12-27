import { expect, it } from "vitest";
import {
  ATLAS_HEIGHT,
  ATLAS_PAD,
  ATLAS_TILE,
  ATLAS_WIDTH,
  AtlasSlot,
  atlasUv,
  leafProfile,
  paintTreeAtlas,
  tileCoverage,
} from "./tree-atlas";

const pixels = paintTreeAtlas();
const foliage = [
  AtlasSlot.Broadleaf,
  AtlasSlot.Needles,
  AtlasSlot.Lanceolate,
  AtlasSlot.Blossom,
  AtlasSlot.Pinnate,
];

it("paints opaque bark and sprays with sky between the leaves", () => {
  expect(tileCoverage(pixels, AtlasSlot.Bark)).toBe(1);
  for (const slot of foliage) {
    const coverage = tileCoverage(pixels, slot);
    // Dense enough to read as foliage, open enough to show sky through a crown.
    expect(coverage, `slot ${slot}`).toBeGreaterThan(0.12);
    expect(coverage, `slot ${slot}`).toBeLessThan(0.6);
  }
});

it("never cuts foliage at a tile border", () => {
  for (const slot of foliage) {
    const x0 = (slot % 4) * ATLAS_TILE,
      y0 = Math.floor(slot / 4) * ATLAS_TILE;
    for (let i = 0; i < ATLAS_TILE; i++)
      for (const [x, y] of [
        [i, ATLAS_PAD],
        [i, ATLAS_TILE - 1 - ATLAS_PAD],
        [ATLAS_PAD, i],
        [ATLAS_TILE - 1 - ATLAS_PAD, i],
      ] as const)
        expect(pixels[((y0 + y) * ATLAS_WIDTH + x0 + x) * 4 + 3]).toBe(0);
  }
});

it("keeps transparent texels at a mid tone so filtering draws no dark halo", () => {
  // Partly covered edge texels carry their own leaf or stem tone (straight
  // alpha). Untouched texels must hold the neutral fill, never black.
  let darkest = 255;
  for (let i = 0; i < pixels.length; i += 4)
    if (pixels[i + 3] === 0) darkest = Math.min(darkest, pixels[i]!);
  expect(darkest).toBe(140);
});

it("maps tile corners inside the padded tile", () => {
  const [u0, v0] = atlasUv(AtlasSlot.Pinnate, 0, 0);
  const [u1, v1] = atlasUv(AtlasSlot.Pinnate, 1, 1);
  expect(u0 * ATLAS_WIDTH).toBeCloseTo(ATLAS_TILE + ATLAS_PAD, 6);
  expect(v0 * ATLAS_HEIGHT).toBeCloseTo(ATLAS_TILE + ATLAS_PAD, 6);
  expect(u1 * ATLAS_WIDTH).toBeCloseTo(2 * ATLAS_TILE - ATLAS_PAD, 6);
  expect(v1 * ATLAS_HEIGHT).toBeCloseTo(2 * ATLAS_TILE - ATLAS_PAD, 6);
});

it("closes every leaf shape at its base and keeps it within its width", () => {
  for (const shape of ["ovate", "lance", "needle", "petal", "leaflet"] as const) {
    expect(leafProfile(shape, 0)).toBe(0);
    expect(leafProfile(shape, 1)).toBe(0);
    for (let t = 0.05; t < 1; t += 0.05) {
      expect(leafProfile(shape, t)).toBeGreaterThanOrEqual(0);
      expect(leafProfile(shape, t)).toBeLessThanOrEqual(1);
    }
  }
});
