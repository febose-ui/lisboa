import {
  type BoundsXZ,
  type ClockState,
  type GameClock,
  type RoadClass,
  type RoadEdge,
  type RoadGraph,
  type RoadGraphData,
  type RoadJunction,
  type RoadNode,
  type TrafficLight,
  type TravelDirection,
  type Vec2,
  type Vec3,
  type Vehicle,
  type VehicleInputs,
  type VehicleState,
  type VehicleSystem,
  type VehicleType,
  type WeatherState,
} from "../../contracts";
import { TRAFFIC_VEHICLE_PROFILES } from "./model";

export type TrafficFixtureKind = "grid" | "cross" | "roundabout" | "straight";

const EMPTY_EDGES: readonly RoadEdge[] = Object.freeze([]);

interface EdgeOptions {
  readonly roadClass: RoadClass;
  readonly lanes: number;
  readonly oneway: TravelDirection;
  readonly speedKph: number;
}

/**
 * Minimal read-only RoadGraph index for fixtures and the demo. Runtime code receives
 * the real graph from the road worker; this adapter exists so tests do not import
 * another worker's internals.
 */
export function createFixtureRoadGraph(data: RoadGraphData): RoadGraph {
  const nodes = new Map<string, RoadNode>(data.nodes.map((node) => [node.id, node]));
  const edges = new Map<string, RoadEdge>(data.edges.map((edge) => [edge.id, edge]));
  const junctions = new Map<string, RoadJunction>(
    data.junctions.map((junction) => [junction.id, junction]),
  );
  const trafficLights = new Map<string, TrafficLight>(
    data.trafficLights.map((light) => [light.id, light]),
  );

  const outgoing = new Map<string, RoadEdge[]>();
  const append = (nodeId: string, edge: RoadEdge) => {
    const bucket = outgoing.get(nodeId);
    if (bucket) bucket.push(edge);
    else outgoing.set(nodeId, [edge]);
  };
  for (const edge of data.edges) {
    if (edge.oneway !== "reverse") append(edge.from, edge);
    if (edge.oneway !== "forward") append(edge.to, edge);
  }
  for (const bucket of outgoing.values()) {
    bucket.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }

  return {
    nodes,
    edges,
    junctions,
    trafficLights,
    outgoing: (nodeId) => outgoing.get(nodeId) ?? EMPTY_EDGES,
    nearestNode(point: Vec2, maxDistance = Number.POSITIVE_INFINITY) {
      let best: RoadNode | undefined;
      let bestDistance = maxDistance;
      for (const node of data.nodes) {
        const distance = Math.hypot(node.position.x - point.x, node.position.z - point.z);
        if (distance > bestDistance) continue;
        if (!best || distance < bestDistance || (distance === bestDistance && node.id < best.id)) {
          best = node;
          bestDistance = distance;
        }
      }
      return best;
    },
  };
}

function makeNode(id: string, x: number, z: number): RoadNode {
  return { id, position: { x, y: 0, z } };
}

function makeEdge(
  nodeById: ReadonlyMap<string, RoadNode>,
  id: string,
  from: string,
  to: string,
  options: EdgeOptions,
): RoadEdge {
  const start = nodeById.get(from);
  const end = nodeById.get(to);
  if (!start || !end) throw new Error(`Fixture edge ${id} references a missing node`);
  return {
    id,
    from,
    to,
    points: [start.position, end.position],
    class: options.roadClass,
    lanes: options.lanes,
    oneway: options.oneway,
    speedKph: options.speedKph,
    layer: 0,
    bridge: false,
    tunnel: false,
  };
}

const GRID_SIZE = 5;
const GRID_SPACING_M = 60;

