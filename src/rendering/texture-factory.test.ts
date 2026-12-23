import { afterEach, expect, it } from "vitest";
import { NoColorSpace, SRGBColorSpace, RepeatWrapping, NearestFilter, RedFormat } from "three";
import {
  makeDataTexture,
  makeCanvasTexture,
  refreshTextureSampling,
  releaseForResize,
  proceduralTextureInventory,
} from "./texture-factory";
import { configureTexturePolicy } from "./texture-policy";
afterEach(() => configureTexturePolicy({ anisotropy: 16 }));
it("keeps live albedo mips within the active preset and releases records on disposal", () => {
  configureTexturePolicy({ anisotropy: 4 });
  const t = makeCanvasTexture(
    { name: "tile", role: "color", repeat: true, cachePath: "tile.ktx2" },
    { width: 8, height: 4 } as HTMLCanvasElement,
  );
  expect(t.colorSpace).toBe(SRGBColorSpace);
  expect(t.wrapS).toBe(RepeatWrapping);
  expect(t.anisotropy).toBe(4);
  expect(t.userData.cachePath).toBe("tile.ktx2");
  expect(proceduralTextureInventory()).toContainEqual(
    expect.objectContaining({ name: "tile", bytes: 172, levels: 4 }),
  );
  configureTexturePolicy({ anisotropy: 8 });
  refreshTextureSampling();
  expect(t.anisotropy).toBe(8);
  t.dispose();
  expect(proceduralTextureInventory()).toHaveLength(0);
});
it("counts a resized scalar field once and never filters light indices", () => {
  const t = makeDataTexture(
    { name: "field", role: "data", sampling: "nearest" },
    new Uint8Array(4),
    2,
    2,
    RedFormat,
  );
  expect(t.colorSpace).toBe(NoColorSpace);
  expect(t.minFilter).toBe(NearestFilter);
  releaseForResize(t);
  t.image = { data: new Uint8Array(16), width: 4, height: 4 };
  expect(proceduralTextureInventory()).toEqual([
    expect.objectContaining({ bytes: 16, levels: 1, anisotropy: 1 }),
  ]);
  t.dispose();
  expect(proceduralTextureInventory()).toHaveLength(0);
});
it("rejects anonymous textures", () =>
  expect(() => makeDataTexture({ name: " ", role: "color" })).toThrow(/name/));
