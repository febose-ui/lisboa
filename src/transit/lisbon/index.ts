import * as THREE from "three";
import { sculptedVehicle } from "./sculpted";
import type { TerrainSampler, Vec2, Vec3 } from "../../contracts";
import lines from "./lines.json";
import {
  createLineService,
  polylinePath,
  type LineCar,
  type LineService,
  type LineStation,
} from "./line-service";
import {
  FERRY_HALF_LENGTH,
  FERRY_HALF_WIDTH,
  TRAM_HALF_LENGTH,
  TRAM_HALF_WIDTH,
  buildFerryGeometry,
  buildFunicularGeometry,
  buildTramGeometry,
  createTransitMaterials,
} from "./models";

/** What the player holds on to while riding: the camera follows it. */
export interface TransitRide {
  readonly label: string;
  readonly position: Vec3;
  readonly heading: number;
  readonly speedMps: number;
  /** True while stopped, so the player may get off. */
  readonly canAlight: boolean;
  readonly nextStop: string | undefined;
  /** Chase-camera distance behind and height above the vehicle. */
  readonly camera: { readonly distance: number; readonly height: number };
  alight(): { position: Vec3; heading: number } | undefined;
  /** Trams can be driven from the cab; undefined for other vehicles. */
  readonly cab?: {
    readonly driving: boolean;
    /** Takes or hands back the controls. */
    toggle(): void;
    /** −1 brake … +1 full power. */
    throttle(value: number): void;
  };
}

/** A disc of a transit vehicle, in the same shape traffic takes for obstacles. */
export interface TransitTrafficObstacle {
  readonly position: Vec3;
  readonly radiusM: number;
  readonly transit: true;
}

/** Discs covering one transit vehicle from end to end along its heading. */
export function transitObstacleDiscs(
  x: number,
  z: number,
  y: number,
  heading: number,
  halfLength: number,
  halfWidth: number,
): TransitTrafficObstacle[] {
  const radiusM = halfWidth + 0.3;
  const reach = Math.max(0, halfLength - 0.9);
  const offsets = reach > 0.5 ? [-reach, 0, reach] : [0];
  const sin = Math.sin(heading);
  const cos = Math.cos(heading);
  return offsets.map((along) => ({
    position: { x: x - sin * along, y, z: z - cos * along },
    radiusM,
    transit: true,
  }));
}

export interface KinematicHost {
  addKinematicBox(
    halfX: number,
    halfY: number,
    halfZ: number,
  ): { set(position: Vec3, yaw: number, pitch?: number): void; remove(): void };
}

/** A stepped car whose downhill end is −Z and whose cabins can be stood upright. */
export interface FunicularCar {
  readonly object: THREE.Object3D;
  level(pitch: number): void;
  dispose?(): void;
}

interface Vehicle {
  readonly car: LineCar;
  readonly group: THREE.Group;
  readonly cabin?: FunicularCar;
  body?: ReturnType<KinematicHost["addKinematicBox"]>;
  y: number;
  pitch: number;
  /** Terrain heights cached along the vehicle's last sampled position. */
  ground?: { x: number; z: number; heading: number; ground: number; front: number; back: number };
}

interface Line {
  readonly key: string;
  readonly label: string;
  readonly kind: "tram" | "funicular" | "ferry";
  readonly service: LineService;
  readonly vehicles: Vehicle[];
  readonly halfLength: number;
  readonly halfWidth: number;
  readonly halfHeight: number;
  /** Where a ferry passenger steps ashore at each end. */
  readonly landing?: ReadonlyMap<string, Vec2>;
}

export const TRAM_28E = lines.tram28;
export const GLORIA = lines.gloria;
export const LAVRA = lines.lavra;
export const FERRY_TERMINALS = lines.terminals;
export const MIRADOUROS = lines.miradouros;

const WATER_Y = 0.2;
/** Lateral offset of each Glória car from the mapped centreline, metres. */
const GLORIA_LANE = 1.15;
/** One funicular car is the same size on both lines. */
const FUNICULAR_HALF_LENGTH = 4.4;
const FUNICULAR_HALF_WIDTH = 1.1;
const FUNICULAR_HALF_HEIGHT = 1.5;
/** A ferry is boarded from the quay, which sits a boat's width off the dock. */
const FERRY_BOARDING_REACH = 120;

