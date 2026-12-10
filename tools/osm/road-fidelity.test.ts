import { describe, expect, it } from "vitest";

import type { OverpassElement } from "./osm-types";
import {
  ROAD_FIDELITY_SCHEMA,
  buildRoadFidelityIndex,
  formatRoadFidelityReport,
} from "./road-fidelity";
import { geographicToLocal } from "./projection";

const A = { lat: 38.707616, lon: -9.13649 };
const B = { lat: 38.7077, lon: -9.1364 };
const C = { lat: 38.7078, lon: -9.1365 };

function node(
  id: number,
  point: { lat: number; lon: number },
  tags?: Record<string, string>,
): OverpassElement {
  return {
    type: "node",
    id,
    lat: point.lat,
    lon: point.lon,
    ...(tags !== undefined ? { tags } : {}),
  };
}

function way(
  id: number,
  nodes: readonly number[],
  geometry: readonly { lat: number; lon: number }[],
  tags: Record<string, string>,
): OverpassElement {
  return { type: "way", id, nodes, geometry, tags };
}

function restriction(
  id: number,
  members: OverpassElement["members"],
  tags: Record<string, string>,
): OverpassElement {
  return { type: "relation", id, members, tags };
}

describe("buildRoadFidelityIndex traffic signals", () => {
  it("keeps exact OSM node ids, coordinates and tags", () => {
    const index = buildRoadFidelityIndex([
      node(1001, B, { highway: "traffic_signals", "traffic_signals:direction": "forward" }),
      node(1002, A, { highway: "crossing" }),
    ]);

    expect(index.signals).toHaveLength(1);
    const signal = index.signals[0];
    expect(signal?.id).toBe("node/1001");
    expect(signal?.latitude).toBe(B.lat);
    expect(signal?.longitude).toBe(B.lon);
    expect(signal?.tags).toEqual({
      highway: "traffic_signals",
      "traffic_signals:direction": "forward",
    });
    const projected = geographicToLocal({ latitude: B.lat, longitude: B.lon });
    expect(signal?.position.x).toBeCloseTo(projected.x, 3);
    expect(signal?.position.z).toBeCloseTo(projected.z, 3);
  });

  it("omits and counts signal nodes without coordinates", () => {
    const index = buildRoadFidelityIndex([
      { type: "node", id: 7, tags: { highway: "traffic_signals" } },
    ]);
    expect(index.signals).toHaveLength(0);
    expect(index.gaps.signalsWithoutCoordinates).toBe(1);
    expect(index.gaps.unknowns.join(" ")).toContain("no latitude/longitude");
  });
});

describe("buildRoadFidelityIndex lane and width tags", () => {
  it("parses mapped directional lanes, turn lanes and metric width", () => {
    const index = buildRoadFidelityIndex([
      way(10, [100, 101], [A, B], {
        highway: "primary",
        lanes: "4",
        "lanes:forward": "2",
        "lanes:backward": "2",
        "turn:lanes": "left|through|through|right",
        width: "7,5 m",
        oneway: "no",
      }),
    ]);

    expect(index.wayTags).toEqual([
      {
        id: "way/10",
        highway: "primary",
        roadClass: "primary",
        lanesTag: "4",
        lanes: 4,
        lanesForwardTag: "2",
        lanesForward: 2,
        lanesBackwardTag: "2",
        lanesBackward: 2,
        turnLanesTag: "left|through|through|right",
        widthTag: "7,5 m",
        widthMetres: 7.5,
        onewayTag: "no",
      },
    ]);
    expect(index.gaps.unparsedTags).toEqual({ lanes: 0, width: 0 });
  });

  it("never invents a lane count or width for unparseable tags", () => {
    const index = buildRoadFidelityIndex([
      way(11, [100, 101], [A, B], { highway: "residential", lanes: "2;3" }),
      way(12, [101, 102], [B, C], { highway: "residential", width: "narrow" }),
      way(13, [102, 103], [C, A], { highway: "residential", width: "25 ft" }),
      way(14, [103, 104], [A, B], { highway: "residential", name: "No lane tags" }),
    ]);

    expect(index.wayTags).toHaveLength(3);
    expect(index.wayTags[0]?.lanes).toBeUndefined();
    expect(index.wayTags[0]?.lanesTag).toBe("2;3");
    expect(index.wayTags[0]?.issues?.[0]).toContain("not a single integer");
    expect(index.wayTags[1]?.widthMetres).toBeUndefined();
    expect(index.wayTags[2]?.widthMetres).toBeUndefined();
    expect(index.gaps.unparsedTags).toEqual({ lanes: 1, width: 2 });
  });

  it("maps footways to the contract path class without adding lanes", () => {
    const index = buildRoadFidelityIndex([
      way(20, [100, 101], [A, B], { highway: "footway", width: "2" }),
    ]);
    expect(index.wayTags[0]?.roadClass).toBe("path");
    expect(index.wayTags[0]?.lanes).toBeUndefined();
    expect(index.wayTags[0]?.widthMetres).toBe(2);
  });
});

