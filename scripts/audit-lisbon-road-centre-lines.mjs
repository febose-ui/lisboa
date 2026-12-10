import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import proj4 from "proj4";

const releaseSnapshot = ".cache/lisbon/road-round/release/normalized-world.json";
const { values: options } = parseArgs({
  options: {
    normalized: {
      type: "string",
      default: existsSync(releaseSnapshot)
        ? releaseSnapshot
        : ".cache/lisbon/normalized-world.json",
    },
    graph: { type: "string", default: "public/lisbon/road-graph.json" },
    "raw-dir": { type: "string", default: ".cache/osm" },
    help: { type: "boolean", short: "h" },
  },
});

if (options.help) {
  console.log(
    "Usage: node scripts/audit-lisbon-road-centre-lines.mjs [--normalized <file>] [--graph <file>] [--raw-dir <dir>]",
  );
  process.exit(0);
}

const ORIGIN = { easting: 488132.60158269166, northing: 4284340.070580035 };
const PROJECTED_TOLERANCE_M = 0.001;
const GRAPH_TOLERANCE_M = 0.000001;
const STATION_TOLERANCE = 1e-8;
const project = proj4("EPSG:4326", "+proj=utm +zone=29 +datum=WGS84 +units=m +no_defs");

function readJson(path) {
  const contents = readFileSync(path);
  return {
    data: JSON.parse(contents.toString("utf8")),
    evidence: { path: resolve(path), sha256: createHash("sha256").update(contents).digest("hex") },
  };
}

function readSourceWays(directory) {
  const ways = new Map();
  const files = [];
  for (const name of readdirSync(directory).sort()) {
    if (!/^roads-[\d].*\.json$/.test(name) || /\.(?:meta|split)\.json$/.test(name)) continue;
    const { data, evidence } = readJson(join(directory, name));
    if (!Array.isArray(data.elements)) throw new Error(`Missing Overpass elements in ${name}`);
    const timestamp = data.osm3s?.timestamp_osm_base ?? null;
    files.push({ ...evidence, timestamp });
    for (const element of data.elements) {
      if (element.type !== "way" || !element.tags?.highway) continue;
      const id = `way/${element.id}`;
      const previous = ways.get(id);
      if (!previous || (timestamp ?? "") >= (previous.timestamp ?? "")) {
        ways.set(id, { element, timestamp });
      }
    }
  }
  if (!ways.size) throw new Error(`No highways found in the road cache at ${directory}`);
  return { ways, files };
}

function auditProjection(roads, rawWays) {
  const report = {
    pointsChecked: 0,
    missingWays: 0,
    shapeMismatches: 0,
    nodeIdMismatches: 0,
    maxOffsetM: 0,
  };
  for (const road of roads) {
    const raw = rawWays.get(road.id)?.element;
    if (!raw) {
      report.missingWays++;
      continue;
    }
    if (raw.geometry?.length !== road.points.length) {
      report.shapeMismatches++;
      continue;
    }
    for (let index = 0; index < road.points.length; index++) {
      const { lat, lon } = raw.geometry[index];
      const { x, z } = road.points[index];
      const [easting, northing] = project.forward([lon, lat]);
      const offset = Math.hypot(x - (easting - ORIGIN.easting), z - (ORIGIN.northing - northing));
      if (!Number.isFinite(offset)) throw new Error(`Invalid projection coordinate in ${road.id}`);
      report.maxOffsetM = Math.max(report.maxOffsetM, offset);
      report.pointsChecked++;
      if (road.nodeIds[index] !== `node/${raw.nodes?.[index]}`) report.nodeIdMismatches++;
    }
  }
  return report;
}

function sourceEdge(id, roads) {
  const segment = /^(way\/\d+)#(\d+)\.\d+$/.exec(id);
  if (segment) return { road: roads.get(segment[1]), segment: Number(segment[2]), ramp: false };

  const ramp = /^ramp:(way\/\d+):(\d+)@(-?\d+)(?:\.\d+)?$/.exec(id);
  if (!ramp) return null;
  const road = roads.get(ramp[1]);
  const terminal = Number(ramp[2]);
  const atStart = terminal === 0;
  if (!road?.bridge || road.layer !== Number(ramp[3])) return null;
  if (!atStart && terminal !== road.points.length - 1) return null;

  // Ramp pieces replace the ends of the bridge's terminal segments. Their
  // stored order follows legal travel (or ground-to-deck when bidirectional).
  return { road, segment: atStart ? 0 : terminal - 1, ramp: true, atStart };
}

function closestStation(point, start, end, length) {
  const dx = (end.x - start.x) / length;
  const dz = (end.z - start.z) / length;
  const x = point.x - start.x;
  const z = point.z - start.z;
  return { station: (x * dx + z * dz) / length, offset: Math.abs(x * dz - z * dx) };
}