/**
 * Ferry crossings: dock positions sit off the mapped terminal buildings in
 * open water; `land` is where foot passengers step ashore.
 */
const FERRY_ROUTES = [
  {
    key: "ferry-cacilhas",
    label: "Ferry Cais do Sodré – Cacilhas",
    points: [
      { x: -790, z: 345 },
      { x: -820, z: 700 },
      { x: -920, z: 1500 },
      { x: -975, z: 2080 },
    ],
    stations: [
      { id: "cais-do-sodre", name: "Cais do Sodré", land: { x: -801, z: 269 } },
      // The Cacilhas quay is on the south bank: step ashore south of the
      // terminal building, clear of the water.
      { id: "cacilhas", name: "Cacilhas", land: { x: -990, z: 2176 } },
    ],
    cars: 2,
  },
  {
    key: "ferry-barreiro",
    label: "Ferry Terreiro do Paço – Barreiro",
    // Barreiro lies outside the streamed world; the crossing follows the real
    // bearing until the ferry stands clear of the east edge.
    points: [
      { x: 300, z: 140 },
      { x: 650, z: 590 },
      { x: 1000, z: 1030 },
      { x: 1340, z: 1473 },
    ],
    stations: [
      { id: "terreiro-do-paco", name: "Terreiro do Paço", land: { x: 292, z: 95 } },
      { id: "barreiro", name: "Barreiro (open water)", land: null },
    ],
    cars: 1,
  },
  {
    key: "ferry-trafaria",
    label: "Ferry Belém – Trafaria",
    // Belém to Trafaria runs south-west across the Tagus; the mapped stop of
    // Trafaria is beyond the south edge, so the ferry sails the real bearing
    // to the water inside the world.
    points: [
      { x: -5395, z: 1460 },
      { x: -6072, z: 1978 },
      { x: -6749, z: 2495 },
      { x: -7426, z: 3013 },
    ],
    stations: [
      { id: "belem", name: "Belém", land: { x: -5398, z: 1400 } },
      { id: "trafaria", name: "Trafaria (open water)", land: null },
    ],
    cars: 1,
  },
] as const;

