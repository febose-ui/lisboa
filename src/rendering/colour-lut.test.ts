import { describe, expect, it } from "vitest";
import { COLOUR_LOOKS, applyColourGrade } from "../game/colour-grade";
import { createColourLutData, createColourLutTexture } from "./colour-lut";

describe("procedural colour LUT", () => {
  it("packs blue slices into a 2D texture with the expected dimensions", () => {
    const lut = createColourLutData(COLOUR_LOOKS.lisboa, 8);
    expect(lut.width).toBe(64);
    expect(lut.height).toBe(8);
    expect(lut.data).toHaveLength(8 * 8 * 8 * 4);
  });

  it("matches the pure grade at exact lattice points", () => {
    const size = 4;
    const lut = createColourLutData(COLOUR_LOOKS.golden, size);
    const r = 2;
    const g = 1;
    const b = 3;
    const index = (g * size * size + b * size + r) * 4;
    const expected = applyColourGrade([r / 3, g / 3, b / 3], COLOUR_LOOKS.golden);
    expect(lut.data[index]! / 255).toBeCloseTo(expected[0], 2);
    expect(lut.data[index + 1]! / 255).toBeCloseTo(expected[1], 2);
    expect(lut.data[index + 2]! / 255).toBeCloseTo(expected[2], 2);
  });

  it("creates a non-mipmapped clamped texture suitable for exact interpolation", () => {
    const { texture } = createColourLutTexture(COLOUR_LOOKS.natural, 4);
    expect(texture.generateMipmaps).toBe(false);
    expect(texture.image.width).toBe(16);
    expect(texture.image.height).toBe(4);
    texture.dispose();
  });
});
