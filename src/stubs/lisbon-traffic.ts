import { createTrafficWindow } from "../game/active-tiles";
import { createTrafficLod } from "../vehicles/traffic-lod";
import { Frustum, Matrix4, Vector3, type Camera, type Scene } from "three";
import {
  createTrafficSystem,
  mapTrafficJunctions,
  type SignalFace,
  type TrafficObstacle,
  type TrafficSystemOptions,
} from "../ai/traffic";
import { chunkIdAt } from "../contracts";
import type {
  ChunkStreamer,
  GameClock,
  RoadEdge,
  RoadGraph,
  RoadNode,
  TerrainSampler,
  Vec2,
  Vec3,
  VehicleState,
  WorldChunk,
} from "../contracts";
import {
  createVehicleVisual,
  syncVehicleVisual,
  type VehicleHandle,
  type VehicleSystemHandle,
  type VehicleVisual,
} from "../vehicles";
import { createRoadGraph } from "../world/roads";
import { districtAt } from "../world/districts";
import { lisbonRouteWeight, lisbonTrafficType, onBusRoute, riderFor } from "./lisbon-traffic-mix";

/** A change of speed this sudden, in m/s, is a crash and not the brakes. */
const CRASH_MPS = 2.2;
/** Slower than this, whoever drove into the player is to blame. */
const RAM_MPS = 3;
const RAM_AGAIN_SECONDS = 2;

interface Box {
  readonly state: VehicleState;
  readonly spec: { readonly halfExtents: Vec3 };
}

/** Whether two car bodies touch, give or take a hand's breadth. */
export function bodiesTouch(a: Box, b: Box, margin = 0.25) {
  if (Math.abs(a.state.position.y - b.state.position.y) > 2) return false;
  const dx = b.state.position.x - a.state.position.x;
  const dz = b.state.position.z - a.state.position.z;
  const turn = b.state.heading - a.state.heading;
  const c = Math.abs(Math.cos(turn));
  const s = Math.abs(Math.sin(turn));
  return [
    [a, b],
    [b, a],
  ].every(([own, other]) => {
    const sin = Math.sin(own!.state.heading);
    const cos = Math.cos(own!.state.heading);
    const { x, z } = own!.spec.halfExtents;
    const { x: ox, z: oz } = other!.spec.halfExtents;
    return (
      Math.abs(dx * cos - dz * sin) < x + ox * c + oz * s + margin &&
      Math.abs(dx * sin + dz * cos) < z + oz * c + ox * s + margin
    );
  });
}