describe("buildRoadFidelityIndex turn restrictions", () => {
  const roads = [
    way(10, [100, 101], [A, B], { highway: "primary", lanes: "2" }),
    way(20, [101, 102], [B, C], { highway: "primary", lanes: "2" }),
  ];

  it("summarises relation membership and resolves from/to/via ids", () => {
    const index = buildRoadFidelityIndex([
      ...roads,
      restriction(
        900,
        [
          { type: "way", ref: 10, role: "from" },
          { type: "way", ref: 20, role: "to" },
          { type: "node", ref: 101, role: "via" },
        ],
        { type: "restriction", restriction: "no_left_turn", except: "bicycle; psv" },
      ),
    ]);

    expect(index.turnRestrictions).toHaveLength(1);
    const summary = index.turnRestrictions[0];
    expect(summary?.id).toBe("relation/900");
    expect(summary?.restriction).toBe("no_left_turn");
    expect(summary?.restrictionKey).toBe("restriction");
    expect(summary?.restrictionKind).toBe("no");
    expect(summary?.fromWayIds).toEqual(["way/10"]);
    expect(summary?.toWayIds).toEqual(["way/20"]);
    expect(summary?.viaNodes).toHaveLength(1);
    expect(summary?.viaNodes[0]?.id).toBe("node/101");
    expect(summary?.viaNodes[0]?.latitude).toBe(B.lat);
    expect(summary?.viaNodes[0]?.longitude).toBe(B.lon);
    expect(summary?.viaNodes[0]?.position?.x).toBeCloseTo(
      geographicToLocal({ latitude: B.lat, longitude: B.lon }).x,
      3,
    );
    expect(summary?.except).toEqual(["bicycle", "psv"]);
    expect(summary?.resolved).toEqual({
      fromWays: true,
      toWays: true,
      viaNodes: true,
      viaWays: true,
    });
    expect(summary?.issues).toEqual([]);
  });

  it("keeps unresolvable references and reports them", () => {
    const index = buildRoadFidelityIndex([
      ...roads,
      restriction(
        901,
        [
          { type: "way", ref: 999, role: "from" },
          { type: "way", ref: 20, role: "to" },
          { type: "node", ref: 998, role: "via" },
        ],
        { type: "restriction", restriction: "only_straight_on" },
      ),
    ]);

    const summary = index.turnRestrictions[0];
    expect(summary?.restrictionKind).toBe("only");
    expect(summary?.fromWayIds).toEqual(["way/999"]);
    expect(summary?.viaNodes).toEqual([{ id: "node/998" }]);
    expect(summary?.resolved.fromWays).toBe(false);
    expect(summary?.resolved.viaNodes).toBe(false);
    expect(summary?.issues.join(" ")).toContain("from way missing from roads: way/999");
    expect(index.gaps.unresolvedRestrictions).toEqual({
      fromWays: 1,
      toWays: 0,
      viaNodes: 1,
      viaWays: 0,
    });
    expect(index.gaps.incompleteRestrictions).toEqual({
      withoutFrom: 0,
      withoutTo: 0,
      withoutVia: 0,
    });
  });

  it("counts incomplete restriction membership separately", () => {
    const index = buildRoadFidelityIndex([
      ...roads,
      restriction(904, [{ type: "node", ref: 101, role: "via" }], {
        type: "restriction",
        restriction: "only_straight_on",
      }),
    ]);
    expect(index.gaps.incompleteRestrictions).toEqual({
      withoutFrom: 1,
      withoutTo: 1,
      withoutVia: 0,
    });
    expect(index.turnRestrictions[0]?.issues).toContain("no from way member");
    expect(index.turnRestrictions[0]?.issues).toContain("no to way member");
  });

  it("resolves via-way restrictions through supplied highway ways", () => {
    const index = buildRoadFidelityIndex([
      ...roads,
      restriction(
        902,
        [
          { type: "way", ref: 10, role: "from" },
          { type: "way", ref: 20, role: "to" },
          { type: "way", ref: 20, role: "via" },
        ],
        { type: "restriction", restriction: "no_u_turn" },
      ),
    ]);
    expect(index.turnRestrictions[0]?.viaWayIds).toEqual(["way/20"]);
    expect(index.turnRestrictions[0]?.resolved.viaWays).toBe(true);
  });

  it("ignores relations that are not turn restrictions", () => {
    const index = buildRoadFidelityIndex([
      ...roads,
      restriction(903, [], { type: "multipolygon" }),
    ]);
    expect(index.turnRestrictions).toHaveLength(0);
  });
});

