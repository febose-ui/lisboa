import type {
  GeoSource,
  HeightGrid,
  NavData,
  RoadClass,
  RoadEdge,
  RoadGraphData,
  RoadJunction,
  RoadNode,
  TerrainSampler,
  TrafficLight,
  TravelDirection,
  Vec2,
  Vec3,
  WorldChunk,
} from "../../contracts";
import { createFixtureTerrainSampler } from "./terrain";

export const ROADS_FIXTURE_ID = "0,0" as const;
export const ROADS_FIXTURE_SIZE = 500;

const SOURCE: GeoSource = {
  name: "LISBOA W04 synthetic road fixture",
  url: "https://example.invalid/lisboa-w04-roads-fixture",
  license: "CC0-1.0",
  attribution: "Original synthetic roads and elevation by the LISBOA W04 worker",
  version: "1",
};

/**
 * Gently rolling synthetic ground with a shallow valley under the bridge deck.
 * This is original fixture data, not Copernicus or OSM.
 */
export function roadsFixtureHeight(x: number, z: number): number {
  const valley = 14 * Math.exp(-((z - 330) ** 2) / (2 * 55 ** 2));
  return 26 - valley + 3 * Math.sin(x / 70) + 2.5 * Math.cos(z / 90);
}

export const roadsFixtureTerrain: TerrainSampler = createFixtureTerrainSampler(
  roadsFixtureHeight,
  ROADS_FIXTURE_ID,
);

interface EdgeSpec {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  /** x, z and an optional explicit elevation. */
  readonly points: readonly (readonly [number, number, number?])[];
  readonly roadClass: RoadClass;
  readonly lanes: number;
  readonly oneway?: TravelDirection;
  readonly speedKph?: number;
  readonly layer?: number;
  readonly bridge?: boolean;
  readonly tunnel?: boolean;
  readonly name?: string;
}

interface WorldSpec {
  readonly edges: readonly EdgeSpec[];
  readonly roundaboutNodes?: readonly string[];
  readonly trafficLightNodes?: readonly string[];
  readonly boundsSize?: number;
}

