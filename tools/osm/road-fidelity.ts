import { GEOGRAPHIC_BOUNDS } from "../../src/contracts/coordinates";
import type { RoadClass } from "../../src/contracts/roads";
import type { OverpassElement } from "./osm-types";
import { geographicToLocal } from "./projection";
import { roadClass } from "./tag-mapping";

/**
 * Road-fidelity sidecar extracted from the raw OSM responses.
 *
 * The normalized world keeps every OSM way tag, but it drops the source nodes
 * and relations. This index adds the mapped pieces that the world contract
 * cannot carry: traffic-signal node ids and coordinates, typed directional
 * lane/width tags, turn-restriction relation summaries and roundabout summaries.
 *
 * Everything here is copied from mapped OSM tags or measured from the supplied
 * geometry. Missing tags stay missing: no lane count, width, turn permission or
 * one-way rule is inferred.
 */

export const ROAD_FIDELITY_SCHEMA = "lisboa.road-fidelity/1";

export interface RoadFidelityPosition {
  readonly x: number;
  readonly z: number;
}

export interface TrafficSignalNode {
  /** OSM node id, for example `node/27092133`. */
  readonly id: string;
  /** Exact WGS84 latitude from OSM. */
  readonly latitude: number;
  /** Exact WGS84 longitude from OSM. */
  readonly longitude: number;
  /** Contract local frame (EPSG:32629, metres), rounded to millimetres. */
  readonly position: RoadFidelityPosition;
  readonly tags: Readonly<Record<string, string>>;
}

export interface WayLaneWidthRecord {
  /** OSM way id, for example `way/4278608`. */
  readonly id: string;
  readonly highway: string;
  readonly roadClass?: RoadClass;
  /** Raw `lanes` tag, preserved even when it cannot be parsed. */
  readonly lanesTag?: string;
  readonly lanes?: number;
  /** Raw `lanes:forward` tag. */
  readonly lanesForwardTag?: string;
  readonly lanesForward?: number;
  /** Raw `lanes:backward` tag. */
  readonly lanesBackwardTag?: string;
  readonly lanesBackward?: number;
  /** Raw `turn:lanes` tag; the pipe-separated lane scheme is not reinterpreted. */
  readonly turnLanesTag?: string;
  readonly turnLanesForwardTag?: string;
  readonly turnLanesBackwardTag?: string;
  /** Raw `width` tag. */
  readonly widthTag?: string;
  readonly widthMetres?: number;
  /** Raw `oneway` tag; no direction is inferred. */
  readonly onewayTag?: string;
  /** Raw `junction` tag; roundabout membership is summarised separately. */
  readonly junctionTag?: string;
  readonly issues?: readonly string[];
}

export interface RestrictionViaNode {
  /** OSM node id. */
  readonly id: string;
  /** Exact WGS84 latitude when the id resolves through a supplied road way. */
  readonly latitude?: number;
  /** Exact WGS84 longitude when the id resolves through a supplied road way. */
  readonly longitude?: number;
  readonly position?: RoadFidelityPosition;
}

export interface TurnRestrictionSummary {
  /** OSM relation id, for example `relation/1925067`. */
  readonly id: string;
  /** Raw restriction value, for example `no_left_turn`. */
  readonly restriction?: string;
  /** Tag key that carried the restriction, usually `restriction`. */
  readonly restrictionKey?: string;
  readonly restrictionKind: "no" | "only" | "unknown";
  readonly fromWayIds: readonly string[];
  readonly toWayIds: readonly string[];
  readonly viaNodes: readonly RestrictionViaNode[];
  readonly viaWayIds: readonly string[];
  /** Raw `except` tokens split on `;`. */
  readonly except: readonly string[];
  /** Raw `restriction:conditional` value. */
  readonly conditional?: string;
  /** True when OSM marks the restriction as implicit. */
  readonly implicit?: boolean;
  readonly resolved: {
    readonly fromWays: boolean;
    readonly toWays: boolean;
    readonly viaNodes: boolean;
    readonly viaWays: boolean;
  };
  readonly issues: readonly string[];
}

export interface RoundaboutSummary {
  /** OSM way id. */
  readonly id: string;
  readonly highway: string;
  readonly roadClass?: RoadClass;
  readonly junction: "roundabout" | "circular";
  readonly name?: string;
  readonly ref?: string;
  /** Raw `oneway` tag; the roundabout implication is not written back. */
  readonly onewayTag?: string;
  /** Raw `layer` tag. */
  readonly layerTag?: string;
  /** Raw `bridge` tag. */
  readonly bridgeTag?: string;
  /** Raw `tunnel` tag. */
  readonly tunnelTag?: string;
  readonly nodeIds: readonly string[];
  readonly nodeCount: number;
  /** Planar metres along the supplied way geometry, when geometry is present. */
  readonly lengthMetres?: number;
}

