import type { RoadEdge, RoadJunction, RoadNode, TrafficLight, Vec2 } from "../../contracts";

export interface SignalFace {
  readonly id: string;
  /** Scene rotation for a lens with a local +Z normal. */
  readonly yaw: number;
}

interface Approach {
  readonly edge: RoadEdge;
  readonly outward: Vec2;
  readonly nearby: Vec2;
}

interface JunctionSite {
  readonly node: RoadNode;
  readonly approaches: readonly Approach[];
  readonly degree: number;
}

function approach(edge: RoadEdge, node: RoadNode): Approach | undefined {
  const atStart = edge.from === node.id;
  if ((atStart && edge.oneway === "forward") || (!atStart && edge.oneway === "reverse"))
    return undefined;
  const end = atStart ? edge.points[1] : edge.points.at(-2);
  if (!end) return undefined;
  const dx = end.x - node.position.x;
  const dz = end.z - node.position.z;
  const length = Math.hypot(dx, dz);
  if (length < 0.02) return undefined;
  const outward = { x: dx / length, z: dz / length };
  const reach = Math.min(7, length * 0.7);
  return {
    edge,
    outward,
    nearby: { x: node.position.x + outward.x * reach, z: node.position.z + outward.z * reach },
  };
}

/** Match surveyed signal placements to nearby navigable junctions on the same road network. */
export function mapTrafficJunctions(
  nodes: ReadonlyMap<string, RoadNode>,
  edges: Iterable<RoadEdge>,
  markers: Iterable<Vec2>,
) {
  const incidents = new Map<string, RoadEdge[]>();
  for (const edge of edges) {
    for (const id of [edge.from, edge.to]) {
      const list = incidents.get(id);
      if (list) list.push(edge);
      else incidents.set(id, [edge]);
    }
  }
  const sites: JunctionSite[] = [];
  const blocks = new Map<string, JunctionSite[]>();
  const row = (n: number) => Math.floor(n / 24);
  for (const [id, local] of incidents) {
    const node = nodes.get(id);
    if (!node || local.length < 2) continue;
    const approaches = local
      .map((edge) => approach(edge, node))
      .filter((entry) => entry !== undefined)
      .sort((a, b) => b.edge.lanes - a.edge.lanes || a.edge.id.localeCompare(b.edge.id));
    if (approaches.length === 0) continue;
    const site = { node, approaches, degree: local.length };
    sites.push(site);
    const key = `${row(node.position.x)},${row(node.position.z)}`;
    const bucket = blocks.get(key);
    if (bucket) bucket.push(site);
    else blocks.set(key, [site]);
  }
  const matches = new Map<JunctionSite, Vec2[]>();
  for (const marker of markers) {
    let best: JunctionSite | undefined;
    let score = Infinity;
    for (let x = row(marker.x - 25); x <= row(marker.x + 25); x++) {
      for (let z = row(marker.z - 25); z <= row(marker.z + 25); z++) {
        for (const site of blocks.get(`${x},${z}`) ?? []) {
          const d = Math.hypot(site.node.position.x - marker.x, site.node.position.z - marker.z);
          if (d > (site.degree > 2 ? 25 : 11)) continue;
          const cost = d + (site.degree > 2 ? 0 : 7);
          if (cost < score || (cost === score && best && site.node.id < best.node.id)) {
            best = site;
            score = cost;
          }
        }
      }
    }
    if (!best) continue;
    const assigned = matches.get(best);
    if (assigned) assigned.push(marker);
    else matches.set(best, [marker]);
  }

  const lights: TrafficLight[] = [];
  const junctions: RoadJunction[] = [];
  const faces = new Map<Vec2, SignalFace>();
  const controlled = new Map<string, readonly string[]>();
  for (const site of sites) {
    const { node, approaches, degree } = site;
    const id = `junction:${node.id}`;
    const assigned = matches.get(site);
    if (degree < 3 && !assigned) continue;
    const trafficLightIds: string[] = [];
    if (assigned) {
      const axis = approaches[0]!.outward;
      const phaseOf = (candidate: Approach) =>
        Math.abs(candidate.outward.x * axis.x + candidate.outward.z * axis.z) >= Math.SQRT1_2
          ? 0
          : 1;
      for (const phase of [0, 1]) {
        const selected = approaches.filter((a) => phaseOf(a) === phase);
        if (selected.length === 0) continue;
        const lightId = `${id}:${phase}`;
        lights.push({
          id: lightId,
          nodeId: node.id,
          controlledEdgeIds: selected.map((a) => a.edge.id),
        });
        trafficLightIds.push(lightId);
      }
      controlled.set(node.id, trafficLightIds);
      for (const marker of assigned) {
        let closest = approaches[0]!;
        let distance = Infinity;
        for (const candidate of approaches) {
          const next = Math.hypot(candidate.nearby.x - marker.x, candidate.nearby.z - marker.z);
          if (next >= distance) continue;
          closest = candidate;
          distance = next;
        }
        faces.set(marker, {
          id: `${id}:${phaseOf(closest)}`,
          yaw: Math.atan2(closest.outward.x, closest.outward.z),
        });
      }
    }
    junctions.push({ id, nodeIds: [node.id], kind: "intersection", trafficLightIds });
  }
  return { junctions, lights, faces, controlled };
}