function buildWorld(spec: WorldSpec, height: (x: number, z: number) => number) {
  const nodes = new Map<string, RoadNode>();
  const edges: RoadEdge[] = [];
  const nodePositions = new Map<string, Vec3>();
  const size = spec.boundsSize ?? ROADS_FIXTURE_SIZE;
  const bounds = { minX: 0, minZ: 0, maxX: size, maxZ: size };

  const registerNode = (nodeId: string, point: Vec3, edgeId: string) => {
    const existing = nodePositions.get(nodeId);
    if (existing) {
      if (Math.hypot(existing.x - point.x, existing.z - point.z) > 0.01) {
        throw new Error(`Fixture node ${nodeId} is shared by ${edgeId} at a different position`);
      }
      return existing;
    }
    nodes.set(nodeId, { id: nodeId, position: point });
    nodePositions.set(nodeId, point);
    return point;
  };

  for (const edgeSpec of spec.edges) {
    const points: Vec3[] = edgeSpec.points.map(([x, z, y]) => ({
      x,
      y: y ?? height(x, z),
      z,
    }));
    const first = points[0];
    const last = points[points.length - 1];
    if (!first || !last) throw new Error(`Fixture edge ${edgeSpec.id} has no points`);
    registerNode(edgeSpec.from, first, edgeSpec.id);
    registerNode(edgeSpec.to, last, edgeSpec.id);
    edges.push({
      id: edgeSpec.id,
      from: edgeSpec.from,
      to: edgeSpec.to,
      points,
      class: edgeSpec.roadClass,
      lanes: edgeSpec.lanes,
      oneway: edgeSpec.oneway ?? "both",
      speedKph: edgeSpec.speedKph ?? 50,
      layer: edgeSpec.layer ?? 0,
      bridge: edgeSpec.bridge ?? false,
      tunnel: edgeSpec.tunnel ?? false,
      ...(edgeSpec.name ? { name: edgeSpec.name } : {}),
    });
  }

  const incident = new Map<string, RoadEdge[]>();
  for (const edge of edges) {
    for (const nodeId of [edge.from, edge.to]) {
      const list = incident.get(nodeId);
      if (list) list.push(edge);
      else incident.set(nodeId, [edge]);
    }
  }

  const roundaboutNodes = new Set(spec.roundaboutNodes ?? []);
  const trafficLightNodes = new Set(spec.trafficLightNodes ?? []);
  const junctions: RoadJunction[] = [];
  const trafficLights: TrafficLight[] = [];
  for (const [nodeId, list] of incident) {
    const roundabout = roundaboutNodes.has(nodeId);
    if (list.length >= 3 || roundabout) {
      const signals = trafficLightNodes.has(nodeId);
      junctions.push({
        id: `j:${nodeId}`,
        nodeIds: [nodeId],
        kind: roundabout ? "roundabout" : "intersection",
        trafficLightIds: signals ? [`tl:${nodeId}`] : [],
      });
    }
    if (trafficLightNodes.has(nodeId)) {
      trafficLights.push({
        id: `tl:${nodeId}`,
        nodeId,
        controlledEdgeIds: list.map((edge) => edge.id).sort(),
      });
    }
  }
  junctions.sort((a, b) => a.id.localeCompare(b.id));
  trafficLights.sort((a, b) => a.id.localeCompare(b.id));

  const navNodes = [...nodes.values()].sort((a, b) => a.id.localeCompare(b.id));
  const navData: NavData = {
    nodes: navNodes.map((node) => ({ id: node.id, position: node.position })),
    links: edges.map((edge) => ({ from: edge.from, to: edge.to })),
  };

  const heightmap: HeightGrid = {
    bounds,
    columns: 2,
    rows: 2,
    samples: [height(0, 0), height(size, 0), height(0, size), height(size, size)],
  };

  const chunk: WorldChunk = {
    id: ROADS_FIXTURE_ID,
    bounds,
    lod: 0,
    terrain: { mesh: null, heightmap },
    roads: edges,
    buildings: [],
    props: [],
    landuse: [],
    water: [],
    navData,
  };

  const graphData: RoadGraphData = {
    nodes: navNodes,
    edges,
    junctions,
    trafficLights,
  };
  return { chunk, graphData };
}

function ringPoints(centerX: number, centerZ: number, radius: number, count: number): Vec2[] {
  return Array.from({ length: count }, (_, index) => {
    const angle = (index / count) * Math.PI * 2;
    return { x: centerX + Math.cos(angle) * radius, z: centerZ + Math.sin(angle) * radius };
  });
}

export interface RoadsFixture {
  readonly chunk: WorldChunk;
  readonly graphData: RoadGraphData;
  readonly height: (x: number, z: number) => number;
  readonly terrain: TerrainSampler;
  readonly sources: readonly GeoSource[];
  /** Coordinates of the lower road under the bridge deck, for assertions and demos. */
  readonly bridgeCrossing: Vec2;
}