export interface RoadFidelityCoverage {
  /** All ways carrying a `highway` tag in the supplied elements. */
  readonly highwayWays: number;
  /** Highway ways whose value maps to a contract `RoadClass`. */
  readonly normalizedRoadWays: number;
  readonly waysWithLanesTag: number;
  readonly waysWithDirectionalLanesTag: number;
  readonly waysWithTurnLanesTag: number;
  readonly waysWithWidthTag: number;
  readonly roundaboutWays: number;
  readonly trafficSignalNodes: number;
  readonly turnRestrictionRelations: number;
}

export interface RoadClassLaneCoverage {
  readonly roadClass: RoadClass;
  readonly ways: number;
  readonly withLanesTag: number;
  readonly withDirectionalLanesTag: number;
  readonly withWidthTag: number;
}

export interface RequiredSourceAddition {
  /** Suggested cache layer key, for example `road-signals`. */
  readonly layer: string;
  /** Exact Overpass statement to add to the fetcher. */
  readonly query: string;
  readonly reason: string;
}

export interface RoadFidelityGapReport {
  readonly coverage: RoadFidelityCoverage;
  readonly laneCoverageByClass: readonly RoadClassLaneCoverage[];
  readonly unparsedTags: {
    readonly lanes: number;
    readonly width: number;
  };
  readonly unresolvedRestrictions: {
    readonly fromWays: number;
    readonly toWays: number;
    readonly viaNodes: number;
    readonly viaWays: number;
  };
  /** Relations whose membership is incomplete in the source data. */
  readonly incompleteRestrictions: {
    readonly withoutFrom: number;
    readonly withoutTo: number;
    readonly withoutVia: number;
  };
  readonly signalsWithoutCoordinates: number;
  readonly sourceLayers: {
    readonly roads: boolean;
    readonly trafficSignals: boolean;
    readonly turnRestrictions: boolean;
  };
  readonly requiredSourceAdditions: readonly RequiredSourceAddition[];
  readonly unknowns: readonly string[];
}

export interface RoadFidelityIndex {
  readonly schema: string;
  readonly osm: {
    readonly generatedAt?: string;
    readonly timestampBase?: string;
    readonly layerKeys?: readonly string[];
    readonly elementCount: number;
    readonly duplicateElements: number;
    readonly wayCount: number;
    readonly nodeCount: number;
    readonly relationCount: number;
  };
  readonly signals: readonly TrafficSignalNode[];
  readonly wayTags: readonly WayLaneWidthRecord[];
  readonly turnRestrictions: readonly TurnRestrictionSummary[];
  readonly roundabouts: readonly RoundaboutSummary[];
  readonly gaps: RoadFidelityGapReport;
}

export interface RoadFidelityOptions {
  readonly generatedAt?: string;
  readonly osmTimestamp?: string;
  readonly layerKeys?: readonly string[];
}

const ROUND_TAGS = ["turn:lanes", "turn:lanes:forward", "turn:lanes:backward"] as const;

