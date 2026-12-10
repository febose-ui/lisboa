import { describe, expect, it } from "vitest";
import { preparedHeightGrid, sampleHeight } from "./height-grid";
import { TERRAIN_FIXTURE_DATA, decodeFixtureTile, loadTerrainFixture } from "./fixtures";
import { buildTerrainGeometry } from "./mesh";
import { createStaticTerrainSampler } from "./terrain-sampler";

describe("real Skadi terrain fixtures", () => {
  it("decodes the base64 sample payload", () => {
    const tile = TERRAIN_FIXTURE_DATA.monsanto.tiles[0]!;
    const grid = decodeFixtureTile(tile);
    expect(grid.columns).toBe(26);
    expect(grid.rows).toBe(26);
    expect(grid.samples).toHaveLength(676);
    expect(grid.bounds).toEqual(tile.bounds);
    const heights = grid.samples.filter((value): value is number => value !== null);
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(tile.minHeight - 0.05);
    expect(Math.max(...heights)).toBeLessThanOrEqual(tile.maxHeight + 0.05);
  });

  it("keeps genuine Monsanto and Alfama elevations", () => {
    const monsanto = loadTerrainFixture("monsanto");
    expect(monsanto.chunks).toHaveLength(4);
    expect(monsanto.source.license).toBe(
      "https://github.com/tilezen/joerd/blob/master/docs/attribution.md",
    );
    expect(monsanto.minHeight).toBeGreaterThan(170);
    expect(monsanto.maxHeight).toBeGreaterThan(215);

    const alfama = loadTerrainFixture("alfama");
    expect(alfama.chunks).toHaveLength(4);
    expect(alfama.maxHeight).toBeGreaterThan(20);
    expect(alfama.maxHeight).toBeLessThan(140);
    expect(alfama.minHeight).toBeGreaterThan(-2);

    const sampler = createStaticTerrainSampler(monsanto.chunks);
    // Centre of the peak tile (-20,-11), around the Monsanto ridge.
    expect(sampler.getHeightAt(-4875, -2625)).toBeGreaterThan(190);
    const hit = sampler.raycastGround({ x: -4875, y: 400, z: -2625 }, { x: 0, y: -1, z: 0 }, 400);
    expect(hit).toBeDefined();
    expect(hit?.chunkId).toBe("-20,-11");
    expect(hit?.position.y).toBeCloseTo(sampler.getHeightAt(-4875, -2625) ?? 0, 6);
  });

  it("shares seam samples exactly between adjacent fixture tiles", () => {
    for (const name of ["alfama", "monsanto"] as const) {
      const fixture = loadTerrainFixture(name);
      const grids = fixture.chunks.map((chunk) => ({
        bounds: chunk.bounds,
        grid: preparedHeightGrid(chunk.terrain.heightmap),
      }));
      for (let i = 0; i < grids.length; i++) {
        for (let j = i + 1; j < grids.length; j++) {
          const a = grids[i]!;
          const b = grids[j]!;
          if (a.bounds.maxX !== b.bounds.minX && b.bounds.maxX !== a.bounds.minX) continue;
          const x = a.bounds.maxX === b.bounds.minX ? a.bounds.maxX : a.bounds.minX;
          const minZ = Math.max(a.bounds.minZ, b.bounds.minZ);
          const maxZ = Math.min(a.bounds.maxZ, b.bounds.maxZ);
          for (let z = minZ; z <= maxZ; z += 25) {
            expect(sampleHeight(a.grid, x, z)).toBe(sampleHeight(b.grid, x, z));
          }
        }
      }
    }
  });

  it("builds LOD geometry from the fixture with a splat overlay", () => {
    const fixture = loadTerrainFixture("monsanto", { overlay: true });
    const chunk = fixture.chunks[0]!;
    expect(chunk.roads.length).toBeGreaterThan(0);
    expect(chunk.landuse.length).toBeGreaterThan(0);
    const lod0 = buildTerrainGeometry(chunk, { lod: 0, skirt: 2 });
    const lod2 = buildTerrainGeometry(chunk, { lod: 2, skirt: 2 });
    expect(lod0.vertices).toBeGreaterThan(lod2.vertices);
    expect(lod0.triangles).toBeGreaterThan(lod2.triangles);
    const splat = lod0.geometry.getAttribute("aSplat");
    expect(splat.count).toBe(lod0.vertices);
    let forest = 0;
    for (let i = 0; i < splat.count; i++) forest += splat.getW(i);
    expect(forest / splat.count).toBeGreaterThan(0.2);
    lod0.geometry.dispose();
    lod2.geometry.dispose();
  });
});
