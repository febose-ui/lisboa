import type { Scene } from "three";
import { createTrafficSystem } from "../ai/traffic";
import type {
  ChunkStreamer,
  GameClock,
  RoadEdge,
  RoadGraph,
  RoadNode,
  TerrainSampler,
  Vec3,
} from "../contracts";
import {
  createVehicleVisual,
  syncVehicleVisual,
  type VehicleHandle,
  type VehicleSystemHandle,
  type VehicleVisual,
} from "../vehicles";
import { createRoadGraph } from "../world/roads";

export function createLisbonTraffic(
  scene: Scene,
  streamer: ChunkStreamer,
  terrain: TerrainSampler,
  vehicles: VehicleSystemHandle,
  clock: GameClock,
  restrictedWays: ReadonlySet<string> = new Set(),
  laneDirections: ReadonlyMap<string, { forward: number; reverse: number }> = new Map(),
) {
  const visuals = new Map<string, VehicleVisual>();
  const released = new Set<string>();
  let dirty = true;
  let index = createRoadGraph({ nodes: [], edges: [], junctions: [], trafficLights: [] });
  streamer.onLoad(() => {
    dirty = true;
  });
  streamer.onUnload(() => {
    dirty = true;
  });
  const graph: RoadGraph = {
    get nodes() {
      return index.nodes;
    },
    get edges() {
      return index.edges;
    },
    junctions: index.junctions,
    trafficLights: index.trafficLights,
    nearestNode: (point, distance) => index.nearestNode(point, distance),
    outgoing: (id) => index.outgoing(id),
  };
  const traffic = createTrafficSystem({
    graph,
    clock,
    directionalLanes: (edge) => {
      const way = /^(?:ramp:)?(way\/\d+)/u.exec(edge.id)?.[1];
      return way ? laneDirections.get(way) : undefined;
    },
    config: { maxVehicles: 10, spawnsPerUpdate: 1, spawnClearanceM: 30, spawnRadiusM: 150 },
    vehicles: {
      get: (id) => vehicles.get(id),
      spawn(spawn) {
        const { position } = spawn;
        const y = terrain.getHeightAt(position.x, position.z) ?? position.y;
        const vehicle = vehicles.spawn({ ...spawn, position: { ...position, y } });
        const visual = createVehicleVisual(spawn.type, { castShadow: false });
        visuals.set(spawn.id, visual);
        scene.add(visual.group);
        return vehicle;
      },
      despawn(id) {
        const visual = visuals.get(id);
        if (visual) {
          scene.remove(visual.group);
          visual.dispose();
          visuals.delete(id);
        }
        return vehicles.despawn(id);
      },
    },
  });

  function rebuildGraph() {
    const nodes = new Map<string, RoadNode>();
    const edges = new Map<string, RoadEdge>();
    for (const chunk of streamer.loaded.values()) {
      for (const edge of chunk.roads) {
        const way = /^(?:ramp:)?(way\/\d+)/u.exec(edge.id)?.[1];
        if (
          edge.bridge ||
          edge.id.startsWith("ramp:") ||
          (way && restrictedWays.has(way)) ||
          edge.tunnel ||
          !edge.lanes ||
          edge.class === "path" ||
          edge.class === "pedestrian"
        )
          continue;
        const first = edge.points[0];
        const last = edge.points.at(-1);
        if (!first || !last) continue;
        nodes.set(edge.from, { id: edge.from, position: first });
        nodes.set(edge.to, { id: edge.to, position: last });
        edges.set(edge.id, edge);
      }
    }
    index = createRoadGraph({
      nodes: [...nodes.values()],
      edges: [...edges.values()],
      junctions: [],
      trafficLights: [],
    });
    dirty = false;
  }

  return {
    step(delta: number, focus: Vec3, current?: VehicleHandle) {
      if (dirty) rebuildGraph();
      traffic.update(delta, focus);
      for (const id of released) {
        const vehicle = vehicles.get(id);
        if (!vehicle) continue;
        const { position, driverId } = vehicle.state;
        if (vehicle !== current) vehicle.step(delta);
        if (driverId || Math.hypot(position.x - focus.x, position.z - focus.z) < 280) continue;
        const visual = visuals.get(id);
        if (visual) {
          scene.remove(visual.group);
          visual.dispose();
          visuals.delete(id);
        }
        vehicles.despawn(id);
        released.delete(id);
      }
    },
    claim(vehicle: VehicleHandle) {
      if (!traffic.release(vehicle.id)) return false;
      released.add(vehicle.id);
      return true;
    },
    visual(id: string) {
      return visuals.get(id);
    },
    get snapshots() {
      return traffic.state.vehicles;
    },
    /** `lamps` is 0 by day and 1 after dusk. */
    draw(lamps: number, delta: number, current?: VehicleHandle) {
      const hazards = [];
      const positions = [];
      for (const [id, visual] of visuals) {
        const vehicle = vehicles.get(id);
        if (!vehicle || vehicle === current) continue;
        syncVehicleVisual(visual, vehicle.pose);
        visual.setLights(lamps);
        visual.updateDamage(vehicle, delta);
        const { position, speedMps } = vehicle.state;
        if (!released.has(id)) positions.push(position);
        if (Math.abs(speedMps) > 2) hazards.push(position);
      }
      return { population: visuals.size, moving: hazards.length, hazards, positions };
    },
  };
}
