import {
  CHUNK_SIZE,
  chunkBounds,
  chunkIdAt,
  type ChunkId,
  type GeoRoad,
  type NormalizedWorldData,
  type RoadEdge,
  type RoadGraphData,
  type RoadJunction,
  type RoadNode,
  type TrafficLight,
  type TravelDirection,
  type Vec2,
  type Vec3,
} from "../../contracts";
import { sampleGrid } from "./height";

const BOUNDARY_EPSILON = 1e-6;
/** Default clearance above terrain under a span, used by the deck estimate. */
export const DEFAULT_BRIDGE_CLEARANCE = 6;
/** Horizontal length of the connector emitted at each bridge abutment, in metres. */
export const DEFAULT_APPROACH_RAMP_LENGTH = 12;
const TERRAIN_SAMPLE_STEP = 10;

interface EdgeSource {
  readonly road: GeoRoad;
  readonly roundabout: boolean;
  readonly trafficSignals: boolean;
}

/**
 * A deck elevation supplied by the caller. Use it when a surveyed profile or an
 * authoritative height exists; otherwise the builder labels its output an estimate.
 * `startY`/`endY` are orthometric metres at the first and last point of the way.
 */
export interface BridgeDeckProfile {
  /** `GeoRoad.id` (normally the OSM way id) this profile applies to. */
  readonly roadId?: string;
  /** OSM `name` tag, used when no `roadId` profile matches. */
  readonly name?: string;
  readonly startY: number;
  /** Defaults to `startY`, giving a level deck. */
  readonly endY?: number;
}

export interface RoadGraphBuildOptions {
  /** Surveyed or otherwise authoritative deck profiles, matched by way id first. */
  readonly bridgeProfiles?: readonly BridgeDeckProfile[];
  /**
   * Minimum clearance above terrain under the span when no profile is supplied.
   * A straight line between abutment elevations is lifted uniformly if needed.
   * Defaults to 6 m. This is a modelling estimate, not a surveyed or
   * navigational clearance.
   */
  readonly bridgeClearance?: number;
  /**
   * Horizontal length of each abutment connector, capped at 25% of the way
   * length. Defaults to 12 m.
   */
  readonly approachRampLength?: number;
}

/** Diagnostic summary of how each bridge deck elevation was obtained. */
export interface BridgeDeckSummary {
  readonly kind: "surveyed" | "estimated";
  readonly roadId: string;
  readonly roadName?: string;
  readonly edgeIds: readonly string[];
  readonly startY: number;
  readonly endY: number;
}

interface DeckPlan {
  readonly kind: "surveyed" | "estimated";
  readonly roadId: string;
  readonly roadName?: string;
  readonly startY: number;
  readonly endY: number;
  readonly totalLength: number;
  edgeIds: string[];
  yAt(station: number): number;
}

interface GroundNodeRef {
  readonly nodeBase: string;
  readonly layer: number;
  readonly position: Vec2;
}

interface PlannedRamp {
  readonly edgeId: string;
  readonly from: string;
  readonly to: string;
  readonly points: readonly [Vec3, Vec3];
  readonly oneway: TravelDirection;
}

