import type { RoadEdge, RoadGraph, TerrainSampler } from "../../contracts";
import { findBridgeApproachGaps } from "./graph";
import { traversesFrom } from "./profile";
import { findRoundaboutRings } from "./roundabouts";

export interface LandmarkCheck {
  readonly id: string;
  readonly passed: boolean;
  readonly detail: string;
}

export interface BridgeLandmarkReport {
  readonly found: boolean;
  readonly edgeIds: readonly string[];
  readonly totalLength: number;
  readonly layer: number | null;
  readonly minClearance: number | null;
  readonly checks: readonly LandmarkCheck[];
}

export interface RoundaboutLandmarkReport {
  readonly found: boolean;
  readonly ringId: string | null;
  readonly radius: number | null;
  readonly entryCount: number;
  readonly checks: readonly LandmarkCheck[];
}

export interface LisbonLandmarkReport {
  /** True while the OSM extract with the real landmarks is still absent. */
  readonly pending: boolean;
  readonly abril: BridgeLandmarkReport;
  readonly marques: RoundaboutLandmarkReport;
  readonly summary: string;
}

const ABRIL = /25\s*de\s*abril/i;
const MARQUES = /marqu[eê]s/i;

function edgeLength(edge: RoadEdge): number {
  let total = 0;
  for (let index = 1; index < edge.points.length; index += 1) {
    const previous = edge.points[index - 1];
    const current = edge.points[index];
    if (!previous || !current) continue;
    total += Math.hypot(current.x - previous.x, current.z - previous.z);
  }
  return total;
}

function bridgeChecks(
  edges: readonly RoadEdge[],
  graph: RoadGraph,
  terrain?: TerrainSampler,
): {
  checks: LandmarkCheck[];
  totalLength: number;
  layer: number | null;
  minClearance: number | null;
} {
  const totalLength = edges.reduce((total, edge) => total + edgeLength(edge), 0);
  const layers = new Set(edges.map((edge) => edge.layer));
  const layer = layers.size === 1 ? (edges[0]?.layer ?? null) : null;

  let maxDeviation = 0;
  for (const edge of edges) {
    const first = edge.points[0];
    const last = edge.points[edge.points.length - 1];
    if (!first || !last) continue;
    for (const point of edge.points) {
      const span = Math.hypot(last.x - first.x, last.z - first.z);
      const travelled = Math.hypot(point.x - first.x, point.z - first.z);
      const t = span > 1e-6 ? travelled / span : 0;
      const expected = first.y + (last.y - first.y) * t;
      maxDeviation = Math.max(maxDeviation, Math.abs(point.y - expected));
    }
  }

  let minClearance: number | null = null;
  if (terrain) {
    minClearance = Number.POSITIVE_INFINITY;
    for (const edge of edges) {
      for (const point of edge.points) {
        const ground = terrain.getHeightAt(point.x, point.z);
        if (ground === undefined || !Number.isFinite(ground)) continue;
        minClearance = Math.min(minClearance, point.y - ground);
      }
    }
    if (!Number.isFinite(minClearance)) minClearance = null;
  }

  const gapNodes = findBridgeApproachGaps(graph).filter((gap) =>
    edges.some((edge) => edge.id === gap.edgeId),
  );
  const reachable = gapNodes.length === 0;

  const checks: LandmarkCheck[] = [
    {
      id: "bridge-edges",
      passed: edges.length > 0,
      detail: `${edges.length} bridge edges carry a 25 de Abril name`,
    },
    {
      id: "bridge-length",
      passed: totalLength >= 1500,
      detail: `${totalLength.toFixed(0)} m of deck; at least 1500 m expected`,
    },
    {
      id: "bridge-layer",
      passed: edges.every((edge) => edge.layer > 0),
      detail: `layers ${[...layers].sort((a, b) => a - b).join(", ") || "none"}; deck must sit above ground`,
    },
    {
      id: "bridge-flat",
      passed: maxDeviation <= 0.75,
      detail: `largest deck deviation from the endpoint plane is ${maxDeviation.toFixed(2)} m`,
    },
    {
      id: "bridge-approach",
      passed: reachable,
      detail: reachable
        ? "every deck terminal has a same-layer continuation"
        : `${gapNodes.length} deck terminals have no approach edge`,
    },
  ];
  if (terrain && minClearance !== null) {
    checks.push({
      id: "bridge-clearance",
      passed: minClearance >= 10,
      detail: `lowest deck clearance over the sampled terrain is ${minClearance.toFixed(1)} m`,
    });
  }
  return { checks, totalLength, layer, minClearance };
}

