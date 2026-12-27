import { reducedFlashing } from "../../game/photosensitivity";
import { advanceService } from "../service-clock";
import { buildContactArc, contactArc } from "./tram-model";
import { reflectInRiver } from "../../rendering/river-reflection";
import { markMoving } from "../../rendering/motion-vectors";
import { FERRY_HALF_LENGTH, FERRY_HALF_WIDTH, buildFerryGeometry } from "./ferry-model";
import { MeshKit } from "../../world/landmarks/lisbon/kit";
import { createSculptLibrary, type SculptedCar, type TransitModel } from "./sculpted";
import { buildWake, positionWake } from "./ferry-wake";
import * as THREE from "three";
import type { StreetGround } from "../../game/street-ground";
import type { Vec2, Vec3, TerrainSampler } from "../../contracts";
import lines from "./lines.json";
import trackBlocks from "./tram-blocks.json";
import {
  createLineService,
  polylinePath,
  type LineCar,
  type LineService,
  type LineStation,
  type TrackObstacle,
} from "./line-service";
import { onTrack, type StreetBody } from "./street-bodies";
import {
  TRAM_HALF_LENGTH,
  TRAM_HALF_WIDTH,
  buildFunicularGeometry,
  buildTramGeometry,
  createTransitMaterials,
} from "./models";

export { streetBodies, type StreetBody } from "./street-bodies";

/** What the player holds on to while riding: the camera follows it. */
export interface TransitRide {
  readonly kind: "tram" | "funicular" | "ferry";
  readonly label: string;
  readonly position: Vec3;
  readonly heading: number;
  readonly pitch: number;
  readonly speedMps: number;
  /** True while the doors are open at a stop with somewhere to step off. */
  readonly canAlight: boolean;
  /** A scenic trip returns to the departure pier without an intermediate landing. */
  readonly roundTrip: boolean;
  readonly nextStop: string | undefined;
  readonly destination: string | undefined;
  /** Chase-camera distance behind and height above the vehicle. */
  readonly camera: { readonly distance: number; readonly height: number };
  readonly cab?:
    | { readonly driving: boolean; toggle(): void; throttle(value: number): void; bell(): void }
    | undefined;
  /** `clear` tells open ground from walls: many stops have no pavement at the doors. */
  alight(clear?: (point: Vec2) => boolean): { position: Vec3; heading: number } | undefined;
}

export interface KinematicHost {
  addKinematicBox(
    halfX: number,
    halfY: number,
    halfZ: number,
  ): { set(position: Vec3, yaw: number, pitch?: number): void; remove(): void };
}

interface Vehicle {
  readonly car: LineCar;
  arc?: { mesh: THREE.Mesh; phase: number };
  readonly group: THREE.Group;
  /** The procedural model, shown until the Blender one has arrived. */
  readonly standIn: readonly THREE.Object3D[];
  sculpt?: SculptedCar;
  ferry?: { wake: THREE.Mesh; body: THREE.Mesh; lights: THREE.Mesh };
  body?: ReturnType<KinematicHost["addKinematicBox"]>;
  y: number;
  pitch: number;
}

interface Line {
  readonly key: string;
  readonly label: string;
  readonly kind: "tram" | "funicular" | "ferry";
  readonly model: TransitModel;
  readonly service: LineService;
  readonly vehicles: Vehicle[];
  readonly halfLength: number;
  readonly halfWidth: number;
  readonly halfHeight: number;
  /** Where a ferry passenger steps ashore at each end. */
  readonly landing?: ReadonlyMap<string, Vec2>;
}

export const TRAM_28E = lines.tram28;