export interface BuiltRoadGraph {
  readonly data: RoadGraphData;
  readonly edgesByChunk: ReadonlyMap<ChunkId, readonly RoadEdge[]>;
  readonly nodesById: ReadonlyMap<string, RoadNode>;
  /** Nodes created where a way crosses a tile boundary, shared by both tiles. */
  readonly seamNodeIds: readonly string[];
  /** Deck elevation provenance for every bridge way in the input. */
  readonly decks: readonly BridgeDeckSummary[];
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function nodeKey(base: string, layer: number): string {
  return `n:${base}@${layer}`;
}

function seamKey(road: GeoRoad, point: Vec2, layer: number): string {
  return `seam:${road.id}:${round(point.x).toFixed(3)}:${round(point.z).toFixed(3)}@${layer}`;
}

function gridCrossings(a0: number, a1: number): number[] {
  if (a0 === a1) return [];
  const low = Math.min(a0, a1);
  const high = Math.max(a0, a1);
  const first = Math.ceil(low / CHUNK_SIZE);
  const last = Math.floor(high / CHUNK_SIZE);
  const crossings: number[] = [];
  for (let index = first; index <= last; index += 1) {
    const boundary = index * CHUNK_SIZE;
    const t = (boundary - a0) / (a1 - a0);
    if (t > BOUNDARY_EPSILON && t < 1 - BOUNDARY_EPSILON) crossings.push(t);
  }
  return crossings;
}

function segmentBreaks(from: Vec2, to: Vec2): number[] {
  const breaks = [0, 1, ...gridCrossings(from.x, to.x), ...gridCrossings(from.z, to.z)];
  breaks.sort((a, b) => a - b);
  const unique: number[] = [];
  for (const value of breaks) {
    const previous = unique[unique.length - 1];
    if (previous === undefined || value - previous > 1e-9) unique.push(value);
  }
  return unique;
}

function lerp(from: Vec2, to: Vec2, t: number): Vec2 {
  return { x: from.x + (to.x - from.x) * t, z: from.z + (to.z - from.z) * t };
}

function elevation(data: NormalizedWorldData, point: Vec2): number {
  return sampleGrid(data.heightmap, point.x, point.z) ?? 0;
}

function cumulativeStations(points: readonly Vec2[]): number[] {
  const stations: number[] = [0];
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1];
    const current = points[index];
    const station = stations[index - 1] ?? 0;
    stations.push(
      previous && current
        ? station + Math.hypot(current.x - previous.x, current.z - previous.z)
        : station,
    );
  }
  return stations;
}

/**
 * Smallest uniform lift that keeps the straight abutment line at least
 * `clearance` metres above every sampled terrain point under the span.
 */
function deckTerrainDeficit(
  data: NormalizedWorldData,
  points: readonly Vec2[],
  stations: readonly number[],
  startY: number,
  endY: number,
  totalLength: number,
  clearance: number,
): number {
  let deficit = 0;
  for (let index = 1; index < points.length; index += 1) {
    const from = points[index - 1];
    const to = points[index];
    if (!from || !to) continue;
    const fromStation = stations[index - 1] ?? 0;
    const toStation = stations[index] ?? fromStation;
    const length = toStation - fromStation;
    const steps = Math.max(1, Math.ceil(length / TERRAIN_SAMPLE_STEP));
    for (let step = 0; step <= steps; step += 1) {
      const t = step / steps;
      const terrain = sampleGrid(
        data.heightmap,
        from.x + (to.x - from.x) * t,
        from.z + (to.z - from.z) * t,
      );
      if (terrain === null) continue;
      const station = fromStation + length * t;
      const line = startY + ((endY - startY) * station) / totalLength;
      deficit = Math.max(deficit, terrain + clearance - line);
    }
  }
  return deficit;
}

function profileLookup(profiles: readonly BridgeDeckProfile[]): {
  readonly byId: ReadonlyMap<string, BridgeDeckProfile>;
  readonly byName: ReadonlyMap<string, BridgeDeckProfile>;
} {
  const byId = new Map<string, BridgeDeckProfile>();
  const byName = new Map<string, BridgeDeckProfile>();
  for (const profile of profiles) {
    if (profile.roadId && !byId.has(profile.roadId)) byId.set(profile.roadId, profile);
    if (profile.name && !byName.has(profile.name)) byName.set(profile.name, profile);
  }
  return { byId, byName };
}

