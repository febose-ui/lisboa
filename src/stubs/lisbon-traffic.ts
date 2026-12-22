import { cityModels } from "./lisbon-models";
import { contactShadows } from "./contact-shadows";
import {
  AdditiveBlending,
  Box3,
  BoxGeometry,
  Frustum,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Vector3,
  type Camera,
  type Scene,
} from "three";
import type { SignalControl } from "./lisbon-signal-control";
import {
  CLEAR_METRES,
  arcKey,
  createPursuit,
  createTrafficSystem,
  createWallIndex,
  findDeadEnds,
  type PursuitTarget,
  type TrafficObstacle,
  type WallIndex,
} from "../ai/traffic";
import type {
  ChunkStreamer,
  GameClock,
  RoadEdge,
  RoadGraph,
  RoadNode,
  TerrainSampler,
  Vec3,
  VehicleSpawn,
} from "../contracts";
import {
  SMOKE_INTEGRITY,
  createVehicleVisual,
  syncVehicleVisual,
  type VehicleHandle,
  type VehicleSystemHandle,
  type VehicleVisual,
} from "../vehicles";
import { createRoadGraph, roadProfile } from "../world/roads";
import { isRoadworksDeck } from "../world/terrain";

/** Tests spots against what the camera shows, including the walls in between. */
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
    return obstacleProbe?.(camera.position, ray.divideScalar(distance), distance - 1) === undefined;
  };
}

const beaconShape = new BoxGeometry(0.44, 0.13, 0.24);
/** Shared, so each side of every light bar flashes together. */
const beaconGlow = [0, 1].map(
  () =>
    new MeshBasicMaterial({
      color: 0x2f6bff,
      transparent: true,
      blending: AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    }),
);

/** The blue lamps of a patrol car on call, over the light bar it always has. */
export function createBeacons(car: Group): Group {
  const bar = new Group();
  bar.name = "Police beacons";
  const top = new Box3().setFromObject(car).max.y - car.position.y;
  for (const [side, glow] of beaconGlow.entries()) {
    const lamp = new Mesh(beaconShape, glow);
    lamp.position.set(side ? 0.31 : -0.31, top - 0.05, 0);
    bar.add(lamp);
  }
  return bar;
}

/** Metres from a point to the side of a car; zero inside it. */
export function distanceToCar(
  point: Vec3,
  car: {
    readonly position: Vec3;
    readonly heading: number;
    readonly halfExtents: { readonly x: number; readonly z: number };
  },
): number {
  const dx = point.x - car.position.x;
  const dz = point.z - car.position.z;
  const sin = Math.sin(car.heading);
  const cos = Math.cos(car.heading);
  const side = Math.max(0, Math.abs(dx * cos - dz * sin) - car.halfExtents.x);
  const along = Math.max(0, Math.abs(dx * sin + dz * cos) - car.halfExtents.z);
  return Math.abs(point.y - car.position.y) > 2.5 ? Infinity : Math.hypot(side, along);
}

/** A bus is much longer than it is wide, so one circle would not do. */
export function carObstacles(vehicle: VehicleHandle): TrafficObstacle[] {
  const { position, heading } = vehicle.state;
  const { x: halfWidth, z: halfLength } = vehicle.spec.halfExtents;
  const radiusM = Math.max(0.7, halfWidth) + 0.7;
  const reach = Math.max(0, halfLength + 0.3 - radiusM);
  const count = Math.ceil(reach / 2) * 2 + 1;
  return Array.from({ length: count }, (_, index) => {
    const along = count > 1 ? reach * ((2 * index) / (count - 1) - 1) : 0;
    return {
      position: {
        x: position.x + Math.sin(heading) * along,
        y: position.y,
        z: position.z + Math.cos(heading) * along,
      },
      radiusM,
    };
  });
}

/** Cars the player leaves behind stay on the street, up to this many. */
const KEEP_LEFT = 4;
const FORGET_LEFT_M = 240;