/** Five-by-five street grid with a one-way pair and a signalised centre crossing. */
export function createGridGraphData(): RoadGraphData {
  const nodes: RoadNode[] = [];
  for (let row = 0; row < GRID_SIZE; row += 1) {
    for (let column = 0; column < GRID_SIZE; column += 1) {
      nodes.push(makeNode(`grid:${column}:${row}`, column * GRID_SPACING_M, row * GRID_SPACING_M));
    }
  }
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const edges: RoadEdge[] = [];

  for (let row = 0; row < GRID_SIZE; row += 1) {
    const options: EdgeOptions =
      row === 0
        ? { roadClass: "primary", lanes: 2, oneway: "forward", speedKph: 50 }
        : row <= 2
          ? { roadClass: "secondary", lanes: 4, oneway: "both", speedKph: 50 }
          : { roadClass: "residential", lanes: 2, oneway: "both", speedKph: 30 };
    for (let column = 0; column < GRID_SIZE - 1; column += 1) {
      edges.push(
        makeEdge(
          nodeById,
          `grid:h:${column}:${row}`,
          `grid:${column}:${row}`,
          `grid:${column + 1}:${row}`,
          options,
        ),
      );
    }
  }

  for (let column = 0; column < GRID_SIZE; column += 1) {
    const options: EdgeOptions =
      column === 4
        ? { roadClass: "residential", lanes: 2, oneway: "reverse", speedKph: 30 }
        : column === 1
          ? { roadClass: "secondary", lanes: 4, oneway: "both", speedKph: 50 }
          : { roadClass: "residential", lanes: 2, oneway: "both", speedKph: 30 };
    for (let row = 0; row < GRID_SIZE - 1; row += 1) {
      edges.push(
        makeEdge(
          nodeById,
          `grid:v:${column}:${row}`,
          `grid:${column}:${row}`,
          `grid:${column}:${row + 1}`,
          options,
        ),
      );
    }
  }

  const junctions: RoadJunction[] = [];
  for (let row = 1; row < GRID_SIZE - 1; row += 1) {
    for (let column = 1; column < GRID_SIZE - 1; column += 1) {
      const centre = column === 2 && row === 2;
      junctions.push({
        id: `grid:j:${column}:${row}`,
        nodeIds: [`grid:${column}:${row}`],
        kind: "intersection",
        trafficLightIds: centre ? ["tl:grid:ew", "tl:grid:ns"] : [],
      });
    }
  }

  const trafficLights: TrafficLight[] = [
    {
      id: "tl:grid:ew",
      nodeId: "grid:2:2",
      controlledEdgeIds: ["grid:h:1:2", "grid:h:2:2"],
    },
    {
      id: "tl:grid:ns",
      nodeId: "grid:2:2",
      controlledEdgeIds: ["grid:v:2:1", "grid:v:2:2"],
    },
  ];

  return { nodes, edges, junctions, trafficLights };
}

/** Four-arm cross with two alternating signal phases at the centre. */
export function createCrossGraphData(): RoadGraphData {
  const nodes = [
    makeNode("cross:c", 0, 0),
    makeNode("cross:n", 0, -40),
    makeNode("cross:s", 0, 40),
    makeNode("cross:e", 40, 0),
    makeNode("cross:w", -40, 0),
  ];
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const options: EdgeOptions = { roadClass: "secondary", lanes: 2, oneway: "both", speedKph: 50 };
  const edges = [
    makeEdge(nodeById, "cross:n", "cross:n", "cross:c", options),
    makeEdge(nodeById, "cross:s", "cross:s", "cross:c", options),
    makeEdge(nodeById, "cross:e", "cross:e", "cross:c", options),
    makeEdge(nodeById, "cross:w", "cross:w", "cross:c", options),
  ];
  const junctions: RoadJunction[] = [
    {
      id: "cross:j",
      nodeIds: ["cross:c"],
      kind: "intersection",
      trafficLightIds: ["tl:cross:ew", "tl:cross:ns"],
    },
  ];
  const trafficLights: TrafficLight[] = [
    {
      id: "tl:cross:ew",
      nodeId: "cross:c",
      controlledEdgeIds: ["cross:e", "cross:w"],
    },
    {
      id: "tl:cross:ns",
      nodeId: "cross:c",
      controlledEdgeIds: ["cross:n", "cross:s"],
    },
  ];
  return { nodes, edges, junctions, trafficLights };
}

