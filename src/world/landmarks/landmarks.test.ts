import { describe, expect, it } from "vitest";
import { ARCO_DA_RUA_AUGUSTA } from "./anchors";
import { buildArcoDaRuaAugusta, disposeLandmark } from "./arch";
import { buildTorreDeBelem } from "./belem";
import { buildPracaArcades, disposePracaArcades } from "./arcade";
import { loadLandmarksFixture, PRACA_PLAZA } from "./fixtures";
import { LANDMARK_ANCHORS, buildLisbonLandmarks, disposeLisbonLandmarks } from "./landmarks";
import {
  buildPracaFurniture,
  pracaFurnitureLayout,
  disposePracaFurniture,
} from "../props/furniture";
import { buildVegetation, disposeVegetation, scatterTrees } from "../props/vegetation";

describe("landmark fixture", () => {
  it("provides a synthetic Praça with four streamable chunks", () => {
    const fixture = loadLandmarksFixture("praca-do-comercio");
    expect(fixture.chunks).toHaveLength(4);
    expect(fixture.sampler.getHeightAt(0, 0)).toBe(4.2);
    expect(fixture.sampler.getHeightAt(-28, -92)).toBe(4.2);
    expect(fixture.arch.groundY).toBe(4.2);
    expect(fixture.belem.groundY).toBe(1.2);
    expect(fixture.plaza.centre).toEqual(PRACA_PLAZA.centre);
    for (const chunk of fixture.chunks) {
      expect(chunk.terrain.heightmap.samples.every((sample) => sample === 4.2)).toBe(true);
    }
    const hit = fixture.sampler.raycastGround({ x: 0, y: 20, z: 0 }, { x: 0, y: -1, z: 0 }, 100);
    expect(hit?.position.y).toBe(4.2);
    expect(hit?.distance).toBeCloseTo(15.8, 6);
  });

  it("provides the Belém riverside fixture", () => {
    const fixture = loadLandmarksFixture("belem");
    expect(fixture.sampler.getHeightAt(-6910, 1764)).toBe(1.2);
    expect(fixture.belem.centre.x).toBeCloseTo(-6910.575, 2);
    expect(fixture.sampler.raycastGround({ x: 0, y: 1, z: 0 }, { x: 0, y: 1, z: 0 }, 10)).toBe(
      undefined,
    );
  });
});

describe("live landmark integration", () => {
  it("places both monuments on their surveyed anchors and injected heights", () => {
    const built = buildLisbonLandmarks({ archGroundY: 4.2, belemGroundY: 1.2 });
    expect(built.landmarks).toHaveLength(2);
    const [arch, belem] = built.landmarks;
    expect(arch?.group.position.x).toBeCloseTo(-28.125, 2);
    expect(arch?.group.position.y).toBe(4.2);
    expect(belem?.group.position.z).toBeCloseTo(1764.184, 2);
    expect(belem?.group.position.y).toBe(1.2);
    expect(built.stats.drawCalls).toBe(4);
    expect(built.stats.triangles).toBeGreaterThan(10_000);
    expect(built.stats.triangles).toBeLessThan(30_000);
    expect(built.stats.buildMs).toBeLessThan(3000);
    expect(LANDMARK_ANCHORS).toHaveLength(2);
    expect(LANDMARK_ANCHORS[0]?.id).toBe(ARCO_DA_RUA_AUGUSTA.osmId);
    disposeLisbonLandmarks(built);
  });

  it("can skip Belém for the Praça-only slice", () => {
    const built = buildLisbonLandmarks({ archGroundY: 4.2, includeBelem: false });
    expect(built.landmarks).toHaveLength(1);
    expect(built.stats.drawCalls).toBe(3);
    disposeLisbonLandmarks(built);
  });
});

describe("Praça fixture costs", () => {
  it("builds the arch, arcades, furniture and trees inside budget", () => {
    const fixture = loadLandmarksFixture("praca-do-comercio");
    const arch = buildArcoDaRuaAugusta({ survey: fixture.arch });
    const belem = buildTorreDeBelem({ survey: fixture.belem });
    const arcades = buildPracaArcades({
      centre: fixture.plaza.centre,
      width: fixture.plaza.width,
      depth: fixture.plaza.depth,
      groundY: fixture.plaza.surfaceY,
    });
    const furniture = buildPracaFurniture(
      pracaFurnitureLayout({
        centre: fixture.plaza.centre,
        width: fixture.plaza.width,
        depth: fixture.plaza.depth,
        arch: { centre: fixture.arch.centre, yaw: fixture.arch.yaw },
      }),
      { sampler: fixture.sampler },
    );
    const trees = scatterTrees([fixture.grove], {
      sampler: fixture.sampler,
      seed: 12,
      densityPerHectare: 160,
      minSpacingM: 4,
    });
    const vegetation = buildVegetation(trees);
    const drawCalls =
      arch.stats.drawCalls +
      belem.stats.drawCalls +
      arcades.stats.drawCalls +
      furniture.stats.drawCalls +
      vegetation.stats.drawCalls;
    const triangles =
      arch.stats.triangles +
      belem.stats.triangles +
      arcades.stats.triangles +
      furniture.stats.triangles +
      vegetation.stats.triangles;
    // One LOD0 Praça slice: monuments + four arcade wings + furniture + trees.
    expect(drawCalls).toBeLessThanOrEqual(20);
    expect(triangles).toBeLessThan(160_000);
    expect(triangles).toBeGreaterThan(30_000);
    disposeLandmark(arch);
    disposePracaArcades(arcades);
    disposePracaFurniture(furniture);
    disposeVegetation(vegetation);
    disposeLandmark(belem);
  });
});
