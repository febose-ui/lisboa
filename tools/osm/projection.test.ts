import { describe, expect, it } from "vitest";
import proj4 from "proj4";
import { GEOGRAPHIC_BOUNDS, ORIGIN } from "../../src/contracts/coordinates";
import {
  CONTROL_POINTS,
  geographicToLocal,
  geographicToUtm,
  localToGeographic,
  projectedExtent,
  utmToGeographic,
  verifyControlPoints,
} from "./projection";

const UTM = "EPSG:32629";

describe("UTM 29N projection", () => {
  it("matches the contract origin exactly", () => {
    const { x, z } = geographicToLocal(ORIGIN);
    expect(Math.abs(x)).toBeLessThan(0.001);
    expect(Math.abs(z)).toBeLessThan(0.001);
  });

  it("matches every published control point within 1 mm", () => {
    for (const check of verifyControlPoints()) {
      expect(check.errorMm, check.name).toBeLessThan(1);
    }
  });

  it("cross-checks proj4 on a grid across the contract bbox", () => {
    let maxError = 0;
    for (let latStep = 0; latStep <= 4; latStep += 1) {
      for (let lonStep = 0; lonStep <= 4; lonStep += 1) {
        const latitude =
          GEOGRAPHIC_BOUNDS.south +
          (latStep / 4) * (GEOGRAPHIC_BOUNDS.north - GEOGRAPHIC_BOUNDS.south);
        const longitude =
          GEOGRAPHIC_BOUNDS.west +
          (lonStep / 4) * (GEOGRAPHIC_BOUNDS.east - GEOGRAPHIC_BOUNDS.west);
        const ours = geographicToUtm({ latitude, longitude });
        const reference = proj4("EPSG:4326", UTM, [longitude, latitude]);
        const easting = reference[0];
        const northing = reference[1];
        if (easting === undefined || northing === undefined)
          throw new Error("proj4 returned no coordinates");
        maxError = Math.max(maxError, Math.hypot(ours.easting - easting, ours.northing - northing));
      }
    }
    expect(maxError * 1000).toBeLessThan(1);
  });

  it("round-trips geographic coordinates", () => {
    for (const [latitude, longitude] of [
      [38.68, -9.25],
      [38.707616, -9.13649],
      [38.78, -9.12],
      [38.7, -9.2],
    ] as const) {
      const utm = geographicToUtm({ latitude, longitude });
      const roundTrip = utmToGeographic(utm);
      expect(Math.abs(roundTrip.latitude - latitude)).toBeLessThan(1e-9);
      expect(Math.abs(roundTrip.longitude - longitude)).toBeLessThan(1e-9);
      const local = geographicToLocal({ latitude, longitude });
      const back = localToGeographic(local);
      expect(Math.abs(back.latitude - latitude)).toBeLessThan(1e-9);
      expect(Math.abs(back.longitude - longitude)).toBeLessThan(1e-9);
    }
  });

  it("keeps the contract origin control point", () => {
    const origin = CONTROL_POINTS[0];
    expect(origin?.latitude).toBe(ORIGIN.latitude);
    expect(origin?.longitude).toBe(ORIGIN.longitude);
  });

  it("snaps the projected extent outwards to the heightmap grid", () => {
    const extent = projectedExtent(30);
    expect(extent.snapped.minX).toBeLessThanOrEqual(extent.raw.minX);
    expect(extent.snapped.minZ).toBeLessThanOrEqual(extent.raw.minZ);
    expect(extent.snapped.maxX).toBeGreaterThanOrEqual(extent.raw.maxX);
    expect(extent.snapped.maxZ).toBeGreaterThanOrEqual(extent.raw.maxZ);
    expect(Math.abs((extent.snapped.minX % 30) + 0)).toBeLessThan(1e-9);
    expect(Math.abs((extent.snapped.maxX % 30) + 0)).toBeLessThan(1e-9);
    expect(Math.abs((extent.snapped.minZ % 30) + 0)).toBeLessThan(1e-9);
    expect(Math.abs((extent.snapped.maxZ % 30) + 0)).toBeLessThan(1e-9);
    expect(extent.snapped.maxX - extent.snapped.minX).toBeGreaterThan(10_000);
    expect(extent.snapped.maxZ - extent.snapped.minZ).toBeGreaterThan(10_000);
  });
});