function roundMillimetres(value: number): number {
  const rounded = Math.round(value * 1000) / 1000;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function wayId(element: OverpassElement): string {
  return `way/${element.id}`;
}

function elementId(element: OverpassElement): string {
  return `${element.type}/${element.id}`;
}

function compareElements(a: OverpassElement, b: OverpassElement): number {
  const rank = { node: 0, way: 1, relation: 2 } as const;
  const byType = rank[a.type] - rank[b.type];
  return byType === 0 ? a.id - b.id : byType;
}

function uniqueElements(elements: readonly OverpassElement[]): {
  readonly unique: readonly OverpassElement[];
  readonly duplicates: number;
} {
  const byId = new Map<string, OverpassElement>();
  let duplicates = 0;
  for (const element of elements) {
    const key = elementId(element);
    if (byId.has(key)) duplicates += 1;
    byId.set(key, element);
  }
  return { unique: [...byId.values()].sort(compareElements), duplicates };
}

function parseLaneCount(raw: string, key: string): { value?: number; issue?: string } {
  const trimmed = raw.trim();
  if (!/^\d{1,2}$/u.test(trimmed)) {
    return { issue: `${key}: not a single integer: '${raw}'` };
  }
  const value = Number.parseInt(trimmed, 10);
  if (value > 12) return { issue: `${key}: outside 0-12: '${raw}'` };
  return { value };
}

function parseWidthMetres(raw: string): { value?: number; issue?: string } {
  const trimmed = raw.trim();
  const match = /^(\d+(?:[.,]\d+)?)\s*(m|metres?|meters?)?$/iu.exec(trimmed);
  if (match?.[1] === undefined) return { issue: `width: not a metric value: '${raw}'` };
  const value = Number.parseFloat(match[1].replace(",", "."));
  if (!Number.isFinite(value) || value <= 0 || value > 100) {
    return { issue: `width: outside 0-100 m: '${raw}'` };
  }
  return { value: roundMillimetres(value) };
}

interface NodeCoordinate {
  readonly id: string;
  readonly latitude: number;
  readonly longitude: number;
  readonly position: RoadFidelityPosition;
}

function roadNodeCoordinates(
  ways: readonly OverpassElement[],
): ReadonlyMap<string, NodeCoordinate> {
  const byId = new Map<string, NodeCoordinate>();
  for (const way of ways) {
    if (way.type !== "way" || way.tags?.highway === undefined) continue;
    const nodes = way.nodes;
    const geometry = way.geometry;
    if (nodes === undefined || geometry === undefined || nodes.length !== geometry.length) continue;
    for (let index = 0; index < nodes.length; index += 1) {
      const nodeId = nodes[index];
      const point = geometry[index];
      if (nodeId === undefined || point === undefined) continue;
      if (!Number.isFinite(point.lat) || !Number.isFinite(point.lon)) continue;
      const id = `node/${nodeId}`;
      if (byId.has(id)) continue;
      const local = geographicToLocal({ latitude: point.lat, longitude: point.lon });
      byId.set(id, {
        id,
        latitude: point.lat,
        longitude: point.lon,
        position: { x: roundMillimetres(local.x), z: roundMillimetres(local.z) },
      });
    }
  }
  return byId;
}

function extractSignals(
  elements: readonly OverpassElement[],
  nodeCoordinates: ReadonlyMap<string, NodeCoordinate>,
): { readonly signals: readonly TrafficSignalNode[]; readonly withoutCoordinates: number } {
  const signals: TrafficSignalNode[] = [];
  let withoutCoordinates = 0;
  for (const element of elements) {
    if (element.type !== "node" || element.tags?.highway !== "traffic_signals") continue;
    const latitude = element.lat;
    const longitude = element.lon;
    if (
      latitude === undefined ||
      longitude === undefined ||
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude)
    ) {
      withoutCoordinates += 1;
      continue;
    }
    const local =
      nodeCoordinates.get(elementId(element))?.position ??
      (() => {
        const projected = geographicToLocal({ latitude, longitude });
        return { x: roundMillimetres(projected.x), z: roundMillimetres(projected.z) };
      })();
    signals.push({
      id: elementId(element),
      latitude,
      longitude,
      position: local,
      tags: { ...element.tags },
    });
  }
  return { signals, withoutCoordinates };
}

function parseExcept(raw: string | undefined): readonly string[] {
  if (raw === undefined) return [];
  return raw
    .split(";")
    .map((token) => token.trim())
    .filter((token) => token.length > 0);
}

