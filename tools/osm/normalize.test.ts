import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { CONTRACT_VERSION } from "../../src/contracts";
import type { OverpassElement } from "./osm-types";
import { parseOverpassResponse } from "./osm-types";
import { normalizeSources } from "./pipeline";
import { buildPreview } from "./preview";
import { syntheticRaster } from "./testing";
import { parseOneway } from "./tag-mapping";

const HERE = dirname(fileURLToPath(import.meta.url));

function fixtureElements(): OverpassElement[] {
  const text = readFileSync(join(HERE, "fixtures/osm-sample.json"), "utf8");
  return [...parseOverpassResponse(text, "fixture").elements];
}

describe("OSM normalization", () => {
  it("keeps explicit direction and implies it only on a motorway or true roundabout", () => {
    expect(parseOneway({ highway: "motorway" })).toBe("forward");
    expect(parseOneway({ highway: "motorway_link" })).toBe("both");
    expect(parseOneway({ highway: "trunk" })).toBe("both");
    expect(parseOneway({ junction: "circular" })).toBe("both");
    expect(parseOneway({ junction: "roundabout" })).toBe("forward");
    expect(parseOneway({ junction: "circular", oneway: "yes" })).toBe("forward");
    expect(parseOneway({ highway: "motorway", oneway: "no" })).toBe("both");
  });
  const normalized = normalizeSources({
    elements: fixtureElements(),
    raster: syntheticRaster(),
    osmTimestamp: "2026-12-10T10:46:36Z",
    stepMetres: 30,
  });
  const { world } = normalized;

  it("emits the contract version, bounds and sources", () => {
    expect(world.contractVersion).toBe(CONTRACT_VERSION);
    expect(world.bounds).toEqual(normalized.bounds);
    expect(world.sources).toHaveLength(2);
    expect(world.sources[0]?.attribution).toContain("OpenStreetMap");
    expect(world.sources[1]?.attribution).toMatch(/copernicus/i);
    expect(world.heightmap.columns).toBeGreaterThan(100);
    expect(world.heightmap.rows).toBeGreaterThan(100);
    expect(world.heightmap.samples).toHaveLength(world.heightmap.columns * world.heightmap.rows);
  });

  it("maps road classes, lanes, direction, speed and structure", () => {
    expect(world.roads.map((road) => road.id)).toEqual([
      "way/1001",
      "way/1002",
      "way/1003",
      "way/1004",
    ]);
    const primary = world.roads.find((road) => road.id === "way/1001");
    expect(primary?.class).toBe("primary");
    expect(primary?.lanes).toBe(4);
    expect(primary?.oneway).toBe("both");
    expect(primary?.speedKph).toBe(50);
    expect(primary?.layer).toBe(0);
    expect(primary?.bridge).toBe(false);
    expect(primary?.nodeIds).toEqual(["node/1", "node/2", "node/3"]);

    const residential = world.roads.find((road) => road.id === "way/1002");
    expect(residential?.oneway).toBe("reverse");
    expect(residential?.speedKph).toBe(30);

    const motorway = world.roads.find((road) => road.id === "way/1003");
    expect(motorway?.bridge).toBe(true);
    expect(motorway?.layer).toBe(1);
    expect(motorway?.speedKph).toBe(161);

    const footway = world.roads.find((road) => road.id === "way/1004");
    expect(footway?.class).toBe("path");
    expect(footway?.lanes).toBe(0);
  });

  it("extrudes building footprints including multipolygon holes", () => {
    expect(world.buildings.map((building) => building.id)).toEqual([
      "relation/2001",
      "way/1006",
      "way/1007",
      "way/1013",
    ]);
    const relation = world.buildings.find((building) => building.id === "relation/2001");
    expect(relation?.footprint.holes).toHaveLength(1);
    expect(relation?.tags.building).toBe("yes");
    const house = world.buildings.find((building) => building.id === "way/1007");
    expect(house?.footprint.outer).toHaveLength(3);
  });

  it("separates landuse and water, retaining water holes", () => {
    expect(world.landuse.map((area) => area.id)).toEqual(["way/1008", "way/1010"]);
    expect(world.water.map((area) => area.id)).toEqual(["relation/2002", "way/1009", "way/1015"]);
    const pond = world.water.find((area) => area.id === "relation/2002");
    expect(pond?.footprint.holes).toHaveLength(1);
    expect(world.landuse.some((area) => area.id === "way/1009")).toBe(false);
  });

  it("keeps explicitly mapped pedestrian areas as pavement, not graph edges", () => {
    const closedWay = fixtureElements().find(({ id, type }) => type === "way" && id === 1006)!;
    const plaza = {
      ...closedWay,
      id: 5010,
      tags: { highway: "pedestrian", area: "yes", surface: "fine_gravel" },
    };
    const { world } = normalizeSources({
      elements: [plaza],
      raster: syntheticRaster(),
      osmTimestamp: null,
      stepMetres: 30,
    });
    expect(world.roads).toHaveLength(0);
    expect(world.landuse[0]).toMatchObject({ id: "way/5010", tags: plaza.tags });
  });

  it("keeps rail lines and POIs, ignoring non-POI bus stops", () => {
    expect(world.rail.map((line) => line.id)).toEqual(["way/1005"]);
    expect(world.rail[0]?.tags.railway).toBe("tram");
    expect(world.pois.map((poi) => poi.id)).toEqual([
      "node/3001",
      "node/3002",
      "node/3003",
      "way/1012",
      "way/1013",
    ]);
    expect(world.pois.some((poi) => poi.id === "node/3004")).toBe(false);
  });

  it("produces deterministic sorted output", () => {
    const again = normalizeSources({
      elements: [...fixtureElements()].reverse(),
      raster: syntheticRaster(),
      osmTimestamp: "2026-12-10T10:46:36Z",
      stepMetres: 30,
    });
    expect(again.world.roads.map((road) => road.id)).toEqual(world.roads.map((road) => road.id));
    expect(again.world.buildings.map((building) => building.id)).toEqual(
      world.buildings.map((b) => b.id),
    );
  });

  it("samples a complete heightmap with plausible terrain", () => {
    expect(normalized.heightStats.missing).toBe(0);
    expect(normalized.heightStats.minMetres).not.toBeNull();
    expect(normalized.heightStats.maxMetres).not.toBeNull();
    expect(normalized.heightStats.maxMetres ?? 0).toBeGreaterThan(
      normalized.heightStats.minMetres ?? 0,
    );
    const firstMissingSample = world.heightmap.samples.findIndex((sample) => sample === null);
    expect(firstMissingSample).toBe(-1);
  });

  it("resolves relation member geometry from separately fetched ways", () => {
    const stripped = fixtureElements().map((element) =>
      element.type === "relation"
        ? {
            ...element,
            members: (element.members ?? []).map((member) => ({
              type: member.type,
              ref: member.ref,
              role: member.role,
            })),
          }
        : element,
    );
    const result = normalizeSources({
      elements: stripped,
      raster: syntheticRaster(),
      osmTimestamp: null,
      stepMetres: 30,
    });
    const building = result.world.buildings.find((area) => area.id === "relation/2001");
    const water = result.world.water.find((area) => area.id === "relation/2002");
    expect(building?.footprint.holes).toHaveLength(1);
    expect(water?.footprint.holes).toHaveLength(1);
  });

  it("builds a simplified preview with full counts", () => {
    const preview = buildPreview(world, normalized.stats, {
      generatedAt: "2026-12-10T00:00:00.000Z",
      buildingLimit: 2,
      heightmapStride: 4,
    });
    expect(preview.kind).toBe("lisboa-w01-preview");
    expect(preview.buildings.length).toBeLessThanOrEqual(2);
    expect(preview.counts.buildings).toBe(world.buildings.length);
    expect(preview.roads).toHaveLength(world.roads.length);
    expect(preview.heightmap.stride).toBe(4);
  });
});