function deckPlanFor(
  road: GeoRoad,
  data: NormalizedWorldData,
  options: RoadGraphBuildOptions,
  lookup: ReturnType<typeof profileLookup>,
): DeckPlan | undefined {
  if (!road.bridge) return undefined;
  const points = road.points;
  if (points.length < 2) return undefined;
  const stations = cumulativeStations(points);
  const totalLength = stations[stations.length - 1] ?? 0;
  if (!(totalLength > 0)) return undefined;

  const name = road.tags["name"];
  const supplied =
    lookup.byId.get(road.id) ?? (name === undefined ? undefined : lookup.byName.get(name));
  if (supplied) {
    const startY = supplied.startY;
    const endY = supplied.endY ?? supplied.startY;
    return {
      kind: "surveyed",
      roadId: road.id,
      ...(name === undefined ? {} : { roadName: name }),
      edgeIds: [],
      startY,
      endY,
      totalLength,
      yAt: (station) => {
        const clamped = Math.min(Math.max(station, 0), totalLength);
        return startY + ((endY - startY) * clamped) / totalLength;
      },
    };
  }

  const first = points[0];
  const last = points[points.length - 1];
  const requestedClearance = options.bridgeClearance ?? DEFAULT_BRIDGE_CLEARANCE;
  const clearance = Number.isFinite(requestedClearance)
    ? Math.max(0, requestedClearance)
    : DEFAULT_BRIDGE_CLEARANCE;
  // The deck starts and ends at the abutment elevations. If that line would cut
  // through terrain under the span, lift the whole line (keeping it straight) by
  // the smallest amount that restores the requested clearance.
  const rawStart = first ? elevation(data, first) : 0;
  const rawEnd = last ? elevation(data, last) : 0;
  const lift = deckTerrainDeficit(data, points, stations, rawStart, rawEnd, totalLength, clearance);
  const startY = rawStart + lift;
  const endY = rawEnd + lift;
  return {
    kind: "estimated",
    roadId: road.id,
    ...(name === undefined ? {} : { roadName: name }),
    edgeIds: [],
    startY,
    endY,
    totalLength,
    yAt: (station) => {
      const clamped = Math.min(Math.max(station, 0), totalLength);
      return startY + ((endY - startY) * clamped) / totalLength;
    },
  };
}

function collectGroundNodes(roads: readonly GeoRoad[]): ReadonlyMap<string, GroundNodeRef[]> {
  const byNode = new Map<string, GroundNodeRef[]>();
  for (const road of roads) {
    if (road.bridge) continue;
    for (const [index, nodeBase] of road.nodeIds.entries()) {
      const position = road.points[index];
      if (!nodeBase || !position) continue;
      const list = byNode.get(nodeBase);
      if (!list) {
        byNode.set(nodeBase, [{ nodeBase, layer: road.layer, position }]);
        continue;
      }
      if (!list.some((candidate) => candidate.layer === road.layer)) {
        list.push({ nodeBase, layer: road.layer, position });
      }
    }
  }
  return byNode;
}

/** The highest non-bridge layer below the deck, so a ramp lands on the nearest ground. */
function pickApproach(
  candidates: readonly GroundNodeRef[] | undefined,
  bridgeLayer: number,
): GroundNodeRef | undefined {
  let best: GroundNodeRef | undefined;
  for (const candidate of candidates ?? []) {
    if (candidate.layer >= bridgeLayer) continue;
    if (!best || candidate.layer > best.layer) best = candidate;
  }
  return best;
}

function terminalDirection(points: readonly Vec2[], index: number): Vec2 | undefined {
  const terminal = points[index];
  if (!terminal) return undefined;
  const step = index === 0 ? 1 : -1;
  for (let cursor = index + step; cursor >= 0 && cursor < points.length; cursor += step) {
    const other = points[cursor];
    if (!other) continue;
    const dx = other.x - terminal.x;
    const dz = other.z - terminal.z;
    const length = Math.hypot(dx, dz);
    if (length > 1e-9) return { x: dx / length, z: dz / length };
  }
  return undefined;
}

/** A surface road may change its OSM layer tag at a shared way end without a
 * bridge or tunnel. Join only an unambiguous, aligned continuation of the same road. */