function extractLaneWidthRecords(elements: readonly OverpassElement[]): {
  readonly records: readonly WayLaneWidthRecord[];
  readonly lanesTouched: number;
  readonly widthTouched: number;
  readonly unparsedLanes: number;
  readonly unparsedWidth: number;
} {
  const records: WayLaneWidthRecord[] = [];
  let lanesTouched = 0;
  let widthTouched = 0;
  let unparsedLanes = 0;
  let unparsedWidth = 0;

  for (const element of elements) {
    if (element.type !== "way") continue;
    const tags = element.tags;
    if (tags?.highway === undefined) continue;
    const hasLaneTag =
      tags.lanes !== undefined ||
      tags["lanes:forward"] !== undefined ||
      tags["lanes:backward"] !== undefined;
    const hasTurnTag = ROUND_TAGS.some((key) => tags[key] !== undefined);
    const hasWidthTag = tags.width !== undefined;
    if (!hasLaneTag && !hasTurnTag && !hasWidthTag) continue;

    const issues: string[] = [];
    let lanes: number | undefined;
    let lanesForward: number | undefined;
    let lanesBackward: number | undefined;
    if (tags.lanes !== undefined) {
      lanesTouched += 1;
      const parsed = parseLaneCount(tags.lanes, "lanes");
      if (parsed.issue !== undefined) {
        issues.push(parsed.issue);
        unparsedLanes += 1;
      } else {
        lanes = parsed.value;
      }
    }
    if (tags["lanes:forward"] !== undefined) {
      const parsed = parseLaneCount(tags["lanes:forward"], "lanes:forward");
      if (parsed.issue !== undefined) issues.push(parsed.issue);
      else lanesForward = parsed.value;
    }
    if (tags["lanes:backward"] !== undefined) {
      const parsed = parseLaneCount(tags["lanes:backward"], "lanes:backward");
      if (parsed.issue !== undefined) issues.push(parsed.issue);
      else lanesBackward = parsed.value;
    }
    let widthMetres: number | undefined;
    if (tags.width !== undefined) {
      widthTouched += 1;
      const parsed = parseWidthMetres(tags.width);
      if (parsed.issue !== undefined) {
        issues.push(parsed.issue);
        unparsedWidth += 1;
      } else {
        widthMetres = parsed.value;
      }
    }

    const classValue = roadClass(tags);
    const record: WayLaneWidthRecord = {
      id: wayId(element),
      highway: tags.highway,
      ...(classValue !== null ? { roadClass: classValue } : {}),
      ...(tags.lanes !== undefined ? { lanesTag: tags.lanes } : {}),
      ...(lanes !== undefined ? { lanes } : {}),
      ...(tags["lanes:forward"] !== undefined ? { lanesForwardTag: tags["lanes:forward"] } : {}),
      ...(lanesForward !== undefined ? { lanesForward } : {}),
      ...(tags["lanes:backward"] !== undefined ? { lanesBackwardTag: tags["lanes:backward"] } : {}),
      ...(lanesBackward !== undefined ? { lanesBackward } : {}),
      ...(tags["turn:lanes"] !== undefined ? { turnLanesTag: tags["turn:lanes"] } : {}),
      ...(tags["turn:lanes:forward"] !== undefined
        ? { turnLanesForwardTag: tags["turn:lanes:forward"] }
        : {}),
      ...(tags["turn:lanes:backward"] !== undefined
        ? { turnLanesBackwardTag: tags["turn:lanes:backward"] }
        : {}),
      ...(tags.width !== undefined ? { widthTag: tags.width } : {}),
      ...(widthMetres !== undefined ? { widthMetres } : {}),
      ...(tags.oneway !== undefined ? { onewayTag: tags.oneway } : {}),
      ...(tags.junction !== undefined ? { junctionTag: tags.junction } : {}),
      ...(issues.length > 0 ? { issues } : {}),
    };
    records.push(record);
  }

  return { records, lanesTouched, widthTouched, unparsedLanes, unparsedWidth };
}

function extractRoundabouts(elements: readonly OverpassElement[]): readonly RoundaboutSummary[] {
  const roundabouts: RoundaboutSummary[] = [];
  for (const element of elements) {
    if (element.type !== "way") continue;
    const tags = element.tags;
    if (!tags) continue;
    const junction = tags.junction;
    if (junction !== "roundabout" && junction !== "circular") continue;
    if (tags.highway === undefined) continue;

    const nodeIds = (element.nodes ?? []).map((nodeId) => `node/${nodeId}`);
    let lengthMetres: number | undefined;
    const geometry = element.geometry;
    if (geometry !== undefined && geometry.length > 1) {
      const points = geometry.map((point) =>
        geographicToLocal({ latitude: point.lat, longitude: point.lon }),
      );
      let length = 0;
      for (let index = 1; index < points.length; index += 1) {
        const previous = points[index - 1];
        const current = points[index];
        if (previous === undefined || current === undefined) continue;
        length += Math.hypot(current.x - previous.x, current.z - previous.z);
      }
      lengthMetres = roundMillimetres(length);
    }

    const classValue = roadClass(tags);
    roundabouts.push({
      id: wayId(element),
      highway: tags.highway,
      ...(classValue !== null ? { roadClass: classValue } : {}),
      junction,
      ...(tags.name !== undefined ? { name: tags.name } : {}),
      ...(tags.ref !== undefined ? { ref: tags.ref } : {}),
      ...(tags.oneway !== undefined ? { onewayTag: tags.oneway } : {}),
      ...(tags.layer !== undefined ? { layerTag: tags.layer } : {}),
      ...(tags.bridge !== undefined ? { bridgeTag: tags.bridge } : {}),
      ...(tags.tunnel !== undefined ? { tunnelTag: tags.tunnel } : {}),
      nodeIds,
      nodeCount: nodeIds.length,
      ...(lengthMetres !== undefined ? { lengthMetres } : {}),
    });
  }
  return roundabouts;
}