/** Whether a car standing at a spot shows on screen, with nothing solid in between. */
export function createSightline(
  camera: Camera,
  obstacleProbe?: (origin: Vec3, direction: Vec3, distance: number) => number | undefined,
) {
  const frustum = new Frustum();
  const matrix = new Matrix4();
  const point = new Vector3();
  const ray = new Vector3();
  return ({ x, y, z }: Vec3): boolean => {
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(
      matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
    // Look at the roof: a car hidden up to its windows still pops into view.
    point.set(x, y + 1.4, z);
    if (frustum.planes.some((plane) => plane.distanceToPoint(point) < -3)) return false;
    ray.copy(point).sub(camera.position);
    const distance = ray.length();
    if (distance < 1) return true;
    return obstacleProbe?.(camera.position, ray.divideScalar(distance), distance - 1) === undefined;
  };
}

export function createLisbonTraffic(
  scene: Scene,
  streamer: ChunkStreamer,
  terrain: TerrainSampler,
  vehicles: VehicleSystemHandle,
  clock: GameClock,
  restrictedWays: ReadonlySet<string> = new Set(),
  laneDirections: ReadonlyMap<string, { forward: number; reverse: number }> = new Map(),
  signals: Readonly<Record<string, readonly Vec2[]>> = {},
  closedRoad = false,
  streetLight?: (p: Vec3) => number,
  density = () => 1,
  laneOpen?: TrafficSystemOptions["laneOpen"],
  seed?: number,
) {
  const lod = createTrafficLod(scene);
  window.addEventListener("pagehide", (event) => {
    if (!event.persisted) lod.dispose();
  });
  const visuals = new Map<string, VehicleVisual>();
  const released = new Set<string>();
  let dirty = true;
  let rammed: { kind: "ram" | "policeRam"; position: Vec3 } | undefined;
  let driven: { id: string; velocity: Vec3 } | undefined;
  let ramCooldown = 0;
  /** The player's car has just driven into one of ours. */
  function noticeRam(delta: number, current: VehicleHandle | undefined) {
    ramCooldown = Math.max(0, ramCooldown - delta);
    const before = driven?.id === current?.id ? driven?.velocity : undefined;
    const state = current?.state;
    driven = state?.driverId ? { id: state.id, velocity: state.velocity } : undefined;
    if (!current || !state?.driverId || !before || ramCooldown > 0) return;
    if (Math.hypot(before.x, before.z) < RAM_MPS) return;
    if (Math.hypot(before.x - state.velocity.x, before.z - state.velocity.z) < CRASH_MPS) return;
    for (const { id, type, position } of traffic.state.vehicles) {
      const other = vehicles.get(id);
      if (!other || !bodiesTouch(current, other)) continue;
      const x = position.x - state.position.x;
      const z = position.z - state.position.z;
      if (before.x * x + before.z * z <= 0) continue;
      rammed = { kind: type === "police" ? "policeRam" : "ram", position: state.position };
      ramCooldown = RAM_AGAIN_SECONDS;
      return;
    }
  }
  let watching: ((position: Vec3) => boolean) | undefined;
  let signalFaces = new Map<Vec2, SignalFace>();
  let crossingNodes: { position: Vec2; ids: readonly string[] }[] = [];
  let index = createRoadGraph({ nodes: [], edges: [], junctions: [], trafficLights: [] });
  streamer.onLoad(() => {
    dirty = true;
  });
  streamer.onUnload(() => {
    dirty = true;
  });
  let tiles: ReadonlySet<string> = new Set();
  /** Roads are cut where tiles meet; a cut beside a missing tile is no dead end. */
  function openEnd({ position: { x, z } }: RoadNode) {
    for (const dx of [-0.01, 0.01])
      for (const dz of [-0.01, 0.01])
        if (!tiles.has(chunkIdAt({ x: x + dx, z: z + dz }))) return true;
    return false;
  }
  const graph: RoadGraph = {
    get nodes() {
      return index.nodes;
    },
    get edges() {
      return index.edges;
    },
    get junctions() {
      return index.junctions;
    },
    get trafficLights() {
      return index.trafficLights;
    },
    nearestNode: (point, distance) => index.nearestNode(point, distance),
    outgoing: (id) => index.outgoing(id),
  };
  const traffic = createTrafficSystem({
    graph,
    seed,
    laneOpen,
    laneHeight: (x, z) => terrain.getHeightAt(x, z),
    openEnd,
    visible: (position) => watching?.(position) ?? false,
    launch(id, speedMps) {
      const vehicle = vehicles.get(id);
      vehicle?.reset(vehicle.state.position, vehicle.state.heading, speedMps);
    },
    clock,
    chooseType: (position, roll, edge) =>
      lisbonTrafficType(
        districtAt(position).id,
        clock.state.timeOfDay,
        roll,
        onBusRoute(edge?.name),
      ),
    routeWeight: (type, edge) => lisbonRouteWeight(type, edge.name),
    directionalLanes: (edge) => {
      const way = /^(?:ramp:)?(way\/\d+)/u.exec(edge.id)?.[1];
      return way ? laneDirections.get(way) : undefined;
    },
    config: {
      maxVehicles: 18,
      spawnsPerUpdate: 1,
      spawnClearanceM: 34,
      spawnRadiusM: 165,
      spawnIntervalSeconds: 0.3,
      signalTiming: { greenSeconds: 12, amberSeconds: 3, allRedSeconds: 4 },
    },
    vehicles: {
      get: (id) => vehicles.get(id),
      spawn(spawn) {
        const { position } = spawn;
        const y = terrain.getHeightAt(position.x, position.z) ?? position.y;
        const vehicle = vehicles.spawn({ ...spawn, position: { ...position, y } });
        const visual = createVehicleVisual(spawn.type, {
          castShadow: false,
          driver: true,
          appearanceId: spawn.id,
          ...riderFor(spawn.id, spawn.type, clock.state.timeOfDay),
        });
        lod.add(spawn.type, visual);
        visuals.set(spawn.id, visual);
        scene.add(visual.group);
        return vehicle;
      },
      despawn(id) {
        const visual = visuals.get(id);
        if (visual) {
          lod.remove(visual);
          scene.remove(visual.group);
          visual.dispose();
          visuals.delete(id);
        }
        return vehicles.despawn(id);
      },
    },
  });

  const activeTiles = createTrafficWindow();
  function rebuildGraph(chunks: Iterable<WorldChunk>) {
    const nodes = new Map<string, RoadNode>();
    const edges = new Map<string, RoadEdge>();
    const markers: Vec2[] = [];
    const active = new Set<string>();
    for (const chunk of chunks) {
      active.add(chunk.id);
      markers.push(...(signals[chunk.id] ?? []));
      for (const edge of chunk.roads) {
        const way = /^(?:ramp:)?(way\/\d+)/u.exec(edge.id)?.[1];
        const policeAccess = edge.class === "pedestrian";
        if (
          edge.bridge ||
          edge.id.startsWith("ramp:") ||
          (way && restrictedWays.has(way)) ||
          edge.tunnel ||
          (!edge.lanes && !policeAccess) ||
          edge.class === "path"
        )
          continue;
        const first = edge.points[0];
        const last = edge.points.at(-1);
        if (!first || !last) continue;
        const graphEdge = policeAccess
          ? { ...edge, oneway: "both" as const, speedKph: Math.max(10, edge.speedKph) }
          : edge;
        nodes.set(edge.from, { id: edge.from, position: first });
        nodes.set(edge.to, { id: edge.to, position: last });
        edges.set(edge.id, graphEdge);
      }
    }
    const mapped = mapTrafficJunctions(nodes, edges.values(), markers);
    index = createRoadGraph({
      nodes: [...nodes.values()],
      edges: [...edges.values()],
      junctions: mapped.junctions,
      trafficLights: mapped.lights,
    });
    tiles = active;
    signalFaces = mapped.faces;
    crossingNodes = [...mapped.controlled.entries()].map(([nodeId, ids]) => ({
      position: nodes.get(nodeId)!.position,
      ids,
    }));
    traffic.refreshSignals();
  }

  return {
    graph,
    dispatchPolice: closedRoad ? () => undefined : traffic.dispatchPolice,
    setPoliceOrder: traffic.setPoliceOrder,
    releasePolice: traffic.releasePolice,
    startle: traffic.startle,
    /** From now on cars appear and leave where the player does not see it. */
    watchFrom(...view: Parameters<typeof createSightline>) {
      watching = createSightline(...view);
    },
    /** The latest crash the player caused with a traffic car, once. */
    takeRam() {
      const latest = rammed;
      rammed = undefined;
      return latest;
    },
    alarm: traffic.alarm,
    step(
      delta: number,
      focus: Vec3,
      current?: VehicleHandle,
      hazards: readonly TrafficObstacle[] = [],
    ) {
      const chunks = activeTiles(streamer.loaded, focus, dirty);
      dirty = false;
      if (chunks) rebuildGraph(chunks);
      const district = districtAt(focus).id;
      traffic.setDensityMultiplier(
        density() *
          (closedRoad
            ? 0
            : district === "baixa" ||
                district === "cais-do-sodre" ||
                district === "avenida" ||
                district === "marques"
              ? 1.15
              : district === "alfama" || district === "monsanto" || district === "mouraria"
                ? 0.56
                : 0.86),
      );
      const parked: TrafficObstacle[] = [];
      for (const id of released) {
        const vehicle = vehicles.get(id);
        if (!vehicle || vehicle === current) continue;
        const state = vehicle.state;
        if (Math.hypot(state.position.x - focus.x, state.position.z - focus.z) > 160) continue;
        parked.push({
          position: state.position,
          velocity: state.velocity,
          kind: "parked",
          halfLength: vehicle.spec.halfExtents.z,
          halfWidth: vehicle.spec.halfExtents.x,
        });
      }
      noticeRam(delta, current);
      traffic.update(delta, focus, parked.length ? [...hazards, ...parked] : hazards);
      for (const id of released) {
        const vehicle = vehicles.get(id);
        if (!vehicle) continue;
        const { position, driverId } = vehicle.state;
        if (vehicle !== current) vehicle.step(delta);
        if (driverId || Math.hypot(position.x - focus.x, position.z - focus.z) < 280) continue;
        const visual = visuals.get(id);
        if (visual) {
          lod.remove(visual);
          scene.remove(visual.group);
          visual.dispose();
          visuals.delete(id);
        }
        vehicles.despawn(id);
        released.delete(id);
      }
    },
    signalFace(marker: Vec2) {
      const face = signalFaces.get(marker);
      return face && { yaw: face.yaw, aspect: traffic.aspect(face.id) };
    },
    signalStates() {
      return [...signalFaces].map(([position, { id, yaw }]) => ({
        position,
        id,
        yaw,
        aspect: traffic.aspect(id),
      }));
    },
    crossingOpen(point: Vec2) {
      let closest: (typeof crossingNodes)[number] | undefined;
      let distance = 15;
      for (const candidate of crossingNodes) {
        const next = Math.hypot(candidate.position.x - point.x, candidate.position.z - point.z);
        if (next >= distance) continue;
        closest = candidate;
        distance = next;
      }
      return !closest || closest.ids.every((id) => traffic.aspect(id) === "red");
    },
    claim(vehicle: VehicleHandle) {
      if (!traffic.release(vehicle.id)) return false;
      released.add(vehicle.id);
      const visual = visuals.get(vehicle.id);
      if (visual) lod.remove(visual);
      visual?.setBeacon?.(undefined);
      return true;
    },
    visual(id: string) {
      return visuals.get(id);
    },
    get snapshots() {
      return traffic.state.vehicles;
    },
    /** `lamps` is 0 by day and 1 after dusk. */
    draw(lamps: number, delta: number, focus: Vec3, current?: VehicleHandle) {
      const hazards = [];
      const positions = [];
      const boxes = [];
      for (const [id, visual] of visuals) {
        const vehicle = vehicles.get(id);
        if (!vehicle || vehicle === current) continue;
        syncVehicleVisual(visual, vehicle.pose);
        const { position, speedMps, integrity } = vehicle.state;
        lod.update(visual, visual.group.position.distanceToSquared(focus), lamps, integrity < 0.4);
        visual.setLights(lamps, false, streetLight?.(position));
        visual.setBeacon?.(traffic.hasPoliceOrder(id) ? clock.state.elapsedSeconds : undefined);
        visual.updateDamage(vehicle, delta);
        if (!released.has(id)) positions.push(position);
        if (Math.abs(speedMps) > 2) hazards.push(position);
        boxes.push({
          position,
          heading: vehicle.state.heading,
          speed: Math.abs(speedMps),
          halfLength: vehicle.spec.halfExtents.z,
          halfWidth: vehicle.spec.halfExtents.x,
        });
      }
      return { population: visuals.size, moving: hazards.length, hazards, positions, boxes };
    },
  };
}
