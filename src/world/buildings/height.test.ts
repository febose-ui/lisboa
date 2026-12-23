import { describe, expect, it } from "vitest";
import type { PolygonFootprint, TerrainSampler } from "../../contracts";
import {
  BUILDING_TYPE_HEIGHTS,
  DISTRICT_PROFILES,
  UPHILL_HEIGHT_SHARE,
  classifyDistrict,
  parseLengthTag,
  parseLevelsTag,
  resolveBuildingHeight,
  tintForBuilding,
} from "./height";

function rect(minX: number, minZ: number, maxX: number, maxZ: number): PolygonFootprint {
  return {
    outer: [
      { x: minX, z: minZ },
      { x: maxX, z: minZ },
      { x: maxX, z: maxZ },
      { x: minX, z: maxZ },
    ],
    holes: [],
  };
}

function fakeSampler(heightAt: (x: number, z: number) => number): TerrainSampler {
  return { getHeightAt: heightAt, raycastGround: () => undefined };
}

const pombaline = rect(40, 40, 80, 80);
const alfama = rect(600, 200, 640, 240);

describe("tag parsing", () => {
  it("parses metres, decimal commas and feet", () => {
    expect(parseLengthTag("12")).toBe(12);
    expect(parseLengthTag("12.5 m")).toBe(12.5);
    expect(parseLengthTag("12,5")).toBe(12.5);
    expect(parseLengthTag("40 ft")).toBeCloseTo(12.192, 6);
    expect(parseLengthTag("40'")).toBeCloseTo(12.192, 6);
    expect(parseLengthTag("  ")).toBeUndefined();
    expect(parseLengthTag("tall")).toBeUndefined();
  });

  it("accepts only non-negative numeric levels", () => {
    expect(parseLevelsTag("4")).toBe(4);
    expect(parseLevelsTag("4.5")).toBe(4.5);
    expect(parseLevelsTag("0")).toBe(0);
    expect(parseLevelsTag("-1")).toBeUndefined();
    expect(parseLevelsTag("4;5")).toBeUndefined();
    expect(parseLevelsTag("four")).toBeUndefined();
  });
});