function extractTurnRestrictions(
  elements: readonly OverpassElement[],
  roadWayIds: ReadonlySet<string>,
  nodeCoordinates: ReadonlyMap<string, NodeCoordinate>,
): {
  readonly restrictions: readonly TurnRestrictionSummary[];
  readonly unresolved: {
    readonly fromWays: number;
    readonly toWays: number;
    readonly viaNodes: number;
    readonly viaWays: number;
  };
  readonly incomplete: {
    readonly withoutFrom: number;
    readonly withoutTo: number;
    readonly withoutVia: number;
  };
} {
  const restrictions: TurnRestrictionSummary[] = [];
  let unresolvedFrom = 0;
  let unresolvedTo = 0;
  let unresolvedViaNodes = 0;
  let unresolvedViaWays = 0;
  let withoutFrom = 0;
  let withoutTo = 0;
  let withoutVia = 0;

  for (const element of elements) {
    if (element.type !== "relation") continue;
    const tags = element.tags;
    if (tags?.type !== "restriction") continue;

    const fromWayIds: string[] = [];
    const toWayIds: string[] = [];
    const viaNodeIds: string[] = [];
    const viaWayIds: string[] = [];
    const issues: string[] = [];
    for (const member of element.members ?? []) {
      const ref = `${member.type}/${member.ref}`;
      if (member.role === "from" && member.type === "way") fromWayIds.push(ref);
      else if (member.role === "to" && member.type === "way") toWayIds.push(ref);
      else if (member.role === "via" && member.type === "node") viaNodeIds.push(ref);
      else if (member.role === "via" && member.type === "way") viaWayIds.push(ref);
      else issues.push(`unexpected member: ${ref} (role '${member.role ?? ""}')`);
    }

    const restrictionKey =
      tags.restriction !== undefined
        ? "restriction"
        : Object.keys(tags).find(
            (key) => key.startsWith("restriction:") && key !== "restriction:conditional",
          );
    const restriction = restrictionKey !== undefined ? tags[restrictionKey] : undefined;
    const restrictionKind =
      restriction === undefined
        ? "unknown"
        : restriction.startsWith("only_")
          ? "only"
          : restriction.startsWith("no_")
            ? "no"
            : "unknown";

    const viaNodes: RestrictionViaNode[] = viaNodeIds.map((id) => {
      const coordinate = nodeCoordinates.get(id);
      if (coordinate === undefined) return { id };
      return {
        id,
        latitude: coordinate.latitude,
        longitude: coordinate.longitude,
        position: coordinate.position,
      };
    });

    const missingFrom = fromWayIds.filter((id) => !roadWayIds.has(id));
    const missingTo = toWayIds.filter((id) => !roadWayIds.has(id));
    const missingViaWay = viaWayIds.filter((id) => !roadWayIds.has(id));
    const missingViaNode = viaNodes.filter((node) => node.position === undefined);
    const fromWays = fromWayIds.length > 0 && missingFrom.length === 0;
    const toWays = toWayIds.length > 0 && missingTo.length === 0;
    const viaWays = viaWayIds.length === 0 || missingViaWay.length === 0;
    const resolvedViaNodes = viaNodes.length === 0 || missingViaNode.length === 0;

    if (fromWayIds.length === 0) {
      issues.push("no from way member");
      withoutFrom += 1;
    }
    if (toWayIds.length === 0) {
      issues.push("no to way member");
      withoutTo += 1;
    }
    if (viaNodeIds.length === 0 && viaWayIds.length === 0) {
      issues.push("no via member");
      withoutVia += 1;
    }
    if (missingFrom.length > 0)
      issues.push(`from way missing from roads: ${missingFrom.join(", ")}`);
    if (missingTo.length > 0) issues.push(`to way missing from roads: ${missingTo.join(", ")}`);
    if (missingViaWay.length > 0) {
      issues.push(`via way missing from roads: ${missingViaWay.join(", ")}`);
    }
    if (missingViaNode.length > 0) {
      issues.push(
        `via node coordinates unavailable: ${missingViaNode.map((node) => node.id).join(", ")}`,
      );
    }

    if (fromWayIds.length > 0 && !fromWays) unresolvedFrom += 1;
    if (toWayIds.length > 0 && !toWays) unresolvedTo += 1;
    if (viaNodeIds.length > 0 && !resolvedViaNodes) unresolvedViaNodes += 1;
    if (viaWayIds.length > 0 && !viaWays) unresolvedViaWays += 1;

    restrictions.push({
      id: elementId(element),
      ...(restriction !== undefined ? { restriction } : {}),
      ...(restrictionKey !== undefined ? { restrictionKey } : {}),
      restrictionKind,
      fromWayIds,
      toWayIds,
      viaNodes,
      viaWayIds,
      except: parseExcept(tags.except),
      ...(tags["restriction:conditional"] !== undefined
        ? { conditional: tags["restriction:conditional"] }
        : {}),
      ...(tags.implicit === "yes" ? { implicit: true } : {}),
      resolved: {
        fromWays,
        toWays,
        viaNodes: resolvedViaNodes,
        viaWays,
      },
      issues,
    });
  }

  return {
    restrictions,
    unresolved: {
      fromWays: unresolvedFrom,
      toWays: unresolvedTo,
      viaNodes: unresolvedViaNodes,
      viaWays: unresolvedViaWays,
    },
    incomplete: {
      withoutFrom,
      withoutTo,
      withoutVia,
    },
  };
}

