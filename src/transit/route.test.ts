import { describe, expect, it } from "vitest";
import type { GeoLine } from "../contracts";
import { createFunicularFixtures, createTram28Fixture, createTransitFixtureSet } from "./fixtures";
import { createTransitRoute, describeRoute, routeFromGeoLine } from "./route";
import { FIXTURE_SOURCE, ROUTE_SOURCES, describeSource } from "./sources";

describe("transit routes", () => {
  it("builds a deterministic synthetic tram loop", () => {
    const first = createTram28Fixture();
    const second = createTram28Fixture();
    expect(first.points).toEqual(second.points);
    expect(first.loopMode).toBe("loop");
    expect(first.mode).toBe("tram");
    expect(first.stops).toHaveLength(6);
    expect(first.lengthM).toBeCloseTo(second.lengthM, 9);
    expect(first.stops.every((stop) => stop.distanceM > 0 && stop.distanceM < first.lengthM)).toBe(
      true,
    );
    expect(first.provenance).toBe("fixture");
    expect(first.source.verification).toBe("fixture");
    expect(describeRoute(first)).toContain("fixture");
  });

  it("builds three steep shuttle fixtures", () => {
    const funiculars = createFunicularFixtures();
    expect(funiculars).toHaveLength(3);
    for (const route of funiculars) {
      expect(route.mode).toBe("funicular");
      expect(route.loopMode).toBe("shuttle");
      expect(route.stops).toHaveLength(2);
      expect(route.points[0]!.y).toBeLessThan(route.points[route.points.length - 1]!.y);
    }
    expect(createTransitFixtureSet().attribution).toBe("original-cc0");
  });

  it("requires a non-fixture source for imported alignments", () => {
    expect(() =>
      createTransitRoute({
        id: "bad",
        name: "Bad import",
        mode: "tram",
        points: [
          { x: 0, y: 0, z: 0 },
          { x: 0, y: 0, z: 50 },
        ],
        stops: [
          { id: "a", name: "A", distanceM: 10 },
          { id: "b", name: "B", distanceM: 40 },
        ],
        provenance: "imported",
      }),
    ).toThrow(/non-fixture source/);
  });

  it("sanitises non-finite and negative stop dwell overrides", () => {
    const route = createTransitRoute({
      id: "fixture:dwell",
      name: "Dwell fixture",
      mode: "tram",
      points: [
        { x: 0, y: 0, z: 0 },
        { x: 0, y: 0, z: 200 },
      ],
      stops: [
        { id: "a", name: "A", distanceM: 0, dwellSeconds: Number.NaN },
        { id: "b", name: "B", distanceM: 100, dwellSeconds: Number.POSITIVE_INFINITY },
        { id: "c", name: "C", distanceM: 200, dwellSeconds: -5 },
      ],
      loopMode: "shuttle",
    });
    expect(route.stops.find((stop) => stop.id === "a")?.dwellSeconds).toBeUndefined();
    expect(route.stops.find((stop) => stop.id === "b")?.dwellSeconds).toBeUndefined();
    expect(route.stops.find((stop) => stop.id === "c")?.dwellSeconds).toBe(0);
  });

  it("rejects a loop stop on the seam", () => {
    expect(() =>
      createTransitRoute({
        id: "bad-loop",
        name: "Bad loop",
        mode: "tram",
        points: [
          { x: 0, y: 0, z: 0 },
          { x: 0, y: 0, z: 50 },
        ],
        stops: [
          { id: "seam", name: "Seam", distanceM: 0 },
          { id: "middle", name: "Middle", distanceM: 25 },
        ],
        loopMode: "loop",
      }),
    ).toThrow(/strictly inside/);
  });

  it("accepts contract GeoLine geometry from lead integration", () => {
    const line: GeoLine = {
      id: "osm:relation:fixture",
      tags: { route: "tram", ref: "28E" },
      points: [
        { x: 0, z: 0 },
        { x: 0, z: 100 },
      ],
    };
    const route = routeFromGeoLine(line, {
      id: "imported:28e",
      name: "Imported 28E",
      mode: "tram",
      stops: [
        { id: "a", name: "A", distanceM: 12 },
        { id: "b", name: "B", distanceM: 80 },
      ],
      provenance: "imported",
      source: {
        ...ROUTE_SOURCES[0]!,
        verification: "candidate",
        alignmentIncluded: true,
      },
      defaultY: 42,
    });
    expect(route.lengthM).toBeCloseTo(100, 6);
    expect(route.points.every((point) => point.y === 42)).toBe(true);
    expect(route.provenance).toBe("imported");
  });

  it("documents real route sources separately from fixtures", () => {
    expect(ROUTE_SOURCES).toHaveLength(4);
    expect(ROUTE_SOURCES.map((source) => source.line)).toEqual(["28E", "Glória", "Bica", "Lavra"]);
    for (const source of ROUTE_SOURCES) {
      expect(source.verification).toBe("candidate");
      expect(source.alignmentIncluded).toBe(false);
      expect(source.url.length).toBeGreaterThan(0);
      expect(source.license).toBe("ODbL-1.0");
      expect(source.attribution).toContain("OpenStreetMap");
      expect(describeSource(source)).toContain("not loaded");
    }
    expect(FIXTURE_SOURCE.verification).toBe("fixture");
    expect(FIXTURE_SOURCE.license).toBe("CC0-1.0");
  });
});