function buildDemoEdges(): EdgeSpec[] {
  const ring = ringPoints(400, 180, 24, 8);
  const ringIds = ring.map((_, index) => `n:fixture/roundabout/${index}@0`);
  const edges: EdgeSpec[] = [];

  // East-west avenue, split at its two junctions.
  const avenue: (readonly [number, number][])[] = [
    [
      [0, 120],
      [120, 120],
    ],
    [
      [120, 120],
      [250, 120],
    ],
    [
      [250, 120],
      [400, 120],
    ],
    [
      [400, 120],
      [495, 120],
    ],
  ];
  const avenueIds = ["n:ave/0@0", "n:ave/1@0", "n:ave/2@0", "n:ave/3@0", "n:ave/4@0"];
  avenue.forEach((points, index) => {
    edges.push({
      id: `fixture/avenida/${index}`,
      from: avenueIds[index]!,
      to: avenueIds[index + 1]!,
      points,
      roadClass: "primary",
      lanes: 4,
      oneway: "both",
      speedKph: 50,
      name: "Avenida do Fixture",
    });
  });

  // North-south lower road under the bridge; the bridge node above it is separate.
  // The avenue junction reuses the avenue node id so both ways stay connected.
  const lowerIds = ["n:lower/0@0", "n:ave/2@0", "n:lower/2@0", "n:lower/3@0"];
  const lowerPoints: readonly (readonly [number, number])[][] = [
    [
      [250, 0],
      [250, 120],
    ],
    [
      [250, 120],
      [250, 330],
    ],
    [
      [250, 330],
      [250, 495],
    ],
  ];
  lowerPoints.forEach((points, index) => {
    edges.push({
      id: `fixture/lower/${index}`,
      from: lowerIds[index]!,
      to: lowerIds[index + 1]!,
      points,
      roadClass: "tertiary",
      lanes: 2,
      speedKph: 30,
      name: "Rua do Vale",
    });
  });

  // The bridge deck sits on layer 1 with its own node above the lower road. The
  // two layers cross at the same coordinate but never share a node id.
  edges.push(
    {
      id: "fixture/bridge/west-approach",
      from: "n:bridge/west-base@0",
      to: "n:bridge/west-deck@1",
      points: [
        [20, 330, 12],
        [70, 330, 21],
        [120, 330, 30],
      ],
      roadClass: "primary",
      lanes: 4,
      speedKph: 60,
      layer: 1,
      name: "Ponte do Fixture",
    },
    {
      id: "fixture/bridge/west",
      from: "n:bridge/west-deck@1",
      to: "n:bridge/mid@1",
      points: [
        [120, 330, 30],
        [185, 330, 30],
        [250, 330, 30],
      ],
      roadClass: "primary",
      lanes: 4,
      speedKph: 60,
      layer: 1,
      bridge: true,
      name: "Ponte do Fixture",
    },
    {
      id: "fixture/bridge/east",
      from: "n:bridge/mid@1",
      to: "n:bridge/east-deck@1",
      points: [
        [250, 330, 30],
        [315, 330, 30],
        [380, 330, 30],
      ],
      roadClass: "primary",
      lanes: 4,
      speedKph: 60,
      layer: 1,
      bridge: true,
      name: "Ponte do Fixture",
    },
    {
      id: "fixture/bridge/east-approach",
      from: "n:bridge/east-deck@1",
      to: "n:bridge/east-base@0",
      points: [
        [380, 330, 30],
        [430, 330, 21],
        [480, 330, 12],
      ],
      roadClass: "primary",
      lanes: 4,
      speedKph: 60,
      layer: 1,
      name: "Ponte do Fixture",
    },
    {
      id: "fixture/bridge/west-ground",
      from: "n:bridge/west-outer@0",
      to: "n:bridge/west-base@0",
      points: [
        [0, 330],
        [20, 330],
      ],
      roadClass: "primary",
      lanes: 4,
      speedKph: 40,
      name: "Ponte do Fixture",
    },
    {
      id: "fixture/bridge/east-ground",
      from: "n:bridge/east-base@0",
      to: "n:bridge/east-outer@0",
      points: [
        [480, 330],
        [495, 330],
      ],
      roadClass: "primary",
      lanes: 4,
      speedKph: 40,
      name: "Ponte do Fixture",
    },
  );

  // One-way ring: edge i runs from node i to node i+1.
  ring.forEach((point, index) => {
    const next = ring[(index + 1) % ring.length]!;
    edges.push({
      id: `fixture/roundabout/${index}`,
      from: ringIds[index]!,
      to: ringIds[(index + 1) % ring.length]!,
      points: [
        [point.x, point.z],
        [next.x, next.z],
      ],
      roadClass: "living_street",
      lanes: 2,
      oneway: "forward",
      speedKph: 20,
      name: "Rotunda do Fixture",
    });
  });
  // Approaches join the ring at four cardinal nodes. The northern arm reuses the
  // avenue node so the roundabout is reachable from the main road.
  const approaches: readonly (readonly [number, number, string])[] = [
    [400, 120, "n:ave/3@0"],
    [495, 180, "n:fixture/approach/1@0"],
    [400, 250, "n:fixture/approach/2@0"],
    [300, 180, "n:fixture/approach/3@0"],
  ];
  const ringIndices = [6, 0, 2, 4];
  approaches.forEach(([targetX, targetZ, nodeId], index) => {
    const ringIndex = ringIndices[index]!;
    const ringPoint = ring[ringIndex]!;
    edges.push({
      id: `fixture/roundabout/approach-${index}`,
      from: nodeId,
      to: ringIds[ringIndex]!,
      points: [
        [targetX, targetZ],
        [(targetX + ringPoint.x) / 2, (targetZ + ringPoint.z) / 2],
        [ringPoint.x, ringPoint.z],
      ],
      roadClass: "secondary",
      lanes: 2,
      speedKph: 40,
      name: "Avenida da Rotunda",
    });
  });

  // A one-way street travelling south (reverse of its node order).
  edges.push(
    {
      id: "fixture/beco/0",
      from: "n:beco/0@0",
      to: "n:beco/1@0",
      points: [
        [100, 495],
        [100, 300],
      ],
      roadClass: "residential",
      lanes: 2,
      oneway: "reverse",
      speedKph: 30,
      name: "Rua do Beco",
    },
    {
      id: "fixture/beco/1",
      from: "n:beco/1@0",
      to: "n:beco/2@0",
      points: [
        [100, 300],
        [100, 200],
      ],
      roadClass: "residential",
      lanes: 2,
      oneway: "reverse",
      speedKph: 30,
      name: "Rua do Beco",
    },
  );

  // Terrain-following diagonal street for the terrain demo.
  edges.push({
    id: "fixture/diagonal",
    from: "n:diagonal/0@0",
    to: "n:diagonal/1@0",
    points: [
      [0, 470],
      [120, 462],
      [260, 470],
      [380, 452],
      [495, 450],
    ],
    roadClass: "tertiary",
    lanes: 2,
    speedKph: 30,
    name: "Travessa do Miradouro",
  });

  // A tunnel is part of the graph but omitted from the visible mesh by default.
  edges.push({
    id: "fixture/tunnel",
    from: "n:tunnel/0@0",
    to: "n:tunnel/1@0",
    points: [
      [0, 60],
      [250, 60],
      [495, 60],
    ],
    roadClass: "secondary",
    lanes: 2,
    speedKph: 40,
    tunnel: true,
    name: "Túnel do Fixture",
  });

  return edges;
}