function buildCoverage(
  elements: readonly OverpassElement[],
  signals: number,
  turnRestrictions: number,
): {
  readonly coverage: RoadFidelityCoverage;
  readonly laneCoverageByClass: readonly RoadClassLaneCoverage[];
} {
  let highwayWays = 0;
  let normalizedRoadWays = 0;
  let waysWithLanesTag = 0;
  let waysWithDirectionalLanesTag = 0;
  let waysWithTurnLanesTag = 0;
  let waysWithWidthTag = 0;
  let roundaboutWays = 0;
  const classStats = new Map<
    RoadClass,
    { ways: number; withLanesTag: number; withDirectionalLanesTag: number; withWidthTag: number }
  >();

  for (const element of elements) {
    if (element.type !== "way") continue;
    const tags = element.tags;
    const highway = tags?.highway;
    if (tags === undefined || highway === undefined) continue;
    highwayWays += 1;
    if (tags.junction === "roundabout" || tags.junction === "circular") roundaboutWays += 1;

    const hasLanes = tags.lanes !== undefined;
    const hasDirectional =
      tags["lanes:forward"] !== undefined || tags["lanes:backward"] !== undefined;
    const hasTurn = ROUND_TAGS.some((key) => tags[key] !== undefined);
    const hasWidth = tags.width !== undefined;
    if (hasLanes) waysWithLanesTag += 1;
    if (hasDirectional) waysWithDirectionalLanesTag += 1;
    if (hasTurn) waysWithTurnLanesTag += 1;
    if (hasWidth) waysWithWidthTag += 1;

    const classValue = roadClass(tags);
    if (classValue === null) continue;
    normalizedRoadWays += 1;
    const stats = classStats.get(classValue) ?? {
      ways: 0,
      withLanesTag: 0,
      withDirectionalLanesTag: 0,
      withWidthTag: 0,
    };
    stats.ways += 1;
    if (hasLanes) stats.withLanesTag += 1;
    if (hasDirectional) stats.withDirectionalLanesTag += 1;
    if (hasWidth) stats.withWidthTag += 1;
    classStats.set(classValue, stats);
  }

  const laneCoverageByClass: RoadClassLaneCoverage[] = [...classStats.entries()]
    .map(([roadClassValue, stats]) => ({ roadClass: roadClassValue, ...stats }))
    .sort((a, b) => b.ways - a.ways);

  return {
    coverage: {
      highwayWays,
      normalizedRoadWays,
      waysWithLanesTag,
      waysWithDirectionalLanesTag,
      waysWithTurnLanesTag,
      waysWithWidthTag,
      roundaboutWays,
      trafficSignalNodes: signals,
      turnRestrictionRelations: turnRestrictions,
    },
    laneCoverageByClass,
  };
}

function requiredSourceAdditions(
  coverage: RoadFidelityCoverage,
): readonly RequiredSourceAddition[] {
  const bbox = `${GEOGRAPHIC_BOUNDS.south},${GEOGRAPHIC_BOUNDS.west},${GEOGRAPHIC_BOUNDS.north},${GEOGRAPHIC_BOUNDS.east}`;
  const additions: RequiredSourceAddition[] = [];
  if (coverage.trafficSignalNodes === 0) {
    additions.push({
      layer: "road-signals",
      query: `[out:json][timeout:300];\nnode["highway"="traffic_signals"](${bbox});\nout body;`,
      reason:
        "The cached roads layers are way-only (`out body geom`); no tagged traffic-signal nodes are present.",
    });
  }
  if (coverage.turnRestrictionRelations === 0) {
    additions.push({
      layer: "road-restrictions",
      query: `[out:json][timeout:300];\nrelation["type"="restriction"](${bbox});\nout body;`,
      reason:
        "The cached roads layers contain no relations; turn-restriction membership is absent.",
    });
  }
  return additions;
}

