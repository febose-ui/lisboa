import { crowdContacts } from "./lisbon-contact-shadows";
import { createBelemLife } from "./lisbon-belem-life";
import { weatherFootfall } from "../game/forecast";
import { createUmbrellas } from "./lisbon-umbrellas";
import { Frustum, Matrix4, Sphere, type Camera, type Scene } from "three";
import { walkNetwork } from "./lisbon-walk-network";
import { openGround, openPaths, pathExits } from "./lisbon-people-paths";
import { createTramPassengers } from "./lisbon-passengers";
import { loadPracaPaving } from "./lisbon-plaza";
import { createPracaHost, type PracaLifeHost } from "./lisbon-praca";
import type { PracaHazard } from "./lisbon-praca-life";
import { createFlock, createFlockMesh, type BirdThreat } from "./lisbon-birds";
import { createPracaProps, type ParkedCar, type StaticColliderHost } from "./lisbon-praca-props";
import { vehicleSpec } from "../vehicles/specs";
import { districtAt } from "../world/districts";
import { pedestrianDemand } from "./lisbon-rhythm";
import { createBuskers } from "./lisbon-buskers";
import { vehicleHitSpeed } from "../game/vehicle-hit";
import type { VehicleHandle } from "../vehicles";
import {
  createPedestrianBatch,
  createPedestrianSystem,
  type PedestrianSimulation,
} from "../ai/peds";
import type { PedestrianExit, PedestrianObstacle } from "../ai/peds/system";
import type { ChunkId, ChunkStreamer, GameClock, TerrainSampler, Vec2, Vec3 } from "../contracts";

/** Beyond this nobody notices a person come or go. */
const UNNOTICED_M = 130;

function seedOf(id: string) {
  let hash = 2166136261;
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 16777619);
  return hash >>> 0;
}

/** Rail cars reach people well before their bumper does: this much track is kept clear. */
function trackAhead(speed: number) {
  return speed > 0.4 ? 1 + speed * 0.6 + (speed * speed) / 3 : 0;
}