export function createRoadsFixture(): RoadsFixture {
  const edges = buildDemoEdges();
  const roundaboutNodes = Array.from(
    { length: 8 },
    (_, index) => `n:fixture/roundabout/${index}@0`,
  );
  const world = buildWorld(
    {
      edges,
      roundaboutNodes,
      trafficLightNodes: ["n:ave/2@0"],
    },
    roadsFixtureHeight,
  );
  return {
    ...world,
    height: roadsFixtureHeight,
    terrain: roadsFixtureTerrain,
    sources: [SOURCE],
    bridgeCrossing: { x: 250, z: 330 },
  };
}

/**
 * Minimal proof fixture: a road on layer 0 and a bridge on layer 1 cross at the
 * same XZ coordinate but have different, coincident node ids. The graph is split
 * into two components even though the meshes overlap in plan view.
 */
export function createLayerCrossingFixture() {
  const height = (x: number, z: number) => 20 + Math.sin(x / 40) * 0.5 + Math.cos(z / 60) * 0.5;
  const world = buildWorld(
    {
      boundsSize: 250,
      edges: [
        {
          id: "fixture/lower-road",
          from: "n:lower/west@0",
          to: "n:lower/mid@0",
          points: [
            [0, 125],
            [125, 125],
          ],
          roadClass: "tertiary",
          lanes: 2,
          speedKph: 30,
          name: "Rua de Baixo",
        },
        {
          id: "fixture/lower-road-east",
          from: "n:lower/mid@0",
          to: "n:lower/east@0",
          points: [
            [125, 125],
            [250, 125],
          ],
          roadClass: "tertiary",
          lanes: 2,
          speedKph: 30,
          name: "Rua de Baixo",
        },
        {
          id: "fixture/bridge/deck",
          from: "n:bridge/north@1",
          to: "n:bridge/mid@1",
          points: [
            [125, 0, 34],
            [125, 125, 34],
          ],
          roadClass: "primary",
          lanes: 4,
          speedKph: 60,
          layer: 1,
          bridge: true,
          name: "Ponte de Cima",
        },
        {
          id: "fixture/bridge/deck-south",
          from: "n:bridge/mid@1",
          to: "n:bridge/south@1",
          points: [
            [125, 125, 34],
            [125, 250, 34],
          ],
          roadClass: "primary",
          lanes: 4,
          speedKph: 60,
          layer: 1,
          bridge: true,
          name: "Ponte de Cima",
        },
      ],
    },
    height,
  );
  return {
    ...world,
    height,
    terrain: createFixtureTerrainSampler(height),
    crossing: { x: 125, z: 125 },
  };
}