function buildUnknowns(
  coverage: RoadFidelityCoverage,
  signalsWithoutCoordinates: number,
  unresolved: RoadFidelityGapReport["unresolvedRestrictions"],
  incomplete: RoadFidelityGapReport["incompleteRestrictions"],
): readonly string[] {
  const unknowns: string[] = [
    "Lane and width values are copied from mapped OSM tags only; no default or inferred value is written.",
    "Traffic-signal nodes carry no controlled-edge assignment here; that requires the W04 road graph.",
    "Turn-restriction legality is relation membership only, not a traffic-protection or signal-phase model.",
    "Roundabout yielding and traversal order are not derived; only the `junction` tag and geometry length are reported.",
  ];
  if (coverage.trafficSignalNodes === 0) {
    unknowns.push(
      "No traffic-signal node layer was supplied, so the bbox signal count and positions are unknown in this run.",
    );
  }
  if (coverage.turnRestrictionRelations === 0) {
    unknowns.push(
      "No turn-restriction relations were supplied, so restriction count, `via` nodes and legality are unknown in this run.",
    );
  }
  if (signalsWithoutCoordinates > 0) {
    unknowns.push(
      `${signalsWithoutCoordinates} traffic-signal nodes had no latitude/longitude and are omitted.`,
    );
  }
  if (unresolved.viaNodes > 0) {
    unknowns.push(
      `${unresolved.viaNodes} restriction relations reference a via node that has no supplied road-way geometry position.`,
    );
  }
  if (unresolved.fromWays > 0 || unresolved.toWays > 0) {
    unknowns.push(
      `${unresolved.fromWays} from-way and ${unresolved.toWays} to-way references do not resolve to supplied highway ways.`,
    );
  }
  if (incomplete.withoutFrom > 0 || incomplete.withoutTo > 0 || incomplete.withoutVia > 0) {
    unknowns.push(
      `${incomplete.withoutFrom} restriction relations lack a from way, ` +
        `${incomplete.withoutTo} lack a to way and ${incomplete.withoutVia} lack a via member.`,
    );
  }
  if (coverage.waysWithLanesTag < coverage.highwayWays) {
    unknowns.push(
      `${coverage.highwayWays - coverage.waysWithLanesTag} highway ways have no \`lanes\` tag; their lane counts must not be invented.`,
    );
  }
  if (coverage.waysWithWidthTag < coverage.highwayWays) {
    unknowns.push(
      `${coverage.highwayWays - coverage.waysWithWidthTag} highway ways have no \`width\` tag; carriageway width is unknown.`,
    );
  }
  return unknowns;
}

export function buildRoadFidelityIndex(
  elements: readonly OverpassElement[],
  options: RoadFidelityOptions = {},
): RoadFidelityIndex {
  const { unique, duplicates } = uniqueElements(elements);
  const nodeCoordinates = roadNodeCoordinates(unique);
  const { signals, withoutCoordinates } = extractSignals(unique, nodeCoordinates);
  const { records, unparsedLanes, unparsedWidth } = extractLaneWidthRecords(unique);
  const roundabouts = extractRoundabouts(unique);

  const roadWayIds = new Set(
    unique
      .filter((element) => element.type === "way" && element.tags?.highway !== undefined)
      .map((element) => wayId(element)),
  );
  const { restrictions, unresolved, incomplete } = extractTurnRestrictions(
    unique,
    roadWayIds,
    nodeCoordinates,
  );
  const { coverage, laneCoverageByClass } = buildCoverage(
    unique,
    signals.length,
    restrictions.length,
  );

  const totals = { node: 0, way: 0, relation: 0 };
  for (const element of unique) totals[element.type] += 1;

  return {
    schema: ROAD_FIDELITY_SCHEMA,
    osm: {
      ...(options.generatedAt !== undefined ? { generatedAt: options.generatedAt } : {}),
      ...(options.osmTimestamp !== undefined ? { timestampBase: options.osmTimestamp } : {}),
      ...(options.layerKeys !== undefined ? { layerKeys: options.layerKeys } : {}),
      elementCount: unique.length,
      duplicateElements: duplicates,
      wayCount: totals.way,
      nodeCount: totals.node,
      relationCount: totals.relation,
    },
    signals,
    wayTags: records,
    turnRestrictions: restrictions,
    roundabouts,
    gaps: {
      coverage,
      laneCoverageByClass,
      unparsedTags: { lanes: unparsedLanes, width: unparsedWidth },
      unresolvedRestrictions: unresolved,
      incompleteRestrictions: incomplete,
      signalsWithoutCoordinates: withoutCoordinates,
      sourceLayers: {
        roads: coverage.highwayWays > 0,
        trafficSignals: coverage.trafficSignalNodes > 0,
        turnRestrictions: coverage.turnRestrictionRelations > 0,
      },
      requiredSourceAdditions: requiredSourceAdditions(coverage),
      unknowns: buildUnknowns(coverage, withoutCoordinates, unresolved, incomplete),
    },
  };
}

