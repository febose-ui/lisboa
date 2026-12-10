import { chunkBounds, chunkIdAt } from "../contracts";
import type {
  ChunkStreamer,
  EventBus,
  RoadEdge,
  RoadGraph,
  RoadNode,
  WorldChunk,
} from "../contracts";

const bounds = chunkBounds(0, 0);
const west = { id: "stub:west", position: { x: 0, y: 0, z: 110 } };
const east = { id: "stub:east", position: { x: 250, y: 0, z: 110 } };

const demoRoad: RoadEdge = {
  id: "stub:road",
  from: west.id,
  to: east.id,
  points: [west.position, east.position],
  class: "residential",
  lanes: 2,
  oneway: "both",
  speedKph: 30,
  layer: 0,
  bridge: false,
  tunnel: false,
};

const demoChunk: WorldChunk = {
  id: "0,0",
  bounds,
  lod: 0,
  terrain: { mesh: null, heightmap: { bounds, columns: 2, rows: 2, samples: [0, 0, 0, 0] } },
  roads: [demoRoad],
  buildings: [],
  props: [],
  landuse: [],
  water: [],
  navData: { nodes: [], links: [] },
};

export function createRoadGraph(): RoadGraph {
  const nodes = new Map<string, RoadNode>([
    [west.id, west],
    [east.id, east],
  ]);

  return {
    nodes,
    edges: new Map([[demoRoad.id, demoRoad]]),
    junctions: new Map(),
    trafficLights: new Map(),
    outgoing: (id) => (nodes.has(id) ? [demoRoad] : []),
    nearestNode(point, maxDistance = Infinity) {
      const node = point.x <= 125 ? west : east;
      return Math.hypot(point.x - node.position.x, point.z - node.position.z) <= maxDistance
        ? node
        : undefined;
    },
  };
}

export function createChunkStreamer(events: EventBus): ChunkStreamer {
  const loaded = new Map<WorldChunk["id"], WorldChunk>();
  let disposed = false;

  function unload() {
    if (loaded.delete(demoChunk.id)) events.emit("chunk:unload", demoChunk);
  }

  return {
    loaded,
    async update(focus) {
      if (disposed) return;
      if (chunkIdAt(focus) === demoChunk.id) {
        if (loaded.has(demoChunk.id)) return;
        loaded.set(demoChunk.id, demoChunk);
        events.emit("chunk:load", demoChunk);
      } else {
        unload();
      }
    },
    getHeightAt(x, z) {
      return loaded.has(chunkIdAt({ x, z })) ? 0 : undefined;
    },
    raycastGround(origin, direction, maxDistance) {
      const length = Math.hypot(direction.x, direction.y, direction.z);
      if (direction.y === 0 || !Number.isFinite(length)) return undefined;
      const scale = -origin.y / direction.y;
      const distance = scale * length;
      if (distance < 0 || distance > maxDistance) return undefined;
      const position = {
        x: origin.x + direction.x * scale,
        y: 0,
        z: origin.z + direction.z * scale,
      };
      const chunkId = chunkIdAt(position);
      if (!loaded.has(chunkId)) return undefined;
      return { position, normal: { x: 0, y: 1, z: 0 }, distance, chunkId };
    },
    onLoad: (listener) => events.on("chunk:load", listener),
    onUnload: (listener) => events.on("chunk:unload", listener),
    dispose() {
      disposed = true;
      unload();
    },
  };
}