function surfaceApproachJoins(roads: readonly GeoRoad[]): ReadonlyMap<string, number> {
  type End = { road: GeoRoad; atStart: boolean; tangent: Vec2; identity: string };
  const byNode = new Map<string, End[]>();
  for (const road of roads) {
    const identity = road.tags.name ?? road.tags.ref;
    if (!identity || road.bridge || road.tunnel || road.lanes < 1 || road.points.length < 2)
      continue;
    for (const index of [0, road.points.length - 1]) {
      const node = road.nodeIds[index];
      const tangent = terminalDirection(road.points, index);
      if (!node || !tangent) continue;
      const key = `${node}|${road.class}|${identity}`;
      const ends = byNode.get(key) ?? [];
      ends.push({ road, atStart: index === 0, tangent, identity: node });
      byNode.set(key, ends);
    }
  }
  const joins = new Map<string, number>();
  const inbound = ({ road, atStart }: End) =>
    atStart ? road.oneway !== "forward" : road.oneway !== "reverse";
  const outbound = ({ road, atStart }: End) =>
    atStart ? road.oneway !== "reverse" : road.oneway !== "forward";
  for (const ends of byNode.values()) {
    const [a, b] = ends;
    if (ends.length !== 2 || !a || !b || a.road.id === b.road.id) continue;
    if (Math.abs(a.road.layer - b.road.layer) !== 1) continue;
    if (a.tangent.x * b.tangent.x + a.tangent.z * b.tangent.z > -0.5) continue;
    if (!(inbound(a) && outbound(b)) && !(inbound(b) && outbound(a))) continue;
    const higher = a.road.layer > b.road.layer ? a : b;
    joins.set(`${higher.road.id}:${higher.identity}`, Math.min(a.road.layer, b.road.layer));
  }
  return joins;
}

function rampOrientation(
  oneway: TravelDirection,
  atStart: boolean,
): { readonly fromGround: boolean; readonly direction: TravelDirection } {
  if (oneway === "both") return { fromGround: true, direction: "both" };
  const legalOutOfStart = oneway === "forward";
  const fromGround = atStart ? legalOutOfStart : !legalOutOfStart;
  // The connector itself always points in the legal travel direction.
  return { fromGround, direction: "forward" };
}

/**
 * Splits every way at tile boundaries and builds a serialized graph that keeps a
 * single shared node at each seam. Nodes are layer-qualified, so a bridge never
 * merges into the road underneath it.
 *
 * Bridge terminals that share an original OSM node with a lower, non-bridge way
 * receive a short connector edge. The connector starts at the ground node and ends
 * at a deck node offset into the bridge, so the graph is connected without a
 * zero-length edge and without joining ways that merely share coordinates.
 * Bridge edge points and nodes carry the deck elevation: a supplied profile when
 * available, otherwise a labelled estimate through the abutment elevations and
 * above the terrain beneath the span.
 */