describe("building heights", () => {
  it("prefers an explicit height tag", () => {
    const resolved = resolveBuildingHeight({
      footprint: pombaline,
      tags: { height: "22", "building:levels": "8" },
    });
    expect(resolved.source).toBe("height");
    expect(resolved.height).toBe(22);
    expect(resolved.levels).toBe(8);
    expect(resolved.district.id).toBe("pombaline");
  });

  it("derives height from building:levels with a taller ground floor", () => {
    const resolved = resolveBuildingHeight({
      footprint: pombaline,
      tags: { "building:levels": "4" },
    });
    expect(resolved.source).toBe("levels");
    expect(resolved.height).toBeCloseTo(4.2 + 3 * 3.2, 6);
  });

  it("adds roof levels to a level-derived height", () => {
    const resolved = resolveBuildingHeight({
      footprint: pombaline,
      tags: { "building:levels": "4", "roof:levels": "1" },
    });
    expect(resolved.height).toBeCloseTo(4.2 + 3 * 3.2 + 2.8, 6);
    expect(resolved.roofHeight).toBeCloseTo(2.8, 6);
  });

  it("falls back to the district default when tags are missing or malformed", () => {
    const fallback = resolveBuildingHeight({ footprint: pombaline, tags: {} });
    expect(fallback.source).toBe("district");
    expect(fallback.district.defaultLevels).toBe(4);
    expect(fallback.height).toBeCloseTo(13.8, 6);

    const malformed = resolveBuildingHeight({
      footprint: alfama,
      tags: { "building:levels": "many" },
    });
    expect(malformed.district.id).toBe("alfama");
    expect(malformed.source).toBe("district");
    expect(malformed.height).toBeCloseTo(3.6 + 2 * 2.9, 6);
  });

  it("places foundations on the lowest sampled ground", () => {
    const sloped = fakeSampler((x) => 10 + x / 10);
    const resolved = resolveBuildingHeight(
      { footprint: rect(0, 0, 100, 50), tags: { height: "20" } },
      { sampler: sloped, foundationDepth: 0.5 },
    );
    expect(resolved.groundY).toBeCloseTo(10, 6);
    expect(resolved.uphillY).toBeCloseTo(20, 6);
    expect(resolved.baseY).toBeCloseTo(9.5, 6);
    // Houses keep their height from the lowest corner, so terraces above
    // them keep their view.
    expect(resolved.topY).toBeCloseTo(30, 6);
  });

  it("keeps civic frontages above the uphill street", () => {
    const sloped = fakeSampler((x) => 10 + x / 10);
    const resolved = resolveBuildingHeight(
      { footprint: rect(0, 0, 100, 50), tags: { building: "church", height: "20" } },
      { sampler: sloped },
    );
    // A 10 m fall across the footprint would bury half the uphill frontage;
    // three quarters of the height stays above the high side instead.
    expect(resolved.topY).toBeCloseTo(20 + 20 * UPHILL_HEIGHT_SHARE, 6);
  });

  it("gives untagged churches a nave height instead of a district block", () => {
    const flat = fakeSampler(() => 0);
    const church = resolveBuildingHeight(
      { footprint: rect(0, 0, 40, 20), tags: { building: "church" } },
      { sampler: flat },
    );
    expect(church.topY).toBeCloseTo(BUILDING_TYPE_HEIGHTS.church!, 6);
    const tagged = resolveBuildingHeight(
      { footprint: rect(0, 0, 40, 20), tags: { building: "church", "building:levels": "2" } },
      { sampler: flat },
    );
    expect(tagged.source).toBe("levels");
  });

  it("keeps the tagged height on gentle slopes", () => {
    const gentle = fakeSampler((x) => 10 + x / 100);
    const resolved = resolveBuildingHeight(
      { footprint: rect(0, 0, 100, 50), tags: { height: "20" } },
      { sampler: gentle },
    );
    expect(resolved.topY).toBeCloseTo(30, 6);
  });

  it("honours min_height as an elevated base", () => {
    const flat = fakeSampler(() => 12);
    const resolved = resolveBuildingHeight(
      { footprint: pombaline, tags: { height: "20", min_height: "4" } },
      { sampler: flat },
    );
    expect(resolved.elevationAboveGround).toBe(4);
    expect(resolved.baseY).toBeCloseTo(16, 6);
    expect(resolved.topY).toBeCloseTo(32, 6);
  });

  it("falls back to a grounded building when its tagged base exceeds its roof", () => {
    const resolved = resolveBuildingHeight({
      footprint: pombaline,
      tags: { height: "12", min_height: "20" },
    });
    expect(resolved.elevationAboveGround).toBe(0);
    expect(resolved.topY).toBe(12);
  });

  it("uses zero ground when no sampler is injected", () => {
    const resolved = resolveBuildingHeight(
      { footprint: pombaline, tags: { height: "10" } },
      { foundationDepth: 0.25 },
    );
    expect(resolved.groundY).toBe(0);
    expect(resolved.baseY).toBeCloseTo(-0.25, 6);
  });

  it("clamps implausible and tiny heights", () => {
    const huge = resolveBuildingHeight({ footprint: pombaline, tags: { height: "900" } });
    expect(huge.height).toBe(300);
    expect(huge.clamped).toBe(true);

    const tiny = resolveBuildingHeight({ footprint: pombaline, tags: { height: "0.5" } });
    expect(tiny.height).toBe(2.5);
    expect(tiny.clamped).toBe(true);
  });

  it("converts a feet height tag", () => {
    const resolved = resolveBuildingHeight({ footprint: pombaline, tags: { height: "40 ft" } });
    expect(resolved.height).toBeCloseTo(12.192, 6);
  });
});

describe("districts and tints", () => {
  it("classifies the reference areas", () => {
    expect(classifyDistrict({ x: 0, z: 0 }).id).toBe("pombaline");
    expect(classifyDistrict({ x: 600, z: 200 }).id).toBe("alfama");
    expect(classifyDistrict({ x: -2500, z: 0 }).id).toBe("monsanto");
    expect(classifyDistrict({ x: -6000, z: 0 }).id).toBe("alfragide");
    expect(classifyDistrict({ x: 12000, z: 12000 }).id).toBe("urban");
  });

  it("produces deterministic near-grey wall and roof tints", () => {
    const wall = tintForBuilding("pombaline:courtyard", DISTRICT_PROFILES.pombaline, "wall");
    const again = tintForBuilding("pombaline:courtyard", DISTRICT_PROFILES.pombaline, "wall");
    const roof = tintForBuilding("pombaline:courtyard", DISTRICT_PROFILES.pombaline, "roof");
    expect(wall).toEqual(again);
    expect(Math.max(...wall) - Math.min(...wall)).toBeLessThan(0.1);
    expect(roof[0]).toBeLessThan(wall[0] as number);
    for (const channel of [...wall, ...roof]) {
      expect(channel).toBeGreaterThanOrEqual(0);
      expect(channel).toBeLessThanOrEqual(1);
    }
  });
});