export function tramService(tramPath = polylinePath(TRAM_28E.points)) {
  return createLineService({
    blocks: trackBlocks.blocks,
    path: tramPath,
    loop: true,
    stations: TRAM_28E.stations,
    // Spread over the loop so a tram passes a stop every few minutes.
    cars: [0, 0.17, 0.34, 0.5, 0.67, 0.84].map((f, i) => ({
      id: `28e-${i + 1}`,
      distance: tramPath.length * f,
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
    halfLength: TRAM_HALF_LENGTH,
    halfWidth: TRAM_HALF_WIDTH,
  });
}

export const GLORIA = lines.gloria;
export const LAVRA = lines.lavra;
export const FERRY_TERMINALS = lines.terminals;
export const MIRADOUROS = lines.miradouros;

const WATER_Y = 0.2;
const RAIL_RADIUS_M = 420;
/** A vehicle this near fetches its Blender model. */
const SCULPT_LOAD_M = { tram: 260, funicular: 260, ferry: 700 };
/** Lateral offset of each Glória car from the mapped centreline, metres. */
const GLORIA_LANE = 1.15;
/** The Glória and the Lavra run the same size of car. */
const FUNICULAR = { halfLength: 3.15, halfWidth: 1.1, halfHeight: 1.5 };

/**
 * Ferry crossings: dock positions sit off the mapped terminal buildings in
 * open water; `land` is where foot passengers step ashore. Barreiro and
 * Trafaria lie outside the streamed world, so those ferries follow the real
 * bearing and turn back in open water.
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
      { id: "cais-do-sodre", name: "Cais do Sodré", land: { x: -801, z: 326 } },
      { id: "cacilhas", name: "Cacilhas", land: { x: -985, z: 2150 } },
    ],
    cars: 2,
  },
  {
    key: "ferry-barreiro",
    label: "Ferry Terreiro do Paço – Barreiro",
    points: [
      { x: 300, z: 140 },
      { x: 650, z: 590 },
      { x: 1000, z: 1030 },
      { x: 1340, z: 1473 },
    ],
    stations: [
      { id: "terreiro-do-paco", name: "Terreiro do Paço", land: { x: 325, z: 70 } },
      { id: "barreiro", name: "Barreiro", land: null },
    ],
    cars: 1,
  },
  {
    key: "ferry-trafaria",
    label: "Ferry Belém – Trafaria",
    points: [
      { x: -5395, z: 1460 },
      { x: -6072, z: 1978 },
      { x: -6749, z: 2495 },
    ],
    stations: [
      { id: "belem", name: "Belém", land: { x: -5404, z: 1408 } },
      { id: "trafaria", name: "Trafaria", land: null },
    ],
    cars: 1,
  },
] as const;

export function createLisbonTransit(
  scene: THREE.Scene,
  terrain: TerrainSampler & Partial<Pick<StreetGround, "deckCount">>,
  physics?: KinematicHost,
  options: {
    shadows?: boolean;
    /** Graphics preset multiplier on the distances where detail drops. */
    lodScale?: () => number;
  } = {},
) {
  const sculpts = createSculptLibrary({
    shadows: Boolean(options.shadows),
    ...(options.lodScale ? { lodScale: options.lodScale } : {}),
  });
  const materials = createTransitMaterials();
  const tramGeometry = buildTramGeometry();
  const ferryGeometry = buildFerryGeometry();
  const distantFerry = buildFerryGeometry(true);
  const wakeAssets = buildWake();
  materials.wake.map = wakeAssets.foam;
  const funicularGeometry = buildFunicularGeometry();
  const root = new THREE.Group();
  root.name = "lisbon-transit";
  scene.add(root);

  function vehicleGroup(geometry: {
    body: THREE.BufferGeometry;
    lights: THREE.BufferGeometry;
    glazing?: THREE.BufferGeometry;
  }) {
    const group = new THREE.Group();
    const body = new THREE.Mesh(geometry.body, materials.body);
    body.castShadow = Boolean(options.shadows);
    body.receiveShadow = true;
    const lights = new THREE.Mesh(geometry.lights, materials.lights);
    group.add(body, lights);
    if (geometry.glazing) group.add(new THREE.Mesh(geometry.glazing, materials.tramGlass));
    const standIn = [...group.children];
    group.visible = false;
    group.rotation.order = "YXZ";
    markMoving(group);
    root.add(group);
    return { group, body, lights, standIn };
  }

  const tramPath = polylinePath(TRAM_28E.points);
  const tramStations: LineStation[] = TRAM_28E.stations;
  const tramPlatforms = tramStations.map(({ distance }) => {
    const point = tramPath.at(distance);
    const side = TRAM_HALF_WIDTH + 2.4;
    return { x: point.x - point.tz * side, z: point.z + point.tx * side };
  });
  const tram: Line = {
    key: "tram-28e",
    label: "Tram 28E",
    kind: "tram",
    model: "tram",
    halfLength: TRAM_HALF_LENGTH,
    halfWidth: TRAM_HALF_WIDTH,
    halfHeight: 1.6,
    service: tramService(tramPath),
    vehicles: [],
  };
  const sparkGeometry = buildContactArc();
  for (const car of tram.service.cars) {
    const { group, standIn } = vehicleGroup(tramGeometry);
    const mesh = new THREE.Mesh(sparkGeometry, materials.lights);
    mesh.position.set(0, 5.55, 3.9);
    mesh.visible = false;
    group.add(mesh);
    tram.vehicles.push({
      car,
      group,
      standIn,
      arc: { mesh, phase: tram.vehicles.length * 1.713 },
      y: 0,
      pitch: 0,
    });
  }

  /** The Glória and the Lavra are two-car shuttles that pass halfway. */
  function funicular(
    key: "gloria" | "lavra",
    label: string,
    path: ReturnType<typeof polylinePath>,
    stations: readonly LineStation[],
    laneOffset: number,
  ): Line {
    const service = createLineService({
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
      trackHalfWidth: FUNICULAR.halfWidth + 0.5,
      halfLength: FUNICULAR.halfLength,
      halfWidth: FUNICULAR.halfWidth,
    });
    const vehicles = service.cars.map((car): Vehicle => {
      const { group, standIn } = vehicleGroup(funicularGeometry);
      return { car, group, standIn, y: 0, pitch: 0 };
    });
    return { key, label, kind: "funicular", model: key, ...FUNICULAR, service, vehicles };
  }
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
      model: "ferry",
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
    for (const car of line.service.cars) {
      const { group, body, lights, standIn } = vehicleGroup(ferryGeometry);
      reflectInRiver(group);
      const wake = new THREE.Mesh(wakeAssets.geometry, materials.wake);
      group.add(wake);
      line.vehicles.push({
        car,
        group,
        standIn,
        ferry: { wake, body, lights },
        y: WATER_Y,
        pitch: 0,
      });
    }
    return line;
  });

  const linesList = [tram, gloria, lavra, ...ferries];

  // ---- Rails around the focus ---------------------------------------------
  const rails = new THREE.Mesh(new THREE.BufferGeometry(), materials.rail);
  rails.name = "tram-rails";
  rails.receiveShadow = true;
  root.add(rails);
  const overhead = new THREE.Mesh(new THREE.BufferGeometry(), materials.wire);
  overhead.name = "tram-overhead-wires";
  overhead.castShadow = false;
  root.add(overhead);
  let railFocus: Vec2 | undefined;
  let railTimer = 0;
  let railMissing = 0;
  let railDecks = 0;

  const railTracks = [
    { path: tramPath, offset: 0 },
    { path: gloriaPath, offset: GLORIA_LANE },
    { path: gloriaPath, offset: -GLORIA_LANE },
    { path: lavraPath, offset: LAVRA.laneOffset },
    { path: lavraPath, offset: -LAVRA.laneOffset },
  ];

  function buildRails(focus: Vec2) {
    const positions: number[] = [];
    const overheadKit = new MeshKit();
    let missing = 0;
    const radius = RAIL_RADIUS_M;
    const stepM = 1.5;
    for (const { path, offset } of railTracks) {
      for (let s = 0; s < path.length; s += stepM) {
        const a = path.at(s);
        if (Math.abs(a.x - focus.x) > radius || Math.abs(a.z - focus.z) > radius) continue;
        const b = path.at(Math.min(path.length, s + stepM));
        for (const gauge of [-0.45, 0.45]) {
          const o = offset + gauge;
          const ax = a.x - a.tz * o;
          const az = a.z + a.tx * o;
          const bx = b.x - b.tz * o;
          const bz = b.z + b.tx * o;
          const ay = terrain.getHeightAt(ax, az);
          const by = terrain.getHeightAt(bx, bz);
          if (ay === undefined || by === undefined) {
            missing++;
            continue;
          }
          const w = 0.05;
          const nx = a.tz * w;
          const nz = -a.tx * w;
          const endX = b.tz * w;
          const endZ = -b.tx * w;
          const lift = 0.1;
          positions.push(
            ax - nx,
            ay + lift,
            az - nz,
            bx - endX,
            by + lift,
            bz - endZ,
            bx + endX,
            by + lift,
            bz + endZ,
            ax - nx,
            ay + lift,
            az - nz,
            bx + endX,
            by + lift,
            bz + endZ,
            ax + nx,
            ay + lift,
            az + nz,
          );
        }
      }
    }
    // Original catenary furniture for the 28E: a straight contact wire follows
    // the track height, while side poles and bracket wires cross the carriageway
    // at roughly Lisbon's observed 30–35 m support spacing. The trolley poles
    // in buildTramGeometry reach y 5.55, so the contact wire uses that height.
    const wireStep = 4;
    const supportStep = 32;
    let contact: { x: number; y: number; z: number; s: number } | undefined;
    for (let distance = 0; distance <= tramPath.length; distance += wireStep) {
      const point = tramPath.at(Math.min(distance, tramPath.length));
      const inFocus =
        Math.abs(point.x - focus.x) <= radius && Math.abs(point.z - focus.z) <= radius;
      if (!inFocus) {
        contact = undefined;
        continue;
      }
      const ground = terrain.getHeightAt(point.x, point.z);
      if (ground === undefined) {
        contact = undefined;
        continue;
      }
      const end = { x: point.x, y: ground + 5.55, z: point.z, s: distance };
      if (contact && end.s - contact.s <= wireStep * 1.5) {
        overheadKit.beam(contact, end, 0.036, 0.036, "#202624");
      }
      contact = end;
    }

    for (let distance = 10; distance < tramPath.length; distance += supportStep) {
      const point = tramPath.at(distance);
      if (Math.abs(point.x - focus.x) > radius || Math.abs(point.z - focus.z) > radius) continue;
      const ground = terrain.getHeightAt(point.x, point.z);
      if (ground === undefined) continue;
      const side = Math.floor(distance / supportStep) % 2 === 0 ? 1 : -1;
      const lateral = side * 4.1;
      const px = point.x - point.tz * lateral;
      const pz = point.z + point.tx * lateral;
      const poleGround = terrain.getHeightAt(px, pz);
      if (poleGround === undefined || Math.abs(poleGround - ground) > 2.8) continue;
      const top = { x: px, y: poleGround + 6.26, z: pz };
      const contactPoint = { x: point.x, y: ground + 5.55, z: point.z };
      overheadKit.beam({ x: px, y: poleGround + 0.04, z: pz }, top, 0.11, 0.11, "#343b38");
      overheadKit.beam(top, contactPoint, 0.033, 0.033, "#202624");
      overheadKit.beam(
        { x: px, y: poleGround + 5.86, z: pz },
        { x: point.x, y: ground + 5.48, z: point.z },
        0.022,
        0.022,
        "#262c2a",
      );
      overheadKit.box(px, poleGround + 0.18, pz, 0.16, 0.18, 0.16, 0, "#2b3230");
      overheadKit.box(point.x, ground + 5.55, point.z, 0.07, 0.045, 0.07, 0, "#c7c1aa");
      // Opposite wall/pole span: the slight sag is what makes the wire legible
      // against plaster at street level.
      const opposite = -side * 5.2;
      const ox = point.x - point.tz * opposite;
      const oz = point.z + point.tx * opposite;
      const otherGround = terrain.getHeightAt(ox, oz);
      if (otherGround !== undefined && Math.abs(otherGround - ground) < 2.8) {
        const a = { x: px, y: poleGround + 6.08, z: pz };
        const b = { x: ox, y: otherGround + 6.02, z: oz };
        const mid = {
          x: (a.x + b.x) / 2,
          y: (a.y + b.y) / 2 - 0.19,
          z: (a.z + b.z) / 2,
        };
        overheadKit.beam(a, mid, 0.022, 0.022, "#202624");
        overheadKit.beam(mid, b, 0.022, 0.022, "#202624");
        overheadKit.beam(mid, contactPoint, 0.016, 0.016, "#202624");
      }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    // Rails lie in the street, so they are lit as if level.
    const normals = new Float32Array(positions.length);
    for (let i = 1; i < normals.length; i += 3) normals[i] = 1;
    geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
    rails.geometry.dispose();
    rails.geometry = geometry;
    overhead.geometry.dispose();
    overhead.geometry = overheadKit.build();
    railFocus = focus;
    railMissing = missing;
    railDecks = terrain.deckCount?.(focus, radius) ?? 0;
  }

  // ---- Per-frame -----------------------------------------------------------
  let ride: { line: Line; vehicle: Vehicle } | undefined;
  let vehicleFocus: Vec2 | undefined;
  let waterSeconds = 0;
  const bellListeners: ((position: Vec3, line: string) => void)[] = [];
  const bells = new Map<LineCar, number>();

  function placeVehicle(line: Line, vehicle: Vehicle, focus: Vec2) {
    const { car, group } = vehicle;
    const near = Math.hypot(car.x - focus.x, car.z - focus.z);
    const drawDistance = line.kind === "ferry" ? 2600 : 650;
    if (line.kind === "ferry") {
      vehicle.y = WATER_Y + Math.sin(waterSeconds / 1.3 + car.distance * 0.01) * 0.12;
      vehicle.pitch = 0;
      if (vehicle.ferry) {
        const { body, lights, wake } = vehicle.ferry;
        const model = near < 350 ? ferryGeometry : distantFerry;
        body.geometry = model.body;
        lights.geometry = model.lights;
        positionWake(wake, car.speed, vehicle.y, near);
      }
    } else {
      const ground = terrain.getHeightAt(car.x, car.z);
      if (ground === undefined) {
        group.visible = false;
        vehicle.body?.remove();
        vehicle.body = undefined;
        return;
      }
      const axleReach = line.kind === "tram" ? 1.3 : 1.75;
      const fx = -Math.sin(car.heading) * axleReach;
      const fz = -Math.cos(car.heading) * axleReach;
      const front = terrain.getHeightAt(car.x + fx, car.z + fz) ?? ground;
      const back = terrain.getHeightAt(car.x - fx, car.z - fz) ?? ground;
      vehicle.y = (front + back) / 2 + 0.1;
      vehicle.pitch = Math.atan2(front - back, axleReach * 2);
    }
    group.visible = near < drawDistance;
    if (!vehicle.sculpt && near < SCULPT_LOAD_M[line.kind]) {
      vehicle.sculpt = sculpts.car(line.model);
      if (vehicle.sculpt) {
        group.remove(...vehicle.standIn);
        if (line.kind === "ferry") reflectInRiver(vehicle.sculpt.object);
        group.add(vehicle.sculpt.object);
      }
    }
    group.position.set(car.x, vehicle.y, car.z);
    // A funicular never turns round: its -Z end always points downhill.
    const uphill = line.kind === "funicular" && car.direction > 0;
    const pitch = uphill ? -vehicle.pitch : vehicle.pitch;
    group.rotation.set(pitch, car.heading + (uphill ? Math.PI : 0), 0);
    vehicle.sculpt?.level(pitch);
    const wantsBody = physics && near < 260 && line.kind !== "ferry";
    if (wantsBody && !vehicle.body)
      vehicle.body = physics.addKinematicBox(line.halfWidth, line.halfHeight, line.halfLength);
    if (!wantsBody && vehicle.body) {
      vehicle.body.remove();
      vehicle.body = undefined;
    }
    vehicle.body?.set({ x: car.x, y: vehicle.y + 0.15, z: car.z }, car.heading, vehicle.pitch);
    return vehicle.y;
  }

  function placeAtStop(line: Line, stopped: Vehicle) {
    const { car } = stopped;
    const focus = ride ? car : (vehicleFocus ?? car);
    let y: number | undefined;
    for (const vehicle of line.vehicles) {
      const height = placeVehicle(line, vehicle, focus);
      if (vehicle === stopped) y = height;
    }
    return {
      position: { x: car.x, y, z: car.z },
      landing: car.station && line.landing?.get(car.station.id),
      heading: car.heading,
    };
  }

  // The ship stops offshore. Measure passenger access from the quay, independently
  // of vessel length, travel direction and the offsets of the two shipping lanes.
  const piers = ferries.flatMap((line) =>
    [...(line.landing ?? [])].map(([id, land]) => ({ line, id, land })),
  );
  function nearbyPier(p: Vec2) {
    return piers.find(({ land }) => Math.hypot(p.x - land.x, p.z - land.z) <= 30);
  }

  return {
    lines: linesList,
    tramPlatforms,
    get tramCars() {
      return tram.service.cars;
    },
    get riding() {
      return ride !== undefined;
    },
    /** `line` is the label of the service whose car rang. */
    onBell(listener: (position: Vec3, line: string) => void) {
      bellListeners.push(listener);
    },
    /**
     * Advances every line. `obstacles` are the things trams must not run
     * through (the player, on foot or driving); `traffic` are AI cars, people and
     * abandoned cars, which trams wait for and then nudge past. `lamps` lights headlamps and destination boxes.
     */
    update(
      seconds: number,
      focus: Vec3,
      obstacles: readonly (TrackObstacle | StreetBody)[],
      lamps = 0,
      traffic: readonly (TrackObstacle | StreetBody)[] = [],
      surfaceSeconds = waterSeconds + seconds,
    ) {
      vehicleFocus = focus;
      waterSeconds = surfaceSeconds;
      wakeAssets.foam.offset.y = (-waterSeconds * 0.86) % 1;
      materials.wake.opacity = 0.93 - 0.58 * lamps;
      materials.lights.emissiveIntensity = 0.15 + lamps * 2.2;
      sculpts.setLamps(lamps);
      const firm = obstacles.map(onTrack);
      const soft = traffic.map(onTrack);
      for (const line of linesList) {
        // The service integrates at most 0.1 s at a time: split longer frames so
        // that the timetable never falls behind the game clock.
        advanceService(
          seconds,
          (step) => {
            if (line.kind === "ferry") line.service.step(step);
            else line.service.step(step, firm, soft);
          },
          1,
        );
        for (const vehicle of line.vehicles) {
          placeVehicle(line, vehicle, focus);
          if (vehicle.arc) {
            const { mesh, phase } = vehicle.arc;
            const size = contactArc(
              surfaceSeconds,
              phase,
              vehicle.car.speed,
              lamps,
              reducedFlashing(),
            );
            mesh.visible = size > 0;
            if (mesh.visible) mesh.scale.setScalar(size);
          }
          const rung = bells.get(vehicle.car) ?? 0;
          if (vehicle.car.bells > rung) {
            bells.set(vehicle.car, vehicle.car.bells);
            if (Math.hypot(vehicle.car.x - focus.x, vehicle.car.z - focus.z) < 80)
              for (const listener of bellListeners)
                listener({ x: vehicle.car.x, y: vehicle.y, z: vehicle.car.z }, line.label);
          }
        }
      }
      railTimer += seconds;
      if (
        !railFocus ||
        Math.hypot(focus.x - railFocus.x, focus.z - railFocus.z) > 120 ||
        (railTimer > 1.5 &&
          (railMissing > 0 || (terrain.deckCount?.(railFocus, RAIL_RADIUS_M) ?? 0) !== railDecks))
      ) {
        railTimer = 0;
        buildRails({ x: focus.x, z: focus.z });
      }
    },
    /** Name of the service while a pedestrian is waiting on a quay. */
    ferryAt(p: Vec2) {
      return nearbyPier(p)?.line.label;
    },
    /** Vehicle the player can board from `p` right now, with a HUD label. */
    boardable(p: Vec2) {
      const pier = nearbyPier(p);
      for (const line of linesList) {
        if (line.kind === "ferry" && pier?.line !== line) continue;
        for (const vehicle of line.vehicles) {
          const { car } = vehicle;
          // Nobody boards a car held up mid-street, between stops, or a ferry
          // standing off where there is no quay.
          if (!canStepOff(line, car)) continue;
          if (line.kind === "ferry") {
            if (car.station?.id !== pier?.id) continue;
            // A berthed hull can pass within the broad quay-access radius.
            // Never offer boarding to a point that is physically inside it.
            const dx = p.x - car.x;
            const dz = p.z - car.z;
            const forwardX = -Math.sin(car.heading);
            const forwardZ = -Math.cos(car.heading);
            const along = dx * forwardX + dz * forwardZ;
            const side = dx * forwardZ - dz * forwardX;
            if (Math.abs(along) < line.halfLength + 0.8 && Math.abs(side) < line.halfWidth + 0.8)
              continue;
          } else if (Math.hypot(p.x - car.x, p.z - car.z) >= line.halfLength + 5) continue;
          const toward = headsign(line, car);
          const roundTrip = line.landing?.size === 1;
          return {
            label:
              line.kind === "ferry" ? line.label : line.label + (toward ? ` → ${toward.name}` : ""),
            roundTrip,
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
    /** Drives the service clock in fixed steps for route checks. */
    advanceToStop(lineKey: string, stopId: string, destination?: string) {
      const line = linesList.find(({ key }) => key === lineKey);
      if (!line || (ride && ride.line !== line)) return undefined;
      const vehicles = ride ? [ride.vehicle] : line.vehicles;
      for (let step = 0; step < 15_000; step++) {
        const stopped = vehicles.find(
          ({ car }) =>
            car.station?.id === stopId && (!destination || headsign(line, car)?.id === destination),
        );
        if (stopped) return placeAtStop(line, stopped);
        line.service.step(0.1);
      }
      return undefined;
    },
    placeRiddenStop() {
      return ride?.vehicle.car.station ? placeAtStop(ride.line, ride.vehicle) : undefined;
    },
    /** Street-running trams, including boarding state and their traffic footprint. */
    streetVehicles: (visibleOnly = true) => onStreet(tram, visibleOnly),
    /** Funicular cars, which cross streets that AI traffic also uses. */
    funicularVehicles: (visibleOnly = true) => [
      ...onStreet(gloria, visibleOnly),
      ...onStreet(lavra, visibleOnly),
    ],
    dispose() {
      for (const line of linesList) for (const v of line.vehicles) v.body?.remove();
      scene.remove(root);
      sculpts.dispose();
      sparkGeometry.dispose();
      tramGeometry.glazing.dispose();
      wakeAssets.geometry.dispose();
      wakeAssets.foam.dispose();
      for (const g of [tramGeometry, ferryGeometry, distantFerry, funicularGeometry]) {
        g.body.dispose();
        g.lights.dispose();
      }
      rails.geometry.dispose();
      overhead.geometry.dispose();
      for (const m of Object.values(materials)) m.dispose();
    },
  };

  function onStreet(line: Line, visibleOnly: boolean) {
    return line.vehicles
      .filter((vehicle) => !visibleOnly || vehicle.group.visible)
      .map(({ car, y }) => ({
        id: car.id,
        position: { x: car.x, y, z: car.z },
        velocity: {
          x: -Math.sin(car.heading) * car.speed,
          y: 0,
          z: -Math.cos(car.heading) * car.speed,
        },
        kind: "tram" as const,
        halfLength: line.kind === "funicular" ? 4.4 : line.halfLength,
        halfWidth: line.halfWidth,
        station: car.station?.id,
        heading: car.heading,
      }));
  }

  /** Doors open at a stop and, for a ferry, a quay to step onto. */
  function canStepOff(line: Line, car: LineCar) {
    if (!car.doorOpen || car.speed >= 0.3) return false;
    return line.kind !== "ferry" || (!!car.station && !!line.landing?.has(car.station.id));
  }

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

  /** The nearest standing room to the doors, on the kerb side where there is any. */
  function besideCar(
    line: Line,
    car: LineCar,
    outside: number,
    clear: (point: Vec2) => boolean = () => true,
  ) {
    const right = { x: Math.cos(car.heading), z: -Math.sin(car.heading) };
    const at = (side: number, along: number) => ({
      x: car.x + right.x * side + right.z * along,
      z: car.z + right.z * side - right.x * along,
    });
    const roomy = (p: Vec2) =>
      [0, 1, 2, 3, 4, 5, 6, 7].every((i) =>
        clear({
          x: p.x + Math.cos((i * Math.PI) / 4) * 0.45,
          z: p.z + Math.sin((i * Math.PI) / 4) * 0.45,
        }),
      );
    const end = line.halfLength + 1;
    for (const step of [1.3, 0.75])
      for (const along of [0, 0.4, -0.4, 0.8, -0.8].map((share) => share * line.halfLength))
        for (const side of [outside, -outside]) {
          const p = at((line.halfWidth + step) * side, along);
          if (roomy(p)) return p;
        }
    // Walls on both sides: off the platform at the back, then at the front.
    for (const along of [-end, end]) if (roomy(at(0, along))) return at(0, along);
    return at((line.halfWidth + 1.3) * outside, 0);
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
    const landing = () => car.station && line.landing?.get(car.station.id);
    const roundTrip = line.landing?.size === 1;
    const deckY = line.kind === "ferry" ? 2.6 : 1.0;
    return {
      kind: line.kind,
      label: line.label,
      position: { x: car.x, y: vehicle.y + deckY, z: car.z },
      heading: car.heading,
      pitch: vehicle.pitch,
      speedMps: car.speed,
      canAlight: canStepOff(line, car),
      roundTrip,
      nextStop: roundTrip
        ? stations.find((s) => line.landing?.has(s.id))?.name
        : (car.station?.name ?? ahead?.name),
      destination: headsign(line, car)?.id,
      camera:
        line.kind === "ferry"
          ? { distance: 42, height: 12 }
          : line.kind === "tram"
            ? { distance: 12, height: 5.5 }
            : { distance: 10, height: 5 },
      cab:
        line === tram
          ? {
              get driving() {
                return car.manual !== undefined;
              },
              toggle() {
                car.manual = car.manual === undefined ? 0 : undefined;
                if (car.manual === undefined) {
                  car.lastStation = car.station;
                  car.station = undefined;
                  car.doorOpen = false;
                }
              },
              throttle(value) {
                if (car.manual !== undefined) car.manual = value;
              },
              bell() {
                car.bells++;
              },
            }
          : undefined,
      alight: (clear) => {
        if (!canStepOff(line, car)) return undefined;
        if (line.kind === "ferry") {
          const land = landing();
          if (!land) return undefined;
          ride = undefined;
          const y = terrain.getHeightAt(land.x, land.z) ?? 1;
          // The berthed ship points up the approach towards the quay. Keep
          // that heading so the passenger faces inland at either end.
          return { position: { x: land.x, y, z: land.z }, heading: car.heading };
        }
        if (car.manual !== undefined) {
          car.manual = undefined;
          car.lastStation = car.station;
          car.station = undefined;
          car.doorOpen = false;
        }
        // Step off on the kerb side. A funicular car keeps its own track both
        // ways, so its kerb is on the left when it comes back.
        const outside = car.lane === 0 ? 1 : Math.sign(car.lane) * car.direction;
        const { x, z } = besideCar(line, car, outside, clear);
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
