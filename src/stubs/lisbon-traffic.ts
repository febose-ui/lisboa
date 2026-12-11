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

  /** The nearest traffic vehicle within `radius` that is slow enough to take. */
  function nearest(p: Vec3, radius: number) {
    let best: { id: string; distance: number } | undefined;
    for (const id of visuals.keys()) {
      const vehicle = vehicles.get(id);
      if (!vehicle || vehicle.state.driverId !== null) continue;
      const { position, speedMps } = vehicle.state;
      if (Math.abs(speedMps) > 4) continue;
      const distance = Math.hypot(position.x - p.x, position.z - p.z);
      if (distance <= radius && (!best || distance < best.distance)) best = { id, distance };
    }
    return best && vehicles.get(best.id);
  }

  return {
    nearest,
    /**
     * Hands a traffic vehicle and its visual to the caller (the player is
     * stealing it): traffic stops driving it and will not despawn it.
     */
    steal(id: string): { vehicle: VehicleHandle; visual: VehicleVisual } | undefined {
      const vehicle = vehicles.get(id);
      const visual = visuals.get(id);
      if (!vehicle || !visual || !traffic.release(id)) return undefined;
      visuals.delete(id);
      return { vehicle, visual };
    },
    step(delta: number, focus: Vec3) {
      if (dirty) rebuildGraph();
      traffic.update(delta, focus);
    },
    /** `lamps` is 0 by day and 1 after dusk. */
    draw(lamps = 0) {
      const hazards = [];
      const positions = [];
      for (const [id, visual] of visuals) {
        const vehicle = vehicles.get(id);
        if (!vehicle) continue;
        syncVehicleVisual(visual, vehicle.pose);
        visual.setLights(lamps);
        const { position, speedMps } = vehicle.state;
        positions.push(position);
        if (Math.abs(speedMps) > 2) hazards.push(position);
      }
      return { population: visuals.size, moving: hazards.length, hazards, positions };
    },
  };
}