/** Four-arm roundabout with a one-way ring. Every ring node is a roundabout junction. */
export function createRoundaboutGraphData(): RoadGraphData {
  const ringRadius = 20;
  const armRadius = 60;
  const ringPositions: readonly (readonly [number, number])[] = [
    [ringRadius, 0],
    [0, ringRadius],
    [-ringRadius, 0],
    [0, -ringRadius],
  ];
  const nodes: RoadNode[] = [];
  ringPositions.forEach(([x, z], index) => nodes.push(makeNode(`ra:r${index}`, x, z)));
  ringPositions.forEach(([x, z], index) => {
    const scale = armRadius / ringRadius;
    nodes.push(makeNode(`ra:a${index}`, x * scale, z * scale));
  });
  const nodeById = new Map(nodes.map((node) => [node.id, node]));

  const ringOptions: EdgeOptions = {
    roadClass: "secondary",
    lanes: 2,
    oneway: "forward",
    speedKph: 30,
  };
  // One-way arms keep the fixture's ring cars circulating instead of choosing an exit,
  // which makes the yielding test independent of a route draw.
  const armOptions: EdgeOptions = {
    roadClass: "residential",
    lanes: 2,
    oneway: "forward",
    speedKph: 30,
  };
  const edges: RoadEdge[] = [];
  for (let index = 0; index < 4; index += 1) {
    const next = (index + 1) % 4;
    edges.push(makeEdge(nodeById, `ra:ring:${index}`, `ra:r${index}`, `ra:r${next}`, ringOptions));
    edges.push(makeEdge(nodeById, `ra:arm:${index}`, `ra:a${index}`, `ra:r${index}`, armOptions));
  }

  const junctions: RoadJunction[] = ringPositions.map((_, index) => ({
    id: `ra:j:${index}`,
    nodeIds: [`ra:r${index}`],
    kind: "roundabout",
    trafficLightIds: [],
  }));

  return { nodes, edges, junctions, trafficLights: [] };
}

/** A single 400 m two-way street for following-gap measurements. */
export function createStraightGraphData(): RoadGraphData {
  const nodes = [makeNode("straight:a", 0, 0), makeNode("straight:b", 0, -400)];
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const edges = [
    makeEdge(nodeById, "straight:road", "straight:a", "straight:b", {
      roadClass: "secondary",
      lanes: 2,
      oneway: "both",
      speedKph: 50,
    }),
  ];
  return { nodes, edges, junctions: [], trafficLights: [] };
}

export function trafficGraphData(kind: TrafficFixtureKind): RoadGraphData {
  switch (kind) {
    case "grid":
      return createGridGraphData();
    case "cross":
      return createCrossGraphData();
    case "roundabout":
      return createRoundaboutGraphData();
    case "straight":
      return createStraightGraphData();
  }
}

export interface FixtureVehicleSystem extends VehicleSystem {
  /** Number of contract vehicle steps performed, for disposal and ownership tests. */
  readonly stepCount: number;
  readonly size: number;
}

const NEUTRAL_INPUTS: VehicleInputs = {
  throttle: 0,
  steering: 0,
  brake: 0,
  handbrake: false,
  horn: false,
};

/**
 * Simple deterministic kinematic vehicle used by tests and the demo. It honours the
 * contract steering sign (+1 turns right, decreasing heading), so traffic control
 * behaves the same way it would against the Rapier-backed system.
 */