function roundaboutChecks(graph: RoadGraph): RoundaboutLandmarkReport {
  const rings = findRoundaboutRings(graph);
  const ring = rings.find((candidate) =>
    candidate.edgeIds.some((edgeId) => MARQUES.test(graph.edges.get(edgeId)?.name ?? "")),
  );
  if (!ring) {
    return {
      found: false,
      ringId: null,
      radius: null,
      entryCount: 0,
      checks: [
        {
          id: "roundabout-present",
          passed: false,
          detail: "no closed one-way ring with a Marquês name was found",
        },
      ],
    };
  }

  const ringEdges = new Set(ring.edgeIds);
  const entryEdges = new Map<string, RoadEdge>();
  for (const nodeId of ring.nodeIds) {
    for (const edge of graph.outgoing(nodeId)) {
      if (ringEdges.has(edge.id)) continue;
      if (edge.class === "path" || edge.class === "pedestrian") continue;
      entryEdges.set(edge.id, edge);
    }
  }

  let directed = true;
  for (let index = 0; index < ring.edgeIds.length; index += 1) {
    const edgeId = ring.edgeIds[index];
    const nodeId = ring.nodeIds[index];
    const edge = edgeId ? graph.edges.get(edgeId) : undefined;
    if (!edge || !nodeId || !traversesFrom(edge, nodeId)) {
      directed = false;
      break;
    }
  }

  const checks: LandmarkCheck[] = [
    {
      id: "roundabout-present",
      passed: true,
      detail: `${ring.edgeIds.length} ring edges close a loop`,
    },
    {
      id: "roundabout-radius",
      passed: ring.radius >= 20,
      detail: `mean radius ${ring.radius.toFixed(1)} m`,
    },
    {
      id: "roundabout-oneway",
      passed: ring.oneWay,
      detail: "every ring edge is one-way",
    },
    {
      id: "roundabout-directed",
      passed: directed,
      detail: directed
        ? `ring is traversable ${ring.direction}`
        : "ring edge order disagrees with permitted travel",
    },
    {
      id: "roundabout-entries",
      passed: entryEdges.size >= 4,
      detail: `${entryEdges.size} entering carriageways`,
    },
  ];

  return {
    found: true,
    ringId: ring.id,
    radius: ring.radius,
    entryCount: entryEdges.size,
    checks,
  };
}

/**
 * Validates the two Lisbon landmarks from serialized graph data. It deliberately
 * keys off names in the real extract, so it reports `pending` instead of inventing
 * a result before W01 and W02 have shipped the map.
 */
export function validateLisbonLandmarks(
  graph: RoadGraph,
  terrain?: TerrainSampler,
): LisbonLandmarkReport {
  const abrilEdges = [...graph.edges.values()]
    .filter((edge) => edge.bridge && ABRIL.test(edge.name ?? ""))
    .sort((a, b) => a.id.localeCompare(b.id));
  const aprilSummary = bridgeChecks(abrilEdges, graph, terrain);
  const abril: BridgeLandmarkReport = {
    found: abrilEdges.length > 0,
    edgeIds: abrilEdges.map((edge) => edge.id),
    ...aprilSummary,
  };
  const marques = roundaboutChecks(graph);

  const aprilPassed = abril.found && abril.checks.every((check) => check.passed);
  const marquesPassed = marques.found && marques.checks.every((check) => check.passed);
  const pending = !abril.found || !marques.found;
  const summary = pending
    ? `Pending real OSM data: 25 de Abril ${abril.found ? (aprilPassed ? "pass" : "fail") : "absent"}, Marquês ${marques.found ? (marquesPassed ? "pass" : "fail") : "absent"}`
    : `25 de Abril ${aprilPassed ? "pass" : "fail"}, Marquês ${marquesPassed ? "pass" : "fail"}`;

  return { pending, abril, marques, summary };
}