export function createLisbonTransit(
  scene: THREE.Scene,
  terrain: TerrainSampler,
  physics?: KinematicHost,
  options: {
    shadows?: boolean;
    /** Sculpted vehicles; the box models stand in for any that did not load. */
    models?: {
      tram?: THREE.Object3D;
      ferry?: THREE.Object3D;
      /** The sculpted car for one funicular line, chosen by its key. */
      funicular?: (line: "gloria" | "lavra") => FunicularCar | undefined;
    };
  } = {},
) {
  const materials = createTransitMaterials();
  const { models = {}, shadows } = options;
  const sculptedTram =
    models.tram && sculptedVehicle(models.tram, "tram", { farMetres: 70, shadows });
  const sculptedFerry =
    models.ferry && sculptedVehicle(models.ferry, "ferry", { farMetres: 260, shadows });
  const tramGeometry = buildTramGeometry();
  const ferryGeometry = buildFerryGeometry();
  const funicularGeometry = buildFunicularGeometry();
  const root = new THREE.Group();
  root.name = "lisbon-transit";
  scene.add(root);

  function vehicleGroup(
    geometry: { body: THREE.BufferGeometry; lights: THREE.BufferGeometry },
    sculpted?: THREE.Object3D,
  ) {
    const group = new THREE.Group();
    if (sculpted) group.add(sculpted);
    else {
      const body = new THREE.Mesh(geometry.body, materials.body);
      body.castShadow = Boolean(options.shadows);
      body.receiveShadow = true;
      group.add(body, new THREE.Mesh(geometry.lights, materials.lights));
    }
    group.visible = false;
    group.rotation.order = "YXZ";
    root.add(group);
    return group;
  }

  const tramPath = polylinePath(TRAM_28E.points);
  const tramStations: LineStation[] = TRAM_28E.stations;
  const tramLength = tramPath.length;
  const tram: Line = {
    key: "tram-28e",
    label: "Tram 28E",
    kind: "tram",
    halfLength: TRAM_HALF_LENGTH,
    halfWidth: TRAM_HALF_WIDTH,
    halfHeight: 1.6,
    service: createLineService({
      path: tramPath,
      loop: true,
      stations: tramStations,
      // Spread over the loop so a tram passes a stop every few minutes.
      cars: [0, 0.17, 0.34, 0.5, 0.67, 0.84].map((f, i) => ({
        id: `28e-${i + 1}`,
        distance: tramLength * f,
        direction: 1 as const,
      })),
      cruiseMps: 6.5,
      accelMps2: 0.9,
      decelMps2: 1.5,
      dwellSeconds: 10,
      terminalDwellSeconds: 25,
      // The mapped tracks are the rails: no lateral lane offset.
      laneOffset: 0,
      trackHalfWidth: 1.6,
      stopGap: TRAM_HALF_LENGTH + 2.4,
    }),
    vehicles: [],
  };
  for (const car of tram.service.cars)
    tram.vehicles.push({
      car,
      group: vehicleGroup(tramGeometry, sculptedTram?.copy()),
      y: 0,
      pitch: 0,
    });

  /** The Glória and the Lavra are two-car shuttles that meet halfway. */
  const funicular = (
    key: "gloria" | "lavra",
    label: string,
    path: ReturnType<typeof polylinePath>,
    stations: readonly LineStation[],
    laneOffset: number,
  ): Line => {
    const line: Line = {
      key,
      label,
      kind: "funicular",
      halfLength: FUNICULAR_HALF_LENGTH,
      halfWidth: FUNICULAR_HALF_WIDTH,
      halfHeight: FUNICULAR_HALF_HEIGHT,
      service: createLineService({
        path,
        stations,
        cars: [
          { id: `${key}-1`, distance: 0, direction: 1 },
          { id: `${key}-2`, distance: path.length, direction: -1 },
        ],
        cruiseMps: 3,
        accelMps2: 0.4,
        decelMps2: 0.6,
        dwellSeconds: 30,
        terminalDwellSeconds: 30,
        laneOffset,
        stopGap: 6,
        trackHalfWidth: FUNICULAR_HALF_WIDTH + 0.5,
      }),
      vehicles: [],
    };
    for (const car of line.service.cars) {
      const cabin = models.funicular?.(key);
      line.vehicles.push({
        car,
        group: vehicleGroup(funicularGeometry, cabin?.object),
        cabin,
        y: 0,
        pitch: 0,
      });
    }
    return line;
  };

  const gloriaPath = polylinePath(GLORIA.points);
  const gloria = funicular(
    "gloria",
    "Elevador da Glória",
    gloriaPath,
    [
      { id: "restauradores", name: "Restauradores", distance: 0 },
      { id: "sao-pedro", name: "São Pedro de Alcântara", distance: gloriaPath.length },
    ],
    GLORIA_LANE,
  );

  const lavraPath = polylinePath(LAVRA.points);
  const lavra = funicular(
    "lavra",
    "Elevador do Lavra",
    lavraPath,
    LAVRA.stations,
    LAVRA.laneOffset,
  );

  const ferries: Line[] = FERRY_ROUTES.map((route) => {
    const path = polylinePath(route.points);
    const stations = [
      { id: route.stations[0].id, name: route.stations[0].name, distance: 0 },
      { id: route.stations[1].id, name: route.stations[1].name, distance: path.length },
    ];
    const cars = Array.from({ length: route.cars }, (_, i) => ({
      id: `${route.key}-${i + 1}`,
      distance: i === 0 ? 0 : path.length,
      direction: (i === 0 ? 1 : -1) as 1 | -1,
    }));
    const line: Line = {
      key: route.key,
      label: route.label,
      kind: "ferry",
      halfLength: FERRY_HALF_LENGTH,
      halfWidth: FERRY_HALF_WIDTH,
      halfHeight: 2,
      landing: new Map(route.stations.flatMap((s) => (s.land ? [[s.id, s.land] as const] : []))),
      service: createLineService({
        path,
        stations,
        cars,
        cruiseMps: 9,
        accelMps2: 0.35,
        decelMps2: 0.45,
        dwellSeconds: 45,
        terminalDwellSeconds: 45,
        laneOffset: route.cars > 1 ? 30 : 0,
        stopGap: 30,
      }),
      vehicles: [],
    };
    for (const car of line.service.cars)
      line.vehicles.push({
        car,
        group: vehicleGroup(ferryGeometry, sculptedFerry?.copy()),
        y: WATER_Y,
        pitch: 0,
      });
    return line;
  });

  const linesList = [tram, gloria, lavra, ...ferries];

  // ---- Rails around the focus ---------------------------------------------
  const rails = new THREE.Mesh(new THREE.BufferGeometry(), materials.rail);
  rails.name = "tram-rails";
  rails.receiveShadow = true;
  root.add(rails);
  let railFocus: Vec2 | undefined;
  let railTimer = 0;
  let railMissing = 0;

  /** Track samples every 3 m, indexed by a coarse cell so a rebuild only visits what is near. */
  const RAIL_STEP_M = 3;
  const RAIL_CELL_M = 120;
  interface RailSegment {
    readonly ax: number;
    readonly az: number;
    readonly atx: number;
    readonly atz: number;
    readonly bx: number;
    readonly bz: number;
    readonly btx: number;
    readonly btz: number;
    readonly cx: number;
    readonly cz: number;
  }
  interface RailTrack {
    readonly offset: number;
    readonly cells: Map<string, RailSegment[]>;
  }
  function railTrack(path: ReturnType<typeof polylinePath>, offset: number): RailTrack {
    const cells = new Map<string, RailSegment[]>();
    let a = path.at(0);
    for (let s = 0; s < path.length; s += RAIL_STEP_M) {
      const b = path.at(Math.min(path.length, s + RAIL_STEP_M));
      const segment: RailSegment = {
        ax: a.x,
        az: a.z,
        atx: a.tx,
        atz: a.tz,
        bx: b.x,
        bz: b.z,
        btx: b.tx,
        btz: b.tz,
        cx: (a.x + b.x) / 2,
        cz: (a.z + b.z) / 2,
      };
      const key = `${Math.floor(segment.cx / RAIL_CELL_M)},${Math.floor(segment.cz / RAIL_CELL_M)}`;
      const bucket = cells.get(key);
      if (bucket) bucket.push(segment);
      else cells.set(key, [segment]);
      a = b;
    }
    return { offset, cells };
  }
  let railTracks: RailTrack[] | undefined;

  function buildRails(focus: Vec2) {
    railTracks ??= [
      railTrack(tramPath, 0),
      railTrack(gloriaPath, GLORIA_LANE),
      railTrack(gloriaPath, -GLORIA_LANE),
      railTrack(lavraPath, LAVRA.laneOffset),
      railTrack(lavraPath, -LAVRA.laneOffset),
    ];
    const positions: number[] = [];
    let missing = 0;
    const radius = 420;
    const minCellX = Math.floor((focus.x - radius) / RAIL_CELL_M);
    const maxCellX = Math.floor((focus.x + radius) / RAIL_CELL_M);
    const minCellZ = Math.floor((focus.z - radius) / RAIL_CELL_M);
    const maxCellZ = Math.floor((focus.z + radius) / RAIL_CELL_M);
    for (const track of railTracks) {
      for (let cellX = minCellX; cellX <= maxCellX; cellX += 1) {
        for (let cellZ = minCellZ; cellZ <= maxCellZ; cellZ += 1) {
          const bucket = track.cells.get(`${cellX},${cellZ}`);
          if (!bucket) continue;
          for (const segment of bucket) {
            if (
              Math.abs(segment.cx - focus.x) > radius + RAIL_CELL_M / 2 ||
              Math.abs(segment.cz - focus.z) > radius + RAIL_CELL_M / 2
            )
              continue;
            for (const gauge of [-0.45, 0.45]) {
              const o = track.offset + gauge;
              const ax = segment.ax - segment.atz * o;
              const az = segment.az + segment.atx * o;
              const bx = segment.bx - segment.btz * o;
              const bz = segment.bz + segment.btx * o;
              const ay = terrain.getHeightAt(ax, az);
              const by = terrain.getHeightAt(bx, bz);
              if (ay === undefined || by === undefined) {
                missing++;
                continue;
              }
              const w = 0.05;
              const nx = -segment.atz * w;
              const nz = segment.atx * w;
              const lift = 0.1;
              positions.push(
                ax - nx,
                ay + lift,
                az - nz,
                bx - nx,
                by + lift,
                bz - nz,
                bx + nx,
                by + lift,
                bz + nz,
                ax - nx,
                ay + lift,
                az - nz,
                bx + nx,
                by + lift,
                bz + nz,
                ax + nx,
                ay + lift,
                az + nz,
              );
            }
          }
        }
      }
    }
    // Two-sided strips: wind each quad both ways so it faces up regardless.
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    // Rails lie flat; skip computeVertexNormals over every vertex.
    const normals = new Float32Array(positions.length);
    for (let i = 1; i < normals.length; i += 3) normals[i] = 1;
    geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
    rails.geometry.dispose();
    rails.geometry = geometry;
    railFocus = focus;
    railMissing = missing;
  }
  materials.rail.side = THREE.DoubleSide;

  // ---- Per-frame -----------------------------------------------------------
  const obstacleList: { x: number; z: number }[] = [];
  const trafficObstacleList: {
    position: { x: number; y: number; z: number };
    radiusM: number;
    transit: true;
  }[] = [];
  let lastFocus: Vec2 | undefined;
  let ride: { line: Line; vehicle: Vehicle } | undefined;
  const bellListeners: ((position: Vec3) => void)[] = [];
  const bells = new Map<LineCar, number>();

  function placeVehicle(line: Line, vehicle: Vehicle, focus: Vec2) {
    const { car, group } = vehicle;
    const near = Math.hypot(car.x - focus.x, car.z - focus.z);
    const drawDistance = line.kind === "ferry" ? 2600 : 650;
    if (line.kind === "ferry") {
      vehicle.y = WATER_Y + Math.sin(performance.now() / 1300 + car.distance * 0.01) * 0.12;
      vehicle.pitch = 0;
    } else {
      const cached = vehicle.ground;
      let sample =
        cached &&
        Math.abs(car.x - cached.x) <= 0.3 &&
        Math.abs(car.z - cached.z) <= 0.3 &&
        Math.abs(car.heading - cached.heading) <= 0.03
          ? cached
          : undefined;
      if (!sample) {
        const ground = terrain.getHeightAt(car.x, car.z);
        if (ground === undefined) {
          vehicle.ground = undefined;
          group.visible = false;
          vehicle.body?.remove();
          vehicle.body = undefined;
          return;
        }
        const fx = -Math.sin(car.heading) * line.halfLength * 0.8;
        const fz = -Math.cos(car.heading) * line.halfLength * 0.8;
        sample = {
          x: car.x,
          z: car.z,
          heading: car.heading,
          ground,
          front: terrain.getHeightAt(car.x + fx, car.z + fz) ?? ground,
          back: terrain.getHeightAt(car.x - fx, car.z - fz) ?? ground,
        };
        vehicle.ground = sample;
      }
      vehicle.y = sample.ground + 0.02;
      vehicle.pitch = Math.atan2(sample.front - sample.back, line.halfLength * 1.6);
    }
    group.visible = near < drawDistance;
    group.position.set(car.x, vehicle.y, car.z);
    // A funicular never turns round: the same end always points downhill.
    const turned = vehicle.cabin !== undefined && vehicle.pitch > 0;
    const pitch = turned ? -vehicle.pitch : vehicle.pitch;
    group.rotation.set(pitch, car.heading + (turned ? Math.PI : 0), 0);
    vehicle.cabin?.level(pitch);
    const wantsBody = physics && near < 260 && line.kind !== "ferry";
    if (wantsBody && !vehicle.body)
      vehicle.body = physics.addKinematicBox(line.halfWidth, line.halfHeight, line.halfLength);
    if (!wantsBody && vehicle.body) {
      vehicle.body.remove();
      vehicle.body = undefined;
    }
    vehicle.body?.set({ x: car.x, y: vehicle.y + 0.15, z: car.z }, car.heading, vehicle.pitch);
  }

  return {
    lines: linesList,
    get tramCars() {
      return tram.service.cars;
    },
    get riding() {
      return ride !== undefined;
    },
    onBell(listener: (position: Vec3) => void) {
      bellListeners.push(listener);
    },
    /**
     * Advances every line. `obstacles` are the things trams must not run
     * through (player, the player's car); `traffic` are AI cars, which trams
     * wait for and then nudge past. `lamps` lights headlamps and destination boxes.
     */
    update(
      seconds: number,
      focus: Vec3,
      obstacles: readonly Vec2[],
      lamps = 0,
      traffic: readonly Vec2[] = [],
    ) {
      materials.lights.emissiveIntensity = 0.15 + lamps * 2.2;
      sculptedTram?.setLamps(lamps);
      sculptedFerry?.setLamps(lamps);
      lastFocus = { x: focus.x, z: focus.z };
      // Run the timetable in steps the service can integrate exactly, so
      // slow frames do not put the cars behind the game clock.
      const advance = Math.min(1, Math.max(0, seconds));
      for (const line of linesList) {
        for (let left = advance; left > 0;) {
          const step = Math.min(0.1, left);
          left -= step;
          if (line.kind === "ferry") line.service.step(step);
          else line.service.step(step, obstacles, traffic);
        }
        for (const vehicle of line.vehicles) {
          placeVehicle(line, vehicle, focus);
          const rung = bells.get(vehicle.car) ?? 0;
          if (vehicle.car.bells > rung) {
            bells.set(vehicle.car, vehicle.car.bells);
            if (Math.hypot(vehicle.car.x - focus.x, vehicle.car.z - focus.z) < 80)
              for (const listener of bellListeners)
                listener({ x: vehicle.car.x, y: vehicle.y, z: vehicle.car.z });
          }
        }
      }
      railTimer += seconds;
      if (
        !railFocus ||
        Math.hypot(focus.x - railFocus.x, focus.z - railFocus.z) > 120 ||
        (railMissing > 0 && railTimer > 1.5)
      ) {
        railTimer = 0;
        buildRails({ x: focus.x, z: focus.z });
      }
    },
    /** Vehicle the player can board from `p` right now, with a HUD label. */
    boardable(p: Vec2) {
      for (const line of linesList) {
        for (const vehicle of line.vehicles) {
          const { car } = vehicle;
          // Doors are open only while a car stands at a platform: nobody
          // boards a car held up mid-hill, between stops or at an open-water
          // ferry stop with no quay to step onto.
          if (!canStepOff(line, car)) continue;
          const dx = p.x - car.x;
          const dz = p.z - car.z;
          const reach =
            line.kind === "ferry"
              ? Math.hypot(dx, dz) < FERRY_BOARDING_REACH
              : Math.hypot(dx, dz) < line.halfLength + 5;
          if (!reach) continue;
          const toward = headsign(line, car);
          return {
            label: `${line.label}${toward ? ` to ${toward.name}` : ""}`,
            board: () => {
              ride = { line, vehicle };
              line.service.depart(car);
              return rideView();
            },
          };
        }
      }
      return undefined;
    },
    /** The current ride, if any (refreshed each call). */
    ride(): TransitRide | undefined {
      return ride ? rideView() : undefined;
    },
    /** Positions occupied by transit vehicles, for traffic and crowds to avoid. */
    obstacles(): Vec2[] {
      let count = 0;
      for (const line of linesList) {
        if (line.kind === "ferry") continue;
        for (const v of line.vehicles) {
          if (lastFocus && Math.hypot(v.car.x - lastFocus.x, v.car.z - lastFocus.z) > 260) continue;
          const slot = (obstacleList[count] ??= { x: 0, z: 0 });
          slot.x = v.car.x;
          slot.z = v.car.z;
          count += 1;
        }
      }
      obstacleList.length = count;
      return obstacleList as Vec2[];
    },
    /**
     * Trams and funicular cars as road obstacles for AI traffic to give way to,
     * covered from end to end with discs along their body.
     */
    trafficObstacles(): TransitTrafficObstacle[] {
      let count = 0;
      const write = (car: LineCar, y: number, halfLength: number, halfWidth: number) => {
        const radiusM = halfWidth + 0.3;
        const reach = Math.max(0, halfLength - 0.9);
        const offsets = reach > 0.5 ? [-reach, 0, reach] : [0];
        const sin = Math.sin(car.heading);
        const cos = Math.cos(car.heading);
        for (const along of offsets) {
          const slot = (trafficObstacleList[count] ??= {
            position: { x: 0, y: 0, z: 0 },
            radiusM,
            transit: true,
          });
          slot.position.x = car.x - sin * along;
          slot.position.y = y;
          slot.position.z = car.z - cos * along;
          slot.radiusM = radiusM;
          count += 1;
        }
      };
      for (const line of linesList) {
        if (line.kind === "ferry") continue;
        for (const { car, y } of line.vehicles) {
          if (lastFocus && Math.hypot(car.x - lastFocus.x, car.z - lastFocus.z) > 260) continue;
          write(car, y, line.halfLength, line.halfWidth);
        }
      }
      trafficObstacleList.length = count;
      return trafficObstacleList as TransitTrafficObstacle[];
    },
    dispose() {
      for (const line of linesList)
        for (const v of line.vehicles) {
          v.body?.remove();
          v.cabin?.dispose?.();
        }
      scene.remove(root);
      for (const g of [tramGeometry, ferryGeometry, funicularGeometry]) {
        g.body.dispose();
        g.lights.dispose();
      }
      rails.geometry.dispose();
      sculptedTram?.dispose();
      sculptedFerry?.dispose();
      for (const m of Object.values(materials)) m.dispose();
    },
  };

  /** The terminal a car is heading for, as on its destination board. */
  function headsign(line: Line, car: LineCar) {
    const stations = line.service.stations;
    if (line === tram) {
      const ahead = stations.filter((s) => s.terminal && s !== car.station);
      return ahead.find((s) => s.distance > car.distance) ?? ahead.find((s) => s.distance >= 0);
    }
    const ends = [stations[0]!, stations.at(-1)!];
    const end = car.direction > 0 ? ends[1] : ends[0];
    return end === car.station ? (car.direction > 0 ? ends[0] : ends[1]) : end;
  }

  /** Doors open at a stop, and a ferry only where the line has a quay. */
  function canStepOff(line: Line, car: LineCar) {
    if (!car.doorOpen || car.speed >= 0.3) return false;
    if (line.kind !== "ferry") return true;
    return car.station !== undefined && line.landing?.has(car.station.id) === true;
  }

  function rideView(): TransitRide | undefined {
    if (!ride) return undefined;
    const { line, vehicle } = ride;
    const { car } = vehicle;
    const stations = line.service.stations;
    const ahead =
      car.direction > 0
        ? (stations.find((s) => s.distance > car.distance + 0.5) ?? stations[0])
        : [...stations].reverse().find((s) => s.distance < car.distance - 0.5);
    const deckY = line.kind === "ferry" ? 2.6 : 1.0;
    return {
      label: line.label,
      position: { x: car.x, y: vehicle.y + deckY, z: car.z },
      heading: car.heading,
      speedMps: car.speed,
      canAlight: canStepOff(line, car),
      nextStop: car.station?.name ?? ahead?.name,
      camera:
        line.kind === "ferry"
          ? { distance: 34, height: 13 }
          : line.kind === "tram"
            ? { distance: 12, height: 5.5 }
            : { distance: 10, height: 5 },
      cab:
        line.kind === "tram"
          ? {
              driving: car.manual !== undefined,
              toggle: () => {
                car.manual = car.manual === undefined ? 0 : undefined;
                if (car.manual === undefined) car.lastStation = car.station;
              },
              throttle: (value: number) => {
                if (car.manual !== undefined) car.manual = value;
              },
            }
          : undefined,
      alight: () => {
        if (!canStepOff(line, car)) return undefined;
        car.manual = undefined;
        if (line.kind === "ferry") {
          if (!car.station) return undefined;
          const land = line.landing?.get(car.station.id);
          if (!land) return undefined;
          ride = undefined;
          const y = terrain.getHeightAt(land.x, land.z) ?? 1;
          // Face inland, the way the ferry came in.
          return { position: { x: land.x, y, z: land.z }, heading: car.heading };
        }
        // Step off on the kerb side: outside the car's own track. A car that
        // keeps to its lane when it turns back has that side on its left on
        // the way up.
        const side = line.halfWidth + 1.3;
        const outside = car.lane === 0 ? 1 : car.direction * Math.sign(car.lane);
        const rx = Math.cos(car.heading) * side * outside;
        const rz = -Math.sin(car.heading) * side * outside;
        const x = car.x + rx;
        const z = car.z + rz;
        ride = undefined;
        return {
          position: { x, y: terrain.getHeightAt(x, z) ?? vehicle.y, z },
          heading: car.heading,
        };
      },
    };
  }
}
export type LisbonTransit = ReturnType<typeof createLisbonTransit>;