export function createLisbonCrowd(
  scene: Scene,
  streamer: ChunkStreamer,
  terrain: TerrainSampler,
  clock: GameClock,
  widths: ReadonlyMap<string, number> = new Map(),
  square: {
    physics?: StaticColliderHost;
    water?: (x: number, z: number) => boolean | undefined;
    waterLevel?: () => number;
    /** Fraction of the Praça crowd to simulate. */
    crowdScale?: number;
    shadowRange?: () => number;
  } = {},
) {
  const crowds = new Map<ChunkId, PedestrianSimulation>();
  const promenadeExtra = 22;
  const capacityPerTile = 56;
  const maxTiles = 6;
  const passengers = createTramPassengers();
  const reserved = new Map<PedestrianSimulation, number>();
  let nextPedestrianId = 0;
  let canCross: ((point: Vec3) => boolean) | undefined;
  let movingHazards: readonly Vec3[] = [];
  const clear = openGround(streamer.loaded, square.water);
  const joins = new Map<string, Map<string, PedestrianExit>>();
  const view = new Frustum();
  const viewProjection = new Matrix4();
  const figure = new Sphere(undefined, 2.5);
  let eye: Vec3 | undefined;

  /** People join and leave the street only where the player cannot see it happen. */
  function unnoticed({ x, y, z }: Vec3, focus: Vec3) {
    const from = eye ?? focus;
    const distance = Math.hypot(x - from.x, z - from.z);
    if (distance > UNNOTICED_M) return true;
    if (!eye || distance < 32) return false;
    figure.center.set(x, y + 0.9, z);
    return !view.intersectsSphere(figure);
  }

  /** Joins the paths of neighbouring tiles, so that people walk on over the line. */
  function joinTiles() {
    for (const key of joins.keys()) {
      const [from, to] = key.split("|") as [ChunkId, ChunkId];
      if (!crowds.has(from) || !crowds.has(to)) joins.delete(key);
    }
    for (const [id, crowd] of crowds) {
      const exits = new Map<string, PedestrianExit>();
      for (const [other, neighbour] of crowds) {
        if (other === id) continue;
        const key = `${id}|${other}`;
        let join = joins.get(key);
        if (!join || join.values().next().value?.to !== neighbour) {
          join = pathExits(crowd, neighbour, clear);
          joins.set(key, join);
        }
        for (const [node, exit] of join) exits.set(node, exit);
      }
      crowd.setExits(exits);
    }
  }

  function demand(point: Vec2) {
    return Math.round(
      pedestrianDemand(districtAt(point).id, clock.state.timeOfDay) *
        weatherFootfall(clock.state.weather) *
        (square.crowdScale ?? 1),
    );
  }
  const buskers = createBuskers(scene, streamer, terrain, clock);
  const belem = createBelemLife(scene, streamer, terrain, clock, widths, square);
  // Gulls that follow the player along the whole river front, not only the
  // Praça: they circle over water near the focus and are recalled when left
  // behind (R7 C9).
  let gullFocus: Vec2 = { x: 0, z: 0 };
  const riverGulls = createFlock({
    count: 12,
    soar: 13,
    seed: 0x7a90,
    height: (x, z) => Math.max(square.waterLevel?.() ?? 0, terrain.getHeightAt(x, z) ?? 0),
    spot: (random) => {
      for (let tries = 0; tries < 14; tries++) {
        const angle = random() * Math.PI * 2;
        const reach = 50 + random() * 230;
        const x = gullFocus.x + Math.sin(angle) * reach;
        const z = gullFocus.z + Math.cos(angle) * reach;
        if (square.water?.(x, z)) return { x, z };
      }
      return undefined;
    },
  });
  const riverGullMesh = createFlockMesh(scene, "gull", 12);
  let nextGullRecall = 0;
  let praca: PracaLifeHost | undefined;
  let parkedSource: readonly ParkedCar[] = [];
  let parkedBoxes: PedestrianObstacle[] = [];
  void loadPracaPaving(new URL(`${import.meta.env.BASE_URL}lisbon/manifest.json`, location.href))
    .then((plaza) => {
      if (!plaza) return;
      const props = createPracaProps(scene, streamer, terrain, { plaza: () => plaza, ...square });
      praca = createPracaHost(scene, streamer, terrain, plaza, props, () => square.crowdScale ?? 1);
    })
    .catch(() => undefined);
  const capacity = capacityPerTile * maxTiles + 150;
  const umbrellas = createUmbrellas(capacity);
  scene.add(umbrellas.object);
  const batch = createPedestrianBatch(
    {
      *agents() {
        for (const crowd of crowds.values()) yield* crowd.figures();
        if (praca?.life) yield* praca.life.agents();
        yield* belem.agents();
      },
    },
    {
      capacity,
      cullDistance: 205,
      receiveShadow: true,
      shadowRange: square.shadowRange,
      holdUmbrella: umbrellas.hold,
    },
  );
  batch.object3D.name = "Lisbon pedestrians";
  scene.add(batch.object3D);
  const contacts = crowdContacts(batch.object3D);
  let nextRefresh = 0;
  let nextDemand = 0;
  const empty = new Set<ChunkId>();
  streamer.onUnload(({ id }) => {
    const crowd = crowds.get(id);
    if (crowd) reserved.delete(crowd);
    crowds.delete(id);
    empty.delete(id);
  });
  return {
    /** Open ground, outside every wall and off the water. */
    clear,
    /** Rebuild pedestrian routes on the first frame at the destination.
     * Waiting for the regular timer can defer this past the travel fade. */
    refreshAtLanding() {
      nextRefresh = 0;
      nextDemand = 0;
    },
    get umbrellaCount() {
      return umbrellas.object.count;
    },
    streetDemand(point: Vec2) {
      return demand(point) / 20;
    },
    *agents() {
      for (const crowd of crowds.values()) yield* crowd.agents();
      if (praca?.life) yield* praca.life.agents();
      yield* belem.agents();
    },
    /** Where everyone on foot stands, for the trams to look out for. */
    *people(): Generator<Vec3> {
      for (const crowd of crowds.values())
        for (const { state } of crowd.agents()) if (state.activity !== "ride") yield state.position;
    },
    /** River gulls following the player along the Tagus, for QA. */
    get riverGulls() {
      return riverGulls.birds.length;
    },
    /** Street musicians in Alfama, Baixa, Chiado and Bairro Alto (R7 C9). */
    buskers,
    belem,
    /** The Praça do Comércio square life and birds, for QA. */
    get praca() {
      return praca;
    },
    *crossers() {
      for (const crowd of crowds.values()) yield* crowd.crossers();
    },
    get passengers() {
      return passengers.state;
    },
    /** Crowd tiles, their population and tiles without a walk network, for QA. */
    get tiles() {
      return {
        active: [...crowds].map(([id, crowd]) => ({ id, population: crowd.population })),
        empty: [...empty],
      };
    },
    checkVehicleHit(vehicle: VehicleHandle) {
      const state = vehicle.state;
      if (Math.abs(state.speedMps) < 4.5) return undefined;
      for (const crowd of crowds.values()) {
        for (const { state: person } of crowd.agents()) {
          if (person.activity === "ride" || person.activity === "stumble") continue;
          if (
            vehicleHitSpeed(
              person.position,
              state,
              vehicle.spec.halfExtents,
              vehicle.spec.rideHeight,
            ) &&
            crowd.strike(person.id, state.position)
          )
            return { pedestrianId: person.id, position: person.position };
        }
      }
      for (const person of praca?.life?.agents() ?? []) {
        const { state: walker } = person;
        if (walker.activity === "stumble") continue;
        if (
          vehicleHitSpeed(
            walker.position,
            state,
            vehicle.spec.halfExtents,
            vehicle.spec.rideHeight,
          ) &&
          praca?.life?.strike(walker.id, state.position)
        )
          return { pedestrianId: walker.id, position: walker.position };
      }
      return undefined;
    },
    /** The driver of a car the player takes gets out on the far side and runs. */
    putOut({ state, spec }: Pick<VehicleHandle, "state" | "spec">, from: Vec3) {
      const { position, heading } = state;
      const rightX = Math.cos(heading);
      const rightZ = -Math.sin(heading);
      const nearSide = (from.x - position.x) * rightX + (from.z - position.z) * rightZ;
      const far = (nearSide > 0 ? -1 : 1) * (spec.halfExtents.x + 0.6);
      const door = [far, -far]
        .map((side) => ({ x: position.x + rightX * side, z: position.z + rightZ * side }))
        .find(clear);
      if (!door) return false;
      const spot = { ...door, y: terrain.getHeightAt(door.x, door.z) ?? position.y };
      let street: PedestrianSimulation | undefined;
      let nearest = 40;
      for (const crowd of crowds.values()) {
        const path = crowd.nav.nearest(spot, nearest)?.position;
        if (!path || crowd.population >= crowd.maxPedestrians) continue;
        nearest = Math.hypot(path.x - spot.x, path.z - spot.z);
        street = crowd;
      }
      if (!street) return false;
      street.spawn({ id: `driver-${nextPedestrianId++}`, position: spot, heading });
      street.reactTo(from, Math.hypot(spot.x - from.x, spot.z - from.z) + 0.5);
      return true;
    },
    /** A horn: people near the car get out of its way, the square's crowd too. */
    honk(position: Vec3) {
      let startled = 0;
      for (const crowd of crowds.values()) startled += crowd.reactTo(position, 11);
      startled += praca?.life?.reactTo(position, 13) ?? 0;
      return startled;
    },
    /** Gunfire: everyone within `radius` runs from it. */
    startle(position: Vec3, radius: number) {
      let startled = praca?.life?.reactTo(position, radius) ?? 0;
      for (const crowd of crowds.values()) startled += crowd.reactTo(position, radius);
      return startled;
    },
    strike(position: Vec3, heading: number) {
      let victim: { crowd: PedestrianSimulation; id: string; position: Vec3 } | undefined;
      let nearest = 1.65;
      const forwardX = -Math.sin(heading);
      const forwardZ = -Math.cos(heading);
      for (const crowd of crowds.values()) {
        for (const agent of crowd.agents()) {
          const state = agent.state;
          if (state.activity === "ride" || state.activity === "stumble") continue;
          const x = state.position.x - position.x;
          const z = state.position.z - position.z;
          const distance = Math.hypot(x, z);
          if (
            distance > nearest ||
            Math.abs(state.position.y - position.y) > 1 ||
            forwardX * x + forwardZ * z < distance * 0.55
          )
            continue;
          nearest = distance;
          victim = { crowd, id: state.id, position: state.position };
        }
      }
      let square: { id: string; position: Vec3 } | undefined;
      for (const { state } of praca?.life?.agents() ?? []) {
        if (state.activity === "stumble") continue;
        const x = state.position.x - position.x;
        const z = state.position.z - position.z;
        const distance = Math.hypot(x, z);
        if (
          distance > nearest ||
          Math.abs(state.position.y - position.y) > 1 ||
          forwardX * x + forwardZ * z < distance * 0.55
        )
          continue;
        nearest = distance;
        square = { id: state.id, position: state.position };
      }
      if (square && praca?.life?.strike(square.id, position)) {
        praca.life.reactTo(square.position, 9);
        for (const crowd of crowds.values()) crowd.reactTo(square.position, 4.8);
        return { pedestrianId: square.id, position: square.position };
      }
      if (!victim?.crowd.strike(victim.id, position)) return undefined;
      for (const crowd of crowds.values()) crowd.reactTo(victim.position, 4.8);
      praca?.life?.reactTo(victim.position, 9);
      return { pedestrianId: victim.id, position: victim.position };
    },
    update(
      deltaSeconds: number,
      focus: Vec3,
      hazards: readonly Vec3[],
      crossingOpen?: (point: Vec3) => boolean,
      trams: Parameters<typeof passengers.update>[0] = [],
      platforms: readonly Vec2[] = [],
      vehicles: readonly (PracaHazard & { readonly onRails?: boolean })[] = [],
      walkers: readonly BirdThreat[] = [],
    ) {
      const strangers = walkers.map(({ position }) => position);
      praca?.life?.setStrangers(strangers);
      praca?.update(
        deltaSeconds,
        clock.state.timeOfDay,
        focus,
        vehicles,
        walkers,
        weatherFootfall(clock.state.weather),
      );
      buskers.update(deltaSeconds, focus);
      belem.update(deltaSeconds, focus, vehicles);
      gullFocus = focus;
      riverGulls.update(deltaSeconds);
      nextGullRecall -= deltaSeconds;
      if (nextGullRecall <= 0) {
        nextGullRecall = 1.5;
        riverGulls.recall(focus, 380);
      }
      movingHazards = hazards;
      canCross = crossingOpen;
      nextRefresh -= deltaSeconds;
      nextDemand -= deltaSeconds;
      if (nextRefresh <= 0) {
        nextRefresh = 0.6;
        const nearby = Array.from(streamer.loaded.values(), (chunk) => {
          const { minX, maxX, minZ, maxZ } = chunk.bounds;
          const dx = Math.max(minX - focus.x, 0, focus.x - maxX);
          const dz = Math.max(minZ - focus.z, 0, focus.z - maxZ);
          return { chunk, distance: Math.hypot(dx, dz) };
        })
          .filter(({ chunk, distance }) => distance < 180 && !empty.has(chunk.id))
          .sort((a, b) => a.distance - b.distance);
        const keep = new Set<ChunkId>();
        let changed = false;
        for (const { chunk } of nearby) {
          if (!crowds.has(chunk.id)) {
            const network = walkNetwork(chunk, terrain, widths, square.water);
            const navData = openPaths(network.navData, clear);
            if (navData.links.length === 0) {
              empty.add(chunk.id);
              continue;
            }
            const paths = new Set(navData.nodes.map(({ position }) => position));
            const promenade = network.promenade.filter((point) => paths.has(point));
            const tag = `${chunk.id}-${nextPedestrianId++}`;
            const crowd = createPedestrianSystem({
              navData,
              groundHeight: (x, z) => terrain.getHeightAt(x, z),
              maxPedestrians: capacityPerTile,
              spawnIdPrefix: tag,
              seed: seedOf(chunk.id),
              keepRightM: 0.32,
              personalSpaceM: 0.7,
              paceVariation: 0.18,
              clear,
              canCross: (point) =>
                (canCross?.(point) ?? true) &&
                !movingHazards.some(
                  (hazard) =>
                    Math.abs(hazard.y - point.y) < 1.8 &&
                    Math.hypot(hazard.x - point.x, hazard.z - point.z) < 8,
                ),
            });
            const count = demand({
              x: (chunk.bounds.minX + chunk.bounds.maxX) / 2,
              z: (chunk.bounds.minZ + chunk.bounds.maxZ) / 2,
            });
            crowd.spawnCrowd(Math.min(count, Math.ceil(navData.nodes.length / 5)));
            const extra = Math.min(
              promenadeExtra,
              Math.floor(promenade.length / 2),
              Math.round(count * 0.8),
              capacityPerTile - crowd.population,
            );
            for (let i = 0; i < extra; i++) {
              const index = Math.floor((i * (promenade.length - 1)) / extra);
              const position = promenade[index]!;
              const next = Math.max(
                0,
                Math.min(promenade.length - 1, index + (i % 2 === 0 ? 4 : -4)),
              );
              const target = promenade[next]!;
              const person = crowd.spawn({
                id: `${tag}-augusta-${i}`,
                position,
                heading: Math.atan2(position.x - target.x, position.z - target.z),
              });
              person.setDestination(target);
            }
            const { minX, maxX, minZ, maxZ } = chunk.bounds;
            const staged = new Set<string>();
            let waiting = 0;
            for (const platform of platforms) {
              if (
                platform.x < minX ||
                platform.x >= maxX ||
                platform.z < minZ ||
                platform.z >= maxZ ||
                crowd.population >= capacityPerTile
              )
                continue;
              const node = crowd.nav.nearest(platform, 6);
              if (!node || staged.has(node.id)) continue;
              staged.add(node.id);
              crowd.spawnQueue(node.position, 1, {
                idPrefix: `${tag}-platform-${waiting++}`,
                radius: 0.3,
              });
            }
            changed = true;
            crowds.set(chunk.id, crowd);
            reserved.set(crowd, extra + waiting);
          }
          keep.add(chunk.id);
          if (keep.size === maxTiles) break;
        }
        for (const [id, crowd] of crowds) {
          if (keep.has(id)) continue;
          reserved.delete(crowd);
          crowds.delete(id);
          changed = true;
        }
        if (changed) joinTiles();
        passengers.update(trams, [...crowds.values()]);
      }
      if (nextDemand <= 0) {
        nextDemand = 2.8;
        for (const [id, crowd] of crowds) {
          const tile = streamer.loaded.get(id);
          if (!tile) continue;
          const { minX, maxX, minZ, maxZ } = tile.bounds;
          const target = Math.min(
            capacityPerTile,
            Math.min(
              Math.ceil(crowd.nav.nodeCount / 5),
              demand({ x: (minX + maxX) / 2, z: (minZ + maxZ) / 2 }),
            ) + (reserved.get(crowd) ?? 0),
          );
          if (crowd.population < target) {
            const nodes = [...crowd.nav.nodes.values()];
            const serial = nextPedestrianId++;
            for (let i = 0; i < Math.min(nodes.length, 20); i++) {
              const { position } = nodes[(serial * 11 + i * 7) % nodes.length]!;
              if (!unnoticed(position, focus)) continue;
              crowd.spawn({ id: `walk-${serial}`, position, heading: serial * 1.38 });
              break;
            }
          } else if (crowd.population > target) {
            for (const agent of crowd.agents()) {
              const { id: agentId, activity, position } = agent.state;
              if (activity === "ride" || !unnoticed(position, focus)) continue;
              crowd.despawn(agentId);
              break;
            }
          }
        }
      }
      // Every car near the crowd, moving or parked, is a footprint to walk round.
      const parkedCars = praca?.props?.parked ?? [];
      if (parkedCars !== parkedSource) {
        parkedSource = parkedCars;
        parkedBoxes = parkedCars.map((car) => {
          const { halfExtents } = vehicleSpec(car.type);
          return {
            position: { x: car.x, y: terrain.getHeightAt(car.x, car.z) ?? 0, z: car.z },
            heading: car.heading,
            halfLength: halfExtents.z,
            halfWidth: halfExtents.x,
          };
        });
      }
      const musicians = [...buskers.obstacles(), ...belem.obstacles];
      const obstacles: readonly PedestrianObstacle[] = [
        ...vehicles.map((vehicle) =>
          vehicle.onRails ? { ...vehicle, ahead: trackAhead(vehicle.speed) } : vehicle,
        ),
        ...parkedBoxes,
        ...musicians,
      ];
      for (const crowd of crowds.values()) {
        crowd.setHazards(hazards);
        crowd.setObstacles(obstacles);
        crowd.setStrangers(strangers);
        crowd.update(deltaSeconds);
      }
    },
    render(focus: Vec3, deltaSeconds: number, camera: Camera) {
      camera.updateMatrixWorld();
      eye = camera.position;
      view.setFromProjectionMatrix(
        viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
      );
      praca?.render(focus);
      riverGullMesh.sync(riverGulls, focus, 380);
      umbrellas.begin(clock.state.weather.precipitation);
      const metrics = batch.update(focus, deltaSeconds, camera);
      contacts.count = metrics.instances;
      contacts.visible = contacts.count > 0;
      umbrellas.end();
      return metrics;
    },
  };
}