describe("buildRoadFidelityIndex roundabouts", () => {
  it("keeps way and node ids and measures the supplied geometry", () => {
    const points = [
      { lat: 38.7077, lon: -9.1365 },
      { lat: 38.7077, lon: -9.1364 },
      { lat: 38.7078, lon: -9.1364 },
      { lat: 38.7078, lon: -9.1365 },
      { lat: 38.7077, lon: -9.1365 },
    ];
    const index = buildRoadFidelityIndex([
      way(30, [200, 201, 202, 203, 200], points, {
        highway: "primary",
        junction: "roundabout",
        name: "Rotunda de Teste",
        layer: "0",
      }),
    ]);

    const roundabout = index.roundabouts[0];
    expect(roundabout?.id).toBe("way/30");
    expect(roundabout?.junction).toBe("roundabout");
    expect(roundabout?.name).toBe("Rotunda de Teste");
    expect(roundabout?.nodeIds).toEqual([
      "node/200",
      "node/201",
      "node/202",
      "node/203",
      "node/200",
    ]);
    expect(roundabout?.nodeCount).toBe(5);
    expect(roundabout?.lengthMetres).toBeGreaterThan(38);
    expect(roundabout?.lengthMetres).toBeLessThan(41);
    expect(index.gaps.coverage.roundaboutWays).toBe(1);
  });

  it("summarises circular junction ways as well", () => {
    const index = buildRoadFidelityIndex([
      way(31, [300, 301], [A, B], { highway: "primary", junction: "circular" }),
    ]);
    expect(index.roundabouts[0]?.junction).toBe("circular");
  });
});

describe("buildRoadFidelityIndex gaps and determinism", () => {
  it("reports the missing cached layers with exact Overpass queries", () => {
    const index = buildRoadFidelityIndex([
      way(10, [100, 101], [A, B], { highway: "residential", lanes: "2" }),
    ]);

    expect(index.schema).toBe(ROAD_FIDELITY_SCHEMA);
    expect(index.gaps.sourceLayers).toEqual({
      roads: true,
      trafficSignals: false,
      turnRestrictions: false,
    });
    expect(index.gaps.requiredSourceAdditions).toHaveLength(2);
    const [signals, restrictions] = index.gaps.requiredSourceAdditions;
    expect(signals?.layer).toBe("road-signals");
    expect(signals?.query).toContain('node["highway"="traffic_signals"]');
    expect(signals?.query).toContain("38.68,-9.25,38.78,-9.12");
    expect(restrictions?.layer).toBe("road-restrictions");
    expect(restrictions?.query).toContain('relation["type"="restriction"]');
  });

  it("reports no required additions when both layers are present", () => {
    const index = buildRoadFidelityIndex([
      way(10, [100, 101], [A, B], { highway: "residential", lanes: "2" }),
      node(101, B, { highway: "traffic_signals" }),
      restriction(
        900,
        [
          { type: "way", ref: 10, role: "from" },
          { type: "way", ref: 10, role: "to" },
          { type: "node", ref: 101, role: "via" },
        ],
        { type: "restriction", restriction: "no_u_turn" },
      ),
    ]);
    expect(index.gaps.requiredSourceAdditions).toEqual([]);
    expect(index.gaps.sourceLayers.trafficSignals).toBe(true);
    expect(index.gaps.sourceLayers.turnRestrictions).toBe(true);
  });

  it("deduplicates repeated responses and produces stable output", () => {
    const elements: OverpassElement[] = [
      way(10, [100, 101], [A, B], { highway: "primary", lanes: "2" }),
      node(1001, B, { highway: "traffic_signals" }),
      node(1000, A, { highway: "traffic_signals" }),
    ];
    const forward = buildRoadFidelityIndex(elements);
    const reversed = buildRoadFidelityIndex([...elements].reverse());
    const duplicated = buildRoadFidelityIndex([...elements, ...elements]);

    expect(duplicated.osm.duplicateElements).toBe(3);
    expect(duplicated.wayTags).toHaveLength(1);
    expect(duplicated.signals.map((signal) => signal.id)).toEqual(["node/1000", "node/1001"]);
    expect(JSON.stringify(reversed)).toBe(JSON.stringify(forward));
  });

  it("formats a report with coverage, gaps and unknowns", () => {
    const index = buildRoadFidelityIndex([]);
    const report = formatRoadFidelityReport(index);
    expect(report).toContain("LISBOA road fidelity index (lisboa.road-fidelity/1)");
    expect(report).toContain("Required OSM source additions:");
    expect(report).toContain("road-signals");
    expect(report).toContain("Known unknowns:");
    expect(index.gaps.sourceLayers.roads).toBe(false);
  });
});
