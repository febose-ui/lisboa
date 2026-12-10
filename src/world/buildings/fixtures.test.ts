import { describe, expect, it } from "vitest";
import { buildBuildingsGroup, buildChunkBuildingGeometry } from "./builder";
import { loadBuildingsFixture } from "./fixtures";
import { resolveBuildingHeight } from "./height";
import { createBuildingMassingMaterial } from "./material";

describe("buildings fixtures", () => {
  it("loads a four-tile grey district with accepted masses and rejected junk", () => {
    const fixture = loadBuildingsFixture("grey-district");
    expect(fixture.name).toBe("grey-district");
    expect(fixture.chunks).toHaveLength(4);
    expect(fixture.chunks.map((chunk) => chunk.id).sort()).toEqual(["0,0", "0,1", "1,0", "1,1"]);

    const material = createBuildingMassingMaterial();
    const result = buildBuildingsGroup(fixture.chunks, material, { sampler: fixture.sampler });
    expect(result.totals.buildings).toBe(21);
    expect(result.totals.accepted).toBe(16);
    expect(result.totals.rejected).toBe(5);
    expect(result.totals.drawCalls).toBe(4);
    expect(result.totals.triangles).toBeGreaterThan(100);
    expect(result.totals.wallQuads).toBeGreaterThan(40);
    expect(result.totals.heightClamped).toBe(0);
    expect(result.totals.maxY).toBeGreaterThan(fixture.minHeight);
    for (const built of result.built) {
      expect(built.mesh.visible).toBe(true);
      expect(built.warnings.length).toBeGreaterThanOrEqual(0);
    }
    const rejects = result.built.flatMap((built) => built.warnings);
    expect(rejects.some((warning) => warning.startsWith("degenerate:bowtie"))).toBe(true);

    const first = fixture.chunks[0];
    const lShape = first?.buildings.find((area) => area.id === "pombaline:l-shape");
    expect(lShape).toBeDefined();
    if (lShape) {
      const resolved = resolveBuildingHeight(
        { footprint: lShape.footprint, tags: lShape.tags },
        { sampler: fixture.sampler },
      );
      expect(resolved.source).toBe("levels");
      expect(resolved.height).toBeCloseTo(13.8, 6);
      expect(resolved.baseY).toBeLessThan(resolved.groundY);
    }

    for (const built of result.built) built.geometry.dispose();
    material.dispose();
  });

  it("loads a flat seam fixture that splits features across both axes", () => {
    const fixture = loadBuildingsFixture("seam-block");
    expect(fixture.chunks).toHaveLength(4);
    expect(fixture.minHeight).toBe(12);
    expect(fixture.maxHeight).toBe(12);
    expect(fixture.sampler.getHeightAt(125, 125)).toBeCloseTo(12, 6);
    expect(fixture.sampler.getHeightAt(375, 125)).toBeCloseTo(12, 6);

    const material = createBuildingMassingMaterial();
    const result = buildBuildingsGroup(fixture.chunks, material, { sampler: fixture.sampler });
    expect(result.totals.accepted).toBe(4);
    expect(result.totals.rejected).toBe(0);
    expect(result.totals.seamEdgesSkipped).toBeGreaterThanOrEqual(4);
    for (const built of result.built) {
      if (built.stats.buildings === 0) continue;
      expect(built.stats.maxY).toBeCloseTo(11.75 + 15.5, 6);
    }
    for (const built of result.built) built.geometry.dispose();
    material.dispose();
  });

  it("loads a dense 192-building benchmark with one draw per tile", () => {
    const fixture = loadBuildingsFixture("dense-blocks");
    expect(fixture.chunks).toHaveLength(4);
    const material = createBuildingMassingMaterial();
    const result = buildBuildingsGroup(fixture.chunks, material, { sampler: fixture.sampler });
    expect(result.totals.buildings).toBe(192);
    expect(result.totals.accepted).toBe(192);
    expect(result.totals.rejected).toBe(0);
    expect(result.totals.drawCalls).toBe(4);
    expect(result.totals.vertices).toBeGreaterThan(4000);
    expect(result.totals.triangles).toBeGreaterThan(2000);
    expect(result.totals.estimatedBytes).toBeGreaterThan(100_000);
    for (const built of result.built) built.geometry.dispose();
    material.dispose();
  });

  it("raycasts fixture ground for the demo", () => {
    const fixture = loadBuildingsFixture("seam-block");
    const hit = fixture.sampler.raycastGround(
      { x: 125, y: 100, z: 125 },
      { x: 0, y: -1, z: 0 },
      100,
    );
    expect(hit).toBeDefined();
    expect(hit?.position.y).toBeCloseTo(12, 6);
    expect(hit?.distance).toBeCloseTo(88, 6);
    expect(hit?.chunkId).toBe("0,0");
    expect(
      fixture.sampler.raycastGround({ x: 125, y: 100, z: 125 }, { x: 0, y: 1, z: 0 }, 100),
    ).toBeUndefined();
  });

  it("rebuilds identical geometry from the same fixture", () => {
    const fixture = loadBuildingsFixture("grey-district");
    const first = fixture.chunks.map((chunk) =>
      buildChunkBuildingGeometry(chunk, { sampler: fixture.sampler }),
    );
    const second = fixture.chunks.map((chunk) =>
      buildChunkBuildingGeometry(chunk, { sampler: fixture.sampler }),
    );
    for (let index = 0; index < first.length; index++) {
      expect((first[index] as { stats: { triangles: number } }).stats.triangles).toBe(
        (second[index] as { stats: { triangles: number } }).stats.triangles,
      );
      expect(Array.from(first[index]?.geometry.getAttribute("position").array ?? [])).toEqual(
        Array.from(second[index]?.geometry.getAttribute("position").array ?? []),
      );
    }
    for (const result of [...first, ...second]) result.geometry.dispose();
  });
});