export function createLisbonTraffic(
  scene: Scene,
  streamer: ChunkStreamer,
  terrain: TerrainSampler,
  vehicles: VehicleSystemHandle,
  clock: GameClock,
  restrictedWays: ReadonlySet<string> = new Set(),
  laneDirections: ReadonlyMap<string, { forward: number; reverse: number }> = new Map(),
  mappedWidths: ReadonlyMap<string, number> = new Map(),
  signals?: Pick<SignalControl, "signalAt" | "setTime">,
  /** Whether the player can see this spot; cars then appear and leave out of sight. */
  sees?: (position: Vec3) => boolean,
  /** False when a wall stands between two points. */
  clearLine?: (from: Vec3, to: Vec3) => boolean,
  /** Trams and funicular cars on the street, read every traffic step. */
  transitObstacles?: () => readonly TrafficObstacle[],
) {
  const widthOf = (edge: RoadEdge) => {
    const way = /^(?:ramp:)?(way\/\d+)/u.exec(edge.id)?.[1];
    return roadProfile(edge, way ? mappedWidths.get(way) : undefined).width;
  };
  /** Half a car with its mirrors, and a hand's breadth to spare. */
  const CAR_ROOM = 1.2;
  /** Distance from each street's centreline to the nearest building. */
  const clearances = new Map<string, number>();
  const laneWidth = (edge: RoadEdge) => {
    const both = edge.oneway === "both";
    const share = widthOf(edge) / Math.max(both ? 2 : 1, edge.lanes);
    // How many lane widths the outermost lane sits from the centreline.
    const outermost = Math.max(both ? 0.5 : 0, edge.lanes / 2 - 0.5);
    const room = (clearances.get(edge.id) ?? CLEAR_METRES) - CAR_ROOM;
    return outermost > 0 && room < CLEAR_METRES - CAR_ROOM
      ? Math.min(share, Math.max(0, room) / outermost)
      : share;
  };
  const shadows = contactShadows(scene, 20);
  const finishes = [0x963831, 0x245478, 0xcfc1a6, 0x465159, 0xe2e1d7, 0x39685d, 0xcd873a];
  let nextFinish = 0;
  const visuals = new Map<string, VehicleVisual>();
  const beacons = new Map<string, Group>();
  /** Parked where the player got out, oldest first. */
  const left = new Map<string, VehicleHandle>();
  let obstacles: readonly TrafficObstacle[] = [];
  let dirty = true;
  let index = createRoadGraph({ nodes: [], edges: [], junctions: [], trafficLights: [] });
  streamer.onLoad(() => {
    dirty = true;
  });
  streamer.onUnload((chunk) => {
    for (const edge of chunk.roads) clearances.delete(edge.id);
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
  let deadEnds: ReadonlySet<string> = new Set();
  /** Puts cars on the street and draws them, for traffic and police alike. */
  const street = {
    get: (id: string) => vehicles.get(id),
    spawn(spawn: VehicleSpawn) {
      const { position } = spawn;
      const ground = terrain.getHeightAt(position.x, position.z) ?? position.y;
      const y = Math.max(ground, position.y);
      const vehicle = vehicles.spawn({ ...spawn, position: { ...position, y } });
      const visual = createVehicleVisual(spawn.type, {
        castShadow: !!cityModels.crowd,
        receiveShadow: true,
        paintColor:
          spawn.type === "hatchback" ? finishes[nextFinish++ % finishes.length] : undefined,
      });
      visuals.set(spawn.id, visual);
      scene.add(visual.group);
      return vehicle;
    },
    despawn(id: string) {
      const visual = visuals.get(id);
      if (visual) {
        stowBeacons(id);
        scene.remove(visual.group);
        visual.dispose();
        visuals.delete(id);
      }
      return vehicles.despawn(id);
    },
  };
  function stowBeacons(id: string) {
    beacons.get(id)?.removeFromParent();
    beacons.delete(id);
  }
  const pursuit = createPursuit({
    graph,
    vehicles: {
      ...street,
      spawn(spawn) {
        const vehicle = street.spawn(spawn);
        const { group } = visuals.get(spawn.id)!;
        const lights = createBeacons(group);
        beacons.set(spawn.id, lights);
        group.add(lights);
        return vehicle;
      },
    },
    ...(sees ? { visible: sees } : {}),
    ...(clearLine ? { clearLine } : {}),
  });
  const traffic = createTrafficSystem({
    graph,
    avoid: (edge, direction) => deadEnds.has(arcKey(edge, direction)),
    clock,
    directionalLanes: (edge) => {
      const way = /^(?:ramp:)?(way\/\d+)/u.exec(edge.id)?.[1];
      return way ? laneDirections.get(way) : undefined;
    },
    obstacles: () => obstacles,
    ...(sees ? { visible: sees } : {}),
    ...(signals ? { signalAt: signals.signalAt } : {}),
    // Old streets are narrower than two standard lanes; keep cars off the walls.
    laneWidth,
    config: {
      maxVehicles: 10,
      spawnsPerUpdate: 1,
      // Without a view to check, keep new cars far enough off not to be noticed.
      spawnClearanceM: sees ? 30 : 90,
      spawnRadiusM: 150,
      stuckSeconds: 14,
    },
    vehicles: street,
  });

  function rebuildGraph() {
    const nodes = new Map<string, RoadNode>();
    const edges = new Map<string, RoadEdge>();
    for (const chunk of streamer.loaded.values()) {
      let walls: WallIndex | undefined;
      for (const edge of chunk.roads) {
        const way = /^(?:ramp:)?(way\/\d+)/u.exec(edge.id)?.[1];
        if (
          edge.bridge ||
          edge.id.startsWith("ramp:") ||
          (way && restrictedWays.has(way)) ||
          edge.tunnel ||
          !edge.lanes ||
          edge.class === "path" ||
          edge.class === "pedestrian" ||
          widthOf(edge) < 3.2
        )
          continue;
        let clearance = clearances.get(edge.id);
        if (clearance === undefined) {
          walls ??= createWallIndex(chunk.buildings.map(({ footprint }) => footprint.outer));
          clearance = walls.clearance(edge);
          clearances.set(edge.id, clearance);
        }
        if (clearance < CAR_ROOM) continue;
        const first = edge.points[0];
        const last = edge.points.at(-1);
        if (!first || !last) continue;
        // Normal ground roads follow the terrain; roadworks decks keep their graded deck height.
        const points = isRoadworksDeck(edge)
          ? edge.points
          : edge.points.map((point) => ({
              ...point,
              y: terrain.getHeightAt(point.x, point.z) ?? point.y,
            }));
        nodes.set(edge.from, { id: edge.from, position: points[0]! });
        nodes.set(edge.to, { id: edge.to, position: points.at(-1)! });
        edges.set(edge.id, points === edge.points ? edge : { ...edge, points });
      }
    }
    index = createRoadGraph({
      nodes: [...nodes.values()],
      edges: [...edges.values()],
      junctions: [],
      trafficLights: [],
    });
    deadEnds = findDeadEnds(edges.values());
    dirty = false;
  }

  return {
    /** Every car's route and what it is waiting for, for the browser checks. */
    get state() {
      return traffic.state;
    },
    /** Patrol cars after the player, and how the chase stands. */
    get pursuit() {
      return pursuit.state;
    },
    /** The closest car whose side is within reach of a spot. */
    near(point: Vec3, reach: number) {
      let best: { vehicle: VehicleHandle; distance: number } | undefined;
      for (const id of visuals.keys()) {
        const vehicle = vehicles.get(id);
        if (!vehicle) continue;
        const { position, heading } = vehicle.state;
        const { halfExtents } = vehicle.spec;
        const distance = distanceToCar(point, { position, heading, halfExtents });
        if (distance <= reach && (!best || distance < best.distance)) best = { vehicle, distance };
      }
      return best;
    },
    /** Gives a car to the player: from now on the caller steps and draws it. */
    take(id: string) {
      const vehicle = vehicles.get(id);
      const visual = visuals.get(id);
      if (!vehicle || !visual) return undefined;
      const occupied = !left.delete(id);
      if (occupied && !traffic.release(id) && !pursuit.release(id)) return undefined;
      stowBeacons(id);
      visuals.delete(id);
      return { vehicle, visual, occupied };
    },
    /** Takes over a car the player has left for another. */
    leave(vehicle: VehicleHandle, visual: VehicleVisual) {
      const { id } = vehicle.state;
      visual.setDriver(false);
      visuals.set(id, visual);
      left.set(id, vehicle);
    },
    /**
     * `blocking` is whatever cars must stop for: the player, their car and people on foot.
     * With a `chase`, that many patrol cars come for its target.
     */
    step(
      delta: number,
      focus: Vec3,
      blocking: readonly TrafficObstacle[] = [],
      chase?: { readonly target: PursuitTarget; readonly units: number },
    ) {
      const parked = [...left.values()].flatMap(carObstacles);
      const police = pursuit.state.units.map(({ position }) => ({ position, radiusM: 1.6 }));
      const transit = transitObstacles?.() ?? [];
      obstacles =
        parked.length || police.length || transit.length
          ? [...blocking, ...parked, ...police, ...transit]
          : blocking;
      if (dirty) rebuildGraph();
      signals?.setTime(clock.state.elapsedSeconds);
      traffic.update(delta, focus);
      if (chase || police.length) {
        // On foot the player's own car is in the way too; at the wheel it is the target.
        const around = blocking.filter(
          ({ position, person }) =>
            person ||
            (chase?.target.onFoot &&
              Math.hypot(
                position.x - chase.target.position.x,
                position.z - chase.target.position.z,
              ) > 0.5),
        );
        for (const { position } of traffic.state.vehicles) around.push({ position, radiusM: 1.3 });
        pursuit.update(delta, chase?.target, chase?.units ?? 0, [...around, ...parked]);
      }
      let surplus = left.size - KEEP_LEFT;
      for (const [id, vehicle] of left) {
        const { position } = vehicle.state;
        vehicle.setGroundLoaded(terrain.getHeightAt(position.x, position.z) !== undefined);
        vehicle.setInputs({ throttle: 0, steering: 0, brake: 1, handbrake: true, horn: false });
        vehicle.step(delta);
        const away = Math.hypot(position.x - focus.x, position.z - focus.z);
        if ((surplus-- > 0 || away > FORGET_LEFT_M) && !sees?.(position)) {
          left.delete(id);
          street.despawn(id);
        }
      }
    },
    /** `lamps` is 0 by day and 1 after dusk. */
    draw(lamps = 0) {
      shadows.clear();
      const hazards = [];
      const cars = [];
      const damaged: VehicleHandle[] = [];
      const { vehicles: driven } = traffic.state;
      const yielding = new Set(
        driven.filter((car) => car.waitReason === "person").map((car) => car.id),
      );
      const beat = Math.floor(performance.now() / 140) % 4;
      beaconGlow[0]!.opacity = beat === 0 ? 1 : 0.06;
      beaconGlow[1]!.opacity = beat === 2 ? 1 : 0.06;
      for (const [id, visual] of visuals) {
        const vehicle = vehicles.get(id);
        if (!vehicle) continue;
        syncVehicleVisual(visual, vehicle.pose);
        visual.setDamage(vehicle.dents, vehicle.state.integrity);
        if (vehicle.state.integrity < SMOKE_INTEGRITY) damaged.push(vehicle);
        const parked = left.has(id);
        visual.setLights(parked ? 0 : lamps, !parked && vehicle.braking);
        const { position, speedMps, heading } = vehicle.state;
        const { halfExtents } = vehicle.spec;
        shadows.add(position, halfExtents.x + 0.77, halfExtents.z * 1.75, heading);
        cars.push({ position, heading, halfExtents });
        // Nobody needs to run from a car that is already braking for them.
        if (Math.abs(speedMps) > 2 && !yielding.has(id)) hazards.push(position);
      }
      shadows.flush();
      return { population: driven.length, moving: hazards.length, hazards, cars, damaged };
    },
  };
}
