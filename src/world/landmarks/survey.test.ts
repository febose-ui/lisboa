import { describe, expect, it } from "vitest";
import type { TerrainSampler } from "../../contracts";
import { ARCO_DA_RUA_AUGUSTA, TORRE_DE_BELEM, surveyDefinition } from "./anchors";
import {
  frontageFromYaw,
  localBasis,
  orientedExtents,
  pointInRing,
  polygonArea,
  polygonCentroid,
  resolveLandmarkGround,
  surveyFootprint,
  toLocalXZ,
  yawFromFrontage,
} from "./survey";

const SQUARE = [
  { x: -5, z: -5 },
  { x: 5, z: -5 },
  { x: 5, z: 5 },
  { x: -5, z: 5 },
];

describe("landmark survey frame", () => {
  it("places the Rua Augusta arch on the brief's -28 / -92 m footprint", () => {
    const survey = surveyDefinition(ARCO_DA_RUA_AUGUSTA, { groundY: 4.2 });
    expect(survey.centre.x).toBeCloseTo(-28.125, 2);
    expect(survey.centre.z).toBeCloseTo(-91.699, 2);
    expect(survey.width).toBeCloseTo(20.54, 1);
    expect(survey.depth).toBeCloseTo(16.74, 1);
    expect(survey.areaM2).toBeCloseTo(304.7, 0);
    expect(survey.groundY).toBe(4.2);
  });

  it("faces the arch south onto the Praça", () => {
    const survey = surveyDefinition(ARCO_DA_RUA_AUGUSTA, { groundY: 0 });
    expect(survey.yaw).toBeCloseTo(0.282, 3);
    expect(survey.frontage.z).toBeGreaterThan(0.95);
    expect(survey.frontage.x).toBeGreaterThan(0.25);
    // Rua Augusta runs through the arch: its axis matches the frontage.
    const street = { x: -26 - -30, z: -85.2 - -99 };
    const fromStreet = yawFromFrontage(street);
    expect(survey.yaw).toBeCloseTo(fromStreet, 4);
    expect(frontageFromYaw(survey.yaw).x).toBeCloseTo(survey.frontage.x, 12);
  });

  it("surveys the Torre de Belém with the bastion facing the Tagus", () => {
    const survey = surveyDefinition(TORRE_DE_BELEM, { groundY: 1.2 });
    expect(survey.centre.x).toBeCloseTo(-6910.575, 2);
    expect(survey.centre.z).toBeCloseTo(1764.184, 2);
    expect(survey.width).toBeCloseTo(41.25, 1);
    expect(survey.depth).toBeCloseTo(25.32, 1);
    expect(survey.frontage.x).toBeLessThan(-0.95);
    expect(survey.frontage.z).toBeLessThan(0);
  });

  it("computes extents in the landmark's own frame", () => {
    const yaw = yawFromFrontage({ x: 1, z: 0 });
    const extents = orientedExtents(SQUARE, { x: 0, z: 0 }, yaw);
    expect(extents.width).toBeCloseTo(10, 6);
    expect(extents.depth).toBeCloseTo(10, 6);
    const basis = localBasis(yaw);
    expect(basis.forward.x).toBeCloseTo(1, 12);
    expect(basis.forward.z).toBeCloseTo(0, 12);
    expect(basis.right.z).toBeCloseTo(-1, 12);
  });

  it("round-trips local coordinates", () => {
    const centre = { x: 12, z: -34 };
    const yaw = 0.7;
    const local = { x: 4, z: -9 };
    const basis = localBasis(yaw);
    const world = {
      x: centre.x + basis.right.x * local.x + basis.forward.x * local.z,
      z: centre.z + basis.right.z * local.x + basis.forward.z * local.z,
    };
    const back = toLocalXZ(world, centre, yaw);
    expect(back.x).toBeCloseTo(local.x, 10);
    expect(back.z).toBeCloseTo(local.z, 10);
  });

  it("measures polygon area and centroid", () => {
    expect(polygonArea(SQUARE)).toBe(100);
    const centroid = polygonCentroid(SQUARE);
    expect(centroid.x).toBeCloseTo(0, 9);
    expect(centroid.z).toBeCloseTo(0, 9);
  });
});

describe("injected landmark ground", () => {
  const survey = surveyDefinition(ARCO_DA_RUA_AUGUSTA, { groundY: 0 });
  const surface = 4.2;

  function pavementSampler(insideHeight: number, outsideHeight: number): TerrainSampler {
    return {
      getHeightAt: (x, z) =>
        pointInRing({ x, z }, ARCO_DA_RUA_AUGUSTA.ring) ? insideHeight : outsideHeight,
      raycastGround: () => undefined,
    };
  }

  it("prefers an explicit street height over the terrain sampler", () => {
    expect(
      resolveLandmarkGround(survey, {
        sampler: pavementSampler(30, 5),
        groundY: surface,
      }),
    ).toBe(surface);
  });

  it("samples the pavement outside the frontage, not the roof over the footprint", () => {
    // The GLO-30 surface model reads the monument roof (30 m) inside the ring.
    expect(resolveLandmarkGround(survey, { sampler: pavementSampler(30, 5) })).toBe(5);
  });

  it("falls back cleanly without terrain", () => {
    expect(resolveLandmarkGround(survey, {})).toBe(0);
    expect(resolveLandmarkGround(survey, { fallbackGroundY: 1.5 })).toBe(1.5);
  });

  it("keeps the surveyed ring for later clipping and placement", () => {
    const derived = surveyFootprint(ARCO_DA_RUA_AUGUSTA.ring, {
      id: "probe",
      name: "Probe",
      frontage: ARCO_DA_RUA_AUGUSTA.frontage,
      groundY: 0,
    });
    expect(derived.ring).toHaveLength(ARCO_DA_RUA_AUGUSTA.ring.length);
    expect(derived.ring[0]?.x).toBeCloseTo(-20.707, 3);
    expect(pointInRing({ x: -28, z: -92 }, derived.ring)).toBe(true);
    expect(pointInRing({ x: 0, z: 0 }, derived.ring)).toBe(false);
  });
});