export function createFixtureVehicleSystem(): FixtureVehicleSystem {
  const vehicles = new Map<string, Vehicle>();
  let stepCount = 0;

  function spawnVehicle(type: VehicleType, id: string, position: Vec3, heading: number): Vehicle {
    let state: VehicleState = {
      id,
      type,
      position: { x: position.x, y: position.y, z: position.z },
      heading,
      speedMps: 0,
      integrity: 1,
      velocity: { x: 0, y: 0, z: 0 },
      driverId: null,
    };
    let inputs: VehicleInputs = NEUTRAL_INPUTS;
    const profile = TRAFFIC_VEHICLE_PROFILES[type];
    const vehicle: Vehicle = {
      get state() {
        return state;
      },
      enter(actorId) {
        if (state.driverId !== null) return false;
        state = { ...state, driverId: actorId };
        return true;
      },
      exit(actorId) {
        if (state.driverId !== actorId) return undefined;
        state = { ...state, driverId: null };
        return {
          x: state.position.x + Math.cos(state.heading) * 2,
          y: state.position.y,
          z: state.position.z - Math.sin(state.heading) * 2,
        };
      },
      setInputs(next) {
        inputs = next;
      },
      step(deltaSeconds) {
        stepCount += 1;
        let speed =
          state.speedMps +
          inputs.throttle * profile.accelMps2 * deltaSeconds -
          inputs.brake * profile.brakeMps2 * deltaSeconds;
        if (inputs.handbrake) speed *= Math.exp(-6 * deltaSeconds);
        else if (inputs.throttle === 0 && inputs.brake === 0)
          speed *= Math.exp(-0.35 * deltaSeconds);
        speed = Math.max(0, speed);
        const steerAngle = inputs.steering * 0.55;
        const heading = state.heading - (speed / 2.6) * Math.tan(steerAngle) * deltaSeconds;
        const velocity = { x: -Math.sin(heading) * speed, y: 0, z: -Math.cos(heading) * speed };
        state = {
          ...state,
          speedMps: speed,
          heading,
          velocity,
          position: {
            x: state.position.x + velocity.x * deltaSeconds,
            y: state.position.y,
            z: state.position.z + velocity.z * deltaSeconds,
          },
        };
      },
    };
    vehicles.set(id, vehicle);
    return vehicle;
  }

  return {
    get stepCount() {
      return stepCount;
    },
    get size() {
      return vehicles.size;
    },
    spawn(options) {
      if (vehicles.has(options.id)) throw new Error(`Vehicle already exists: ${options.id}`);
      return spawnVehicle(options.type, options.id, options.position, options.heading);
    },
    get: (id) => vehicles.get(id),
    despawn: (id) => vehicles.delete(id),
  };
}

const CLEAR_WEATHER: WeatherState = {
  kind: "clear",
  cloudCover: 0.2,
  precipitation: 0,
  fog: 0,
};

export interface FixtureClockOptions {
  readonly hour?: number;
  readonly elapsedSeconds?: number;
  readonly weather?: WeatherState;
}

/** Contract clock used by tests and the demo; the caller decides when to tick it. */
export function createFixtureClock(options: FixtureClockOptions = {}): GameClock {
  let state: ClockState = {
    day: 1,
    timeOfDay: options.hour ?? 8,
    weather: options.weather ?? CLEAR_WEATHER,
    elapsedSeconds: options.elapsedSeconds ?? 0,
  };
  return {
    get state() {
      return state;
    },
    tick(deltaSeconds) {
      const delta = Number.isFinite(deltaSeconds) ? Math.max(0, deltaSeconds) : 0;
      state = {
        ...state,
        elapsedSeconds: state.elapsedSeconds + delta,
        timeOfDay: (state.timeOfDay + delta / 3600) % 24,
      };
      return state;
    },
    setTimeOfDay(hour) {
      state = { ...state, timeOfDay: ((hour % 24) + 24) % 24 };
    },
    setElapsedSeconds(seconds) {
      if (Number.isFinite(seconds)) state = { ...state, elapsedSeconds: Math.max(0, seconds) };
    },
    setWeather(weather) {
      state = { ...state, weather };
    },
  };
}

export interface TrafficFixture {
  readonly kind: TrafficFixtureKind;
  readonly data: RoadGraphData;
  readonly graph: RoadGraph;
  readonly vehicles: FixtureVehicleSystem;
  readonly clock: GameClock;
}

export function createTrafficFixture(
  kind: TrafficFixtureKind,
  options: FixtureClockOptions = {},
): TrafficFixture {
  const data = trafficGraphData(kind);
  return {
    kind,
    data,
    graph: createFixtureRoadGraph(data),
    vehicles: createFixtureVehicleSystem(),
    clock: createFixtureClock(options),
  };
}

/** Bounds of every graph node, for fitting demos and debugging. */
export function graphBounds(graph: RoadGraph): BoundsXZ {
  let minX = Number.POSITIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;
  for (const node of graph.nodes.values()) {
    minX = Math.min(minX, node.position.x);
    minZ = Math.min(minZ, node.position.z);
    maxX = Math.max(maxX, node.position.x);
    maxZ = Math.max(maxZ, node.position.z);
  }
  return { minX, minZ, maxX, maxZ };
}