function percent(part: number, total: number): string {
  return total === 0 ? "n/a" : `${((part * 100) / total).toFixed(1)}%`;
}

/** Human-readable summary for the CLI and worker reports. */
export function formatRoadFidelityReport(index: RoadFidelityIndex): string {
  const { coverage } = index.gaps;
  const lines: string[] = [];
  lines.push(`LISBOA road fidelity index (${index.schema})`);
  lines.push(
    `Input: ${index.osm.elementCount.toLocaleString("en-GB")} unique elements ` +
      `(${index.osm.wayCount.toLocaleString("en-GB")} ways, ` +
      `${index.osm.nodeCount.toLocaleString("en-GB")} nodes, ` +
      `${index.osm.relationCount.toLocaleString("en-GB")} relations); ` +
      `${index.osm.duplicateElements.toLocaleString("en-GB")} duplicates`,
  );
  if (index.osm.timestampBase !== undefined) lines.push(`OSM base: ${index.osm.timestampBase}`);
  lines.push(
    `Highway ways: ${coverage.highwayWays.toLocaleString("en-GB")} ` +
      `(${coverage.normalizedRoadWays.toLocaleString("en-GB")} in contract classes)`,
  );
  lines.push(
    `  lanes tag: ${coverage.waysWithLanesTag.toLocaleString("en-GB")} ` +
      `(${percent(coverage.waysWithLanesTag, coverage.highwayWays)})`,
  );
  lines.push(
    `  directional lanes: ${coverage.waysWithDirectionalLanesTag.toLocaleString("en-GB")} ` +
      `(${percent(coverage.waysWithDirectionalLanesTag, coverage.highwayWays)})`,
  );
  lines.push(
    `  turn:lanes: ${coverage.waysWithTurnLanesTag.toLocaleString("en-GB")} ` +
      `(${percent(coverage.waysWithTurnLanesTag, coverage.highwayWays)})`,
  );
  lines.push(
    `  width tag: ${coverage.waysWithWidthTag.toLocaleString("en-GB")} ` +
      `(${percent(coverage.waysWithWidthTag, coverage.highwayWays)})`,
  );
  lines.push(
    `  unparsed: lanes ${index.gaps.unparsedTags.lanes}, width ${index.gaps.unparsedTags.width}`,
  );
  lines.push(
    `Traffic signals: ${index.signals.length.toLocaleString("en-GB")} mapped nodes` +
      (index.gaps.sourceLayers.trafficSignals ? "" : " (layer absent)"),
  );
  lines.push(
    `Turn restrictions: ${index.turnRestrictions.length.toLocaleString("en-GB")} relations` +
      (index.gaps.sourceLayers.turnRestrictions ? "" : " (layer absent)") +
      `; unresolved from ${index.gaps.unresolvedRestrictions.fromWays}, ` +
      `to ${index.gaps.unresolvedRestrictions.toWays}, ` +
      `via node ${index.gaps.unresolvedRestrictions.viaNodes}, ` +
      `via way ${index.gaps.unresolvedRestrictions.viaWays}` +
      `; incomplete from ${index.gaps.incompleteRestrictions.withoutFrom}, ` +
      `to ${index.gaps.incompleteRestrictions.withoutTo}, ` +
      `via ${index.gaps.incompleteRestrictions.withoutVia}`,
  );
  lines.push(
    `Roundabouts: ${index.roundabouts.length.toLocaleString("en-GB")} ways ` +
      `(${index.roundabouts.filter((item) => item.junction === "roundabout").length} roundabout, ` +
      `${index.roundabouts.filter((item) => item.junction === "circular").length} circular)`,
  );
  if (index.gaps.requiredSourceAdditions.length > 0) {
    lines.push("Required OSM source additions:");
    for (const addition of index.gaps.requiredSourceAdditions) {
      lines.push(`  [${addition.layer}] ${addition.query.replace(/\n/gu, " ")}`);
      lines.push(`    ${addition.reason}`);
    }
  }
  lines.push("Known unknowns:");
  for (const unknown of index.gaps.unknowns) lines.push(`  - ${unknown}`);
  return lines.join("\n");
}
