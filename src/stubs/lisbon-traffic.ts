import { createTrafficWindow } from "../game/active-tiles";
import { createTrafficLod } from "../vehicles/traffic-lod";
import type { Scene } from "three";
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