function auditGraph(roads, graph) {
  const report = {
    pieces: graph.edges.length,
    rampPieces: 0,
    sourceSegments: 0,
    sourceLengthM: 0,
    graphLengthM: 0,
    maxOffsetM: 0,
    missingSegments: 0,
    gapSegments: 0,
    overlapSegments: 0,
    unknownPieces: 0,
    outsidePieces: 0,
    directionMismatches: 0,
    attributeMismatches: 0,
    nodeMismatches: 0,
  };
  const nodes = new Map(graph.nodes.map((node) => [node.id, node.position]));
  const coverage = new Map();
  for (const edge of graph.edges) {
    const source = sourceEdge(edge.id, roads);
    const road = source?.road;
    const start = road?.points[source.segment];
    const end = road?.points[source.segment + 1];
    const first = edge.points[0];
    const last = edge.points.at(-1);
    if (!source || !road || !start || !end || edge.points.length < 2) {
      report.unknownPieces++;
      continue;
    }
    const length = Math.hypot(end.x - start.x, end.z - start.z);
    if (!(length > 0) || edge.points.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.z))) {
      report.unknownPieces++;
      continue;
    }
    if (source.ramp) report.rampPieces++;
    const expectedDirection = source.ramp && road.oneway !== "both" ? "forward" : road.oneway;
    const expectedForward =
      !source.ramp || (road.oneway === "both" ? source.atStart : road.oneway === "forward");
    let reversed = false;
    let outside = false;
    let minimum = Infinity;
    let maximum = -Infinity;
    let previousStation;
    let previousPoint;
    for (const point of edge.points) {
      const { station, offset } = closestStation(point, start, end, length);
      report.maxOffsetM = Math.max(report.maxOffsetM, offset);
      minimum = Math.min(minimum, station);
      maximum = Math.max(maximum, station);
      outside ||= station < -STATION_TOLERANCE || station > 1 + STATION_TOLERANCE;
      if (previousPoint)
        report.graphLengthM += Math.hypot(point.x - previousPoint.x, point.z - previousPoint.z);
      if (previousStation !== undefined)
        reversed ||=
          (expectedForward ? previousStation - station : station - previousStation) >
          STATION_TOLERANCE;
      previousStation = station;
      previousPoint = point;
    }
    const key = `${road.id}#${source.segment}`;
    const intervals = coverage.get(key) ?? [];
    intervals.push([minimum, maximum]);
    coverage.set(key, intervals);
    if (outside) report.outsidePieces++;
    if (reversed || edge.oneway !== expectedDirection) report.directionMismatches++;
    if (
      ["class", "lanes", "speedKph", "layer"].some((field) => edge[field] !== road[field]) ||
      edge.bridge !== (!source.ramp && road.bridge) ||
      edge.tunnel !== (!source.ramp && road.tunnel)
    )
      report.attributeMismatches++;

    const from = nodes.get(edge.from);
    const to = nodes.get(edge.to);
    if (
      !from ||
      !to ||
      Math.hypot(first.x - from.x, first.z - from.z) > GRAPH_TOLERANCE_M ||
      Math.hypot(last.x - to.x, last.z - to.z) > GRAPH_TOLERANCE_M
    )
      report.nodeMismatches++;
  }

  for (const road of roads.values()) {
    for (let index = 0; index < road.points.length - 1; index++) {
      const start = road.points[index];
      const end = road.points[index + 1];
      const length = Math.hypot(end.x - start.x, end.z - start.z);
      if (length === 0) continue;
      report.sourceSegments++;
      report.sourceLengthM += length;
      const intervals = coverage.get(`${road.id}#${index}`);
      if (!intervals) {
        report.missingSegments++;
        continue;
      }
      intervals.sort(([first], [second]) => first - second);
      let coveredThrough = 0;
      let gap = false;
      let overlap = false;
      for (const [low, high] of intervals) {
        gap ||= low > coveredThrough + STATION_TOLERANCE;
        overlap ||= low < coveredThrough - STATION_TOLERANCE;
        coveredThrough = Math.max(coveredThrough, high);
      }
      if (gap || coveredThrough < 1 - STATION_TOLERANCE) report.gapSegments++;
      if (overlap) report.overlapSegments++;
    }
  }
  return report;
}

const normalized = readJson(options.normalized);
const graph = readJson(options.graph);
const raw = readSourceWays(options["raw-dir"]);
const roads = new Map(normalized.data.roads.map((road) => [road.id, road]));
const projection = auditProjection(roads.values(), raw.ways);
const lines = auditGraph(roads, graph.data);
const passed =
  Boolean(roads.size && lines.pieces) &&
  projection.maxOffsetM <= PROJECTED_TOLERANCE_M &&
  !projection.missingWays &&
  !projection.shapeMismatches &&
  !projection.nodeIdMismatches &&
  lines.maxOffsetM <= GRAPH_TOLERANCE_M &&
  !lines.missingSegments &&
  !lines.gapSegments &&
  !lines.overlapSegments &&
  !lines.unknownPieces &&
  !lines.outsidePieces &&
  !lines.directionMismatches &&
  !lines.attributeMismatches &&
  !lines.nodeMismatches;

console.log(
  JSON.stringify(
    {
      passed,
      scope:
        "Centre lines, OSM node ids, and graph-piece coverage and attributes from the cached OSM snapshot. Rendering, survey heights, lane widths, restrictions, and drive physics require separate checks.",
      crs: "EPSG:32629, local +X east and +Z south",
      sourceAttribution: "OpenStreetMap contributors (ODbL 1.0)",
      sources: { rawRoadFiles: raw.files, normalized: normalized.evidence, graph: graph.evidence },
      rawHighways: raw.ways.size,
      normalizedRoads: roads.size,
      projection: { ...projection, toleranceM: PROJECTED_TOLERANCE_M },
      graph: { ...lines, toleranceM: GRAPH_TOLERANCE_M },
    },
    null,
    2,
  ),
);
if (!passed) process.exitCode = 1;