export function buildRoadGraph(
  data: NormalizedWorldData,
  options: RoadGraphBuildOptions = {},
): BuiltRoadGraph {
  const nodesById = new Map<string, RoadNode>();
  const edgesById = new Map<string, RoadEdge>();
  const edgeSources = new Map<string, EdgeSource>();
  const edgesByChunk = new Map<ChunkId, RoadEdge[]>();
  const seamNodeIds = new Set<string>();

  const registerNode = (id: string, point: Vec2, y: number) => {
    if (nodesById.has(id)) return;
    nodesById.set(id, { id, position: { x: point.x, y, z: point.z } });
  };

  const addEdge = (edge: RoadEdge, source: EdgeSource) => {
    edgesById.set(edge.id, edge);
    edgeSources.set(edge.id, source);
    const first = edge.points[0];
    const last = edge.points[edge.points.length - 1];
    if (!first || !last) return;
    const midpoint = { x: (first.x + last.x) / 2, z: (first.z + last.z) / 2 };
    const tileId = chunkIdAt(midpoint);
    const bucket = edgesByChunk.get(tileId);
    if (bucket) bucket.push(edge);
    else edgesByChunk.set(tileId, [edge]);
  };

  const lookup = profileLookup(options.bridgeProfiles ?? []);
  const groundNodes = collectGroundNodes(data.roads);
  const surfaceJoins = surfaceApproachJoins(data.roads);
  const decks = new Map<string, DeckPlan>();
  for (const road of data.roads) {
    const plan = deckPlanFor(road, data, options, lookup);
    if (plan) decks.set(road.id, plan);
  }
  const requestedRampLength = options.approachRampLength ?? DEFAULT_APPROACH_RAMP_LENGTH;
  const rampLength = Number.isFinite(requestedRampLength)
    ? Math.max(0, requestedRampLength)
    : DEFAULT_APPROACH_RAMP_LENGTH;

  for (const road of data.roads) {
    const originalPoints = road.points;
    if (originalPoints.length < 2) continue;
    const roundabout = road.tags["junction"] === "roundabout";
    const trafficSignals =
      road.tags["traffic_signals"] === "yes" || road.tags["highway"] === "traffic_signals";
    const deck = decks.get(road.id);
    const wayPoints = originalPoints.map((point) => ({ ...point }));
    const wayBases = originalPoints.map((_, index) => road.nodeIds[index] ?? `${road.id}:${index}`);
    const stations = cumulativeStations(originalPoints);
    const totalLength = stations[stations.length - 1] ?? 0;

    // A bridge terminal that shares its original OSM node with a lower ground way
    // is an abutment. Move the deck end a short distance into the span and connect
    // it back to the ground node with a non-zero-length ramp edge.
    const ramps: PlannedRamp[] = [];
    if (deck && totalLength > 0) {
      const terminalIndices = [0, originalPoints.length - 1] as const;
      const seen = new Set<string>();
      for (const terminalIndex of terminalIndices) {
        const terminalBase = wayBases[terminalIndex];
        const terminalPoint = wayPoints[terminalIndex];
        if (!terminalBase || !terminalPoint) continue;
        const ground = pickApproach(groundNodes.get(terminalBase), road.layer);
        if (!ground) continue;
        const key = `${terminalBase}:${ground.layer}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const direction = terminalDirection(wayPoints, terminalIndex);
        if (!direction) continue;
        const nextOnWay = wayPoints[terminalIndex === 0 ? 1 : terminalIndex - 1];
        if (!nextOnWay) continue;
        // Stay inside the first source segment instead of cutting a corner or
        // moving the deck terminal past its next original OSM shape point.
        const firstSegment = Math.hypot(
          nextOnWay.x - terminalPoint.x,
          nextOnWay.z - terminalPoint.z,
        );
        const offset = Math.min(rampLength, firstSegment * 0.8, totalLength * 0.25);
        if (!(offset > 1e-6)) continue;

        const atStart = terminalIndex === 0;
        const abutment: Vec2 = {
          x: terminalPoint.x + direction.x * offset,
          z: terminalPoint.z + direction.z * offset,
        };
        const abutmentStation = atStart ? offset : totalLength - offset;
        const abutmentBase = `abut:${road.id}:${terminalBase}`;
        wayPoints[terminalIndex] = abutment;
        wayBases[terminalIndex] = abutmentBase;
        stations[terminalIndex] = abutmentStation;

        const groundPoint: Vec3 = {
          x: ground.position.x,
          y: elevation(data, ground.position),
          z: ground.position.z,
        };
        const abutmentPoint: Vec3 = {
          x: abutment.x,
          y: deck.yAt(abutmentStation),
          z: abutment.z,
        };
        const groundNodeId = nodeKey(ground.nodeBase, ground.layer);
        const abutmentNodeId = nodeKey(abutmentBase, road.layer);
        const orientation = rampOrientation(road.oneway, atStart);
        ramps.push({
          edgeId: `ramp:${road.id}:${terminalIndex}@${road.layer}`,
          from: orientation.fromGround ? groundNodeId : abutmentNodeId,
          to: orientation.fromGround ? abutmentNodeId : groundNodeId,
          points: orientation.fromGround
            ? [groundPoint, abutmentPoint]
            : [abutmentPoint, groundPoint],
          oneway: orientation.direction,
        });
      }
    }

    for (const ramp of ramps) {
      const first = ramp.points[0];
      const last = ramp.points[1];
      const breaks = segmentBreaks(first, last);
      let from = ramp.from;
      let start = first;
      for (let i = 1; i < breaks.length; i++) {
        const t = breaks[i];
        if (t === undefined) continue;
        const final = i === breaks.length - 1;
        const end = final ? last : { ...lerp(first, last, t), y: first.y + (last.y - first.y) * t };
        const to = final ? ramp.to : seamKey(road, end, road.layer);
        if (!final) seamNodeIds.add(to);
        registerNode(from, start, start.y);
        registerNode(to, end, end.y);
        addEdge(
          {
            id: breaks.length === 2 ? ramp.edgeId : `${ramp.edgeId}.${i - 1}`,
            from,
            to,
            points: [start, end],
            class: road.class,
            lanes: road.lanes,
            oneway: ramp.oneway,
            speedKph: road.speedKph,
            layer: road.layer,
            bridge: false,
            tunnel: false,
            ...(road.tags["name"] ? { name: road.tags["name"] } : {}),
          },
          { road, roundabout: false, trafficSignals: false },
        );
        from = to;
        start = end;
      }
    }

    const deckEdgeIds: string[] = [];
    for (let segment = 0; segment < wayPoints.length - 1; segment += 1) {
      const from = wayPoints[segment];
      const to = wayPoints[segment + 1];
      if (!from || !to) continue;
      const fromStation = stations[segment] ?? 0;
      const toStation = stations[segment + 1] ?? fromStation;
      const breaks = segmentBreaks(from, to);
      for (let index = 0; index < breaks.length - 1; index += 1) {
        const t0 = breaks[index];
        const t1 = breaks[index + 1];
        if (t0 === undefined || t1 === undefined) continue;
        const start = lerp(from, to, t0);
        const end = lerp(from, to, t1);
        if (Math.hypot(end.x - start.x, end.z - start.z) < 1e-9) continue;
        const startStation = fromStation + (toStation - fromStation) * t0;
        const endStation = fromStation + (toStation - fromStation) * t1;

        const startBase = wayBases[segment] ?? `${road.id}:${segment}`;
        const endBase = wayBases[segment + 1] ?? `${road.id}:${segment + 1}`;
        const startId =
          t0 <= BOUNDARY_EPSILON
            ? nodeKey(startBase, surfaceJoins.get(`${road.id}:${startBase}`) ?? road.layer)
            : seamKey(road, start, road.layer);
        const endId =
          t1 >= 1 - BOUNDARY_EPSILON
            ? nodeKey(endBase, surfaceJoins.get(`${road.id}:${endBase}`) ?? road.layer)
            : seamKey(road, end, road.layer);
        if (startId.startsWith("seam:")) seamNodeIds.add(startId);
        if (endId.startsWith("seam:")) seamNodeIds.add(endId);

        const startY = deck ? deck.yAt(startStation) : elevation(data, start);
        const endY = deck ? deck.yAt(endStation) : elevation(data, end);
        registerNode(startId, start, startY);
        registerNode(endId, end, endY);

        const id = `${road.id}#${segment}.${index}`;
        addEdge(
          {
            id,
            from: startId,
            to: endId,
            points: [
              { x: start.x, y: startY, z: start.z },
              { x: end.x, y: endY, z: end.z },
            ],
            class: road.class,
            lanes: road.lanes,
            oneway: road.oneway,
            speedKph: road.speedKph,
            layer: road.layer,
            bridge: road.bridge,
            tunnel: road.tunnel,
            ...(road.tags["name"] ? { name: road.tags["name"] } : {}),
          },
          { road, roundabout, trafficSignals },
        );
        if (deck) deckEdgeIds.push(id);
      }
    }

    if (deck) deck.edgeIds = deckEdgeIds.sort();
  }

  const incident = new Map<string, RoadEdge[]>();
  for (const edge of edgesById.values()) {
    for (const nodeId of [edge.from, edge.to]) {
      const list = incident.get(nodeId);
      if (list) list.push(edge);
      else incident.set(nodeId, [edge]);
    }
  }

  const junctions: RoadJunction[] = [];
  for (const [nodeId, edges] of incident) {
    const roundabout = edges.some((edge) => edgeSources.get(edge.id)?.roundabout);
    if (edges.length < 3 && !roundabout) continue;
    junctions.push({
      id: `j:${nodeId}`,
      nodeIds: [nodeId],
      kind: roundabout ? "roundabout" : "intersection",
      trafficLightIds: edges.some((edge) => edgeSources.get(edge.id)?.trafficSignals)
        ? [`tl:${nodeId}`]
        : [],
    });
  }

  const trafficLights: TrafficLight[] = [];
  for (const [nodeId, edges] of incident) {
    if (!edges.some((edge) => edgeSources.get(edge.id)?.trafficSignals)) continue;
    trafficLights.push({
      id: `tl:${nodeId}`,
      nodeId,
      controlledEdgeIds: edges.map((edge) => edge.id).sort(),
    });
  }

  const nodes = [...nodesById.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
  const edges = [...edgesById.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
  junctions.sort((a, b) => (a.id < b.id ? -1 : 1));
  trafficLights.sort((a, b) => (a.id < b.id ? -1 : 1));
  for (const bucket of edgesByChunk.values()) bucket.sort((a, b) => (a.id < b.id ? -1 : 1));

  return {
    data: { nodes, edges, junctions, trafficLights },
    edgesByChunk,
    nodesById,
    seamNodeIds: [...seamNodeIds].sort(),
    decks: [...decks.values()].sort((a, b) => (a.roadId < b.roadId ? -1 : 1)),
  };
}

/**
 * Parses the JSON shape accepted by `--bridge-profile`: either an array of
 * profiles or an object with a `profiles` array. Values are validated before use.
 */
export function parseBridgeDeckProfiles(value: unknown): readonly BridgeDeckProfile[] {
  const raw = Array.isArray(value)
    ? value
    : value &&
        typeof value === "object" &&
        Array.isArray((value as { profiles?: unknown }).profiles)
      ? (value as { profiles: unknown[] }).profiles
      : undefined;
  if (!raw) throw new Error("Bridge profiles must be an array or an object with a profiles array");
  return raw.map((entry, index) => {
    if (!entry || typeof entry !== "object") {
      throw new Error(`Bridge profile ${index} must be an object`);
    }
    const candidate = entry as Partial<BridgeDeckProfile>;
    if (typeof candidate.roadId !== "string" && typeof candidate.name !== "string") {
      throw new Error(`Bridge profile ${index} needs a roadId or name`);
    }
    const startY = candidate.startY;
    if (typeof startY !== "number" || !Number.isFinite(startY)) {
      throw new Error(`Bridge profile ${index} needs a finite startY`);
    }
    const endY = candidate.endY;
    if (endY !== undefined && (typeof endY !== "number" || !Number.isFinite(endY))) {
      throw new Error(`Bridge profile ${index} needs a finite endY`);
    }
    return {
      ...(candidate.roadId === undefined ? {} : { roadId: candidate.roadId }),
      ...(candidate.name === undefined ? {} : { name: candidate.name }),
      startY,
      ...(endY === undefined ? {} : { endY }),
    };
  });
}

/** JSON serialization of RoadGraphData. W04 consumes this, not builder internals. */
export function serializeRoadGraph(data: RoadGraphData): string {
  const ordered: RoadGraphData = {
    nodes: [...data.nodes].sort((a, b) => (a.id < b.id ? -1 : 1)),
    edges: [...data.edges].sort((a, b) => (a.id < b.id ? -1 : 1)),
    junctions: [...data.junctions].sort((a, b) => (a.id < b.id ? -1 : 1)),
    trafficLights: [...data.trafficLights].sort((a, b) => (a.id < b.id ? -1 : 1)),
  };
  return `${JSON.stringify(ordered, null, 2)}\n`;
}

export function parseRoadGraphData(text: string): RoadGraphData {
  const value: unknown = JSON.parse(text);
  if (!value || typeof value !== "object") throw new Error("Road graph must be an object");
  const candidate = value as Partial<RoadGraphData>;
  if (!Array.isArray(candidate.nodes)) throw new Error("Road graph nodes are missing");
  if (!Array.isArray(candidate.edges)) throw new Error("Road graph edges are missing");
  if (!Array.isArray(candidate.junctions)) throw new Error("Road graph junctions are missing");
  if (!Array.isArray(candidate.trafficLights)) {
    throw new Error("Road graph traffic lights are missing");
  }
  return {
    nodes: candidate.nodes,
    edges: candidate.edges,
    junctions: candidate.junctions,
    trafficLights: candidate.trafficLights,
  };
}

/** Convenience helper for tests and tools: builds and serializes in one call. */
export function serializeBuiltRoadGraph(
  data: NormalizedWorldData,
  options: RoadGraphBuildOptions = {},
): {
  readonly graph: BuiltRoadGraph;
  readonly text: string;
} {
  const graph = buildRoadGraph(data, options);
  return { graph, text: serializeRoadGraph(graph.data) };
}

export function tileBoundsForPoint(point: Vec2) {
  return chunkBounds(Math.floor(point.x / CHUNK_SIZE), Math.floor(point.z / CHUNK_SIZE));
}
