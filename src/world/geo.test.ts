import { describe, expect, it } from "vitest";
import { CONTROL_POINTS, geographicToLocal } from "../../tools/osm/projection";
import { ORIGIN_UTM } from "../contracts";
import { geoToLocal } from "./geo";

describe("runtime projection", () => {
  it("matches the pipeline projection at every control point", () => {
    for (const point of CONTROL_POINTS) {
      const runtime = geoToLocal(point.latitude, point.longitude);
      const pipeline = geographicToLocal(point);
      expect(runtime.x).toBeCloseTo(pipeline.x, 6);
      expect(runtime.z).toBeCloseTo(pipeline.z, 6);
      expect(runtime.x).toBeCloseTo(point.easting - ORIGIN_UTM.easting, 2);
      expect(runtime.z).toBeCloseTo(ORIGIN_UTM.northing - point.northing, 2);
    }
  });
});