/**
 * Long synthetic bridge and large one-way roundabout used to exercise the real
 * landmark validator before the OSM extract arrives. Names are marked synthetic so
 * they can never be mistaken for the real places in a report.
 */
export function createLandmarkFixture() {
  const height = (x: number, z: number) => 4 + Math.sin(x / 100) * 0.8 + Math.cos(z / 130) * 0.5;
  const edges: EdgeSpec[] = [];
  const segment = 500;
  const spans = 4;
  for (let index = 0; index < spans; index += 1) {
    edges.push({
      id: `fixture/abril/${index}`,
      from: `n:abril/${index}@1`,
      to: `n:abril/${index + 1}@1`,
      points: [
        [index * segment, 500, 30],
        [index * segment + segment / 2, 500, 30],
        [(index + 1) * segment, 500, 30],
      ],
      roadClass: "motorway",
      lanes: 4,
      speedKph: 80,
      layer: 1,
      bridge: true,
      name: "Ponte 25 de Abril (synthetic fixture)",
    });
  }
  edges.push(
    {
      id: "fixture/abril/ramp-west",
      from: "n:abril/ground-west@0",
      to: "n:abril/0@1",
      points: [
        [-200, 500, 4],
        [0, 500, 30],
      ],
      roadClass: "motorway",
      lanes: 4,
      speedKph: 60,
      layer: 1,
      name: "Ponte 25 de Abril access (synthetic fixture)",
    },
    {
      id: "fixture/abril/ramp-east",
      from: "n:abril/4@1",
      to: "n:abril/ground-east@0",
      points: [
        [spans * segment, 500, 30],
        [spans * segment + 200, 500, 4],
      ],
      roadClass: "motorway",
      lanes: 4,
      speedKph: 60,
      layer: 1,
      name: "Ponte 25 de Abril access (synthetic fixture)",
    },
  );

  const ring = ringPoints(1200, 1200, 55, 16);
  const ringIds = ring.map((_, index) => `n:marques/${index}@0`);
  ring.forEach((point, index) => {
    const next = ring[(index + 1) % ring.length]!;
    edges.push({
      id: `fixture/marques/${index}`,
      from: ringIds[index]!,
      to: ringIds[(index + 1) % ring.length]!,
      points: [
        [point.x, point.z],
        [next.x, next.z],
      ],
      roadClass: "primary",
      lanes: 4,
      oneway: "forward",
      speedKph: 30,
      name: "Praça do Marquês de Pombal (synthetic fixture)",
    });
  });
  for (let index = 0; index < 6; index += 1) {
    const ringIndex = (index * 2 + 2) % ring.length;
    const point = ring[ringIndex]!;
    const angle = (ringIndex / ring.length) * Math.PI * 2;
    edges.push({
      id: `fixture/marques/avenue-${index}`,
      from: `n:marques/avenue/${index}@0`,
      to: ringIds[ringIndex]!,
      points: [
        [point.x + Math.cos(angle) * 160, point.z + Math.sin(angle) * 160],
        [point.x + Math.cos(angle) * 60, point.z + Math.sin(angle) * 60],
        [point.x, point.z],
      ],
      roadClass: "primary",
      lanes: 4,
      speedKph: 40,
      name: "Avenida do Marquês (synthetic fixture)",
    });
  }

  const world = buildWorld(
    {
      boundsSize: 2400,
      edges,
      roundaboutNodes: ringIds,
    },
    height,
  );
  return { ...world, height, terrain: createFixtureTerrainSampler(height) };
}
