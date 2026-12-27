import type { Scene } from "three";
import type { ChunkStreamer, GeoArea, RoadEdge, TerrainSampler, Vec2, Vec3 } from "../contracts";
import { insideBuilding } from "../game/placement";
import { PRACA_PLAZA, surveyDefinition, ARCO_DA_RUA_AUGUSTA } from "../world/landmarks";
import { pracaFurnitureLayout } from "../world/props";
import { pointInFootprint } from "../world/terrain/splat";
import { createFlock, createFlockMesh, type BirdThreat } from "./lisbon-birds";
import {
  createPracaLife,
  type PracaHazard,
  type PracaLife,
  type PracaSeat,
} from "./lisbon-praca-life";
import { DOM_JOSE_STATUE } from "./lisbon-statue";
import type { createPracaProps } from "./lisbon-praca-props";

type PracaProps = ReturnType<typeof createPracaProps>;

/** Tiles that cover Praça do Comércio; the square is only simulated once all are loaded. */
export const PRACA_TILES = ["-1,-1", "0,-1", "-1,0", "0,0"] as const;
const PRACA_CENTRE: Vec2 = PRACA_PLAZA.centre;
/** Beyond this distance from the square nobody is simulated there. */
const ACTIVE_RADIUS = 420;

const FOOT_CLASSES = new Set(["footway", "pedestrian", "path", "steps", "cycleway", "track"]);

export interface PracaProp {
  readonly x: number;
  readonly z: number;
  /** Keep-clear radius for people and birds. */
  readonly radius: number;
}

function segmentDistance(p: Vec2, a: Vec3, b: Vec3) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const l = dx * dx + dz * dz;
  const t = l > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / l)) : 0;
  return Math.hypot(p.x - a.x - dx * t, p.z - a.z - dz * t);
}

/** Bench seats: two per bench, facing out of the bench (its local +Z). */
export function pracaSeats(): PracaSeat[] {
  const arch = surveyDefinition(ARCO_DA_RUA_AUGUSTA);
  const layout = pracaFurnitureLayout({ ...PRACA_PLAZA, arch });
  const seats: PracaSeat[] = [];
  for (const bench of layout.benches) {
    const h = bench.heading ?? 0;
    for (const side of [-0.46, 0.46]) {
      seats.push({
        x: bench.x + Math.cos(h) * side + Math.sin(h) * 0.02,
        z: bench.z - Math.sin(h) * side + Math.cos(h) * 0.02,
        heading: Math.atan2(-Math.sin(h), -Math.cos(h)),
      });
    }
  }
  return seats;
}

/** Street furniture the crowd walks round. */
export function pracaFurnitureProps(): PracaProp[] {
  const arch = surveyDefinition(ARCO_DA_RUA_AUGUSTA);
  const layout = pracaFurnitureLayout({ ...PRACA_PLAZA, arch });
  return [
    ...layout.lamps.map(({ x, z }) => ({ x, z, radius: 0.9 })),
    ...layout.bins.map(({ x, z }) => ({ x, z, radius: 0.6 })),
    ...layout.bollards.map(({ x, z }) => ({ x, z, radius: 0.5 })),
    ...layout.kiosks.map(({ x, z }) => ({ x, z, radius: 3.2 })),
    ...layout.benches.map(({ x, z }) => ({ x, z, radius: 1.3 })),
  ];
}

/**
 * The open paving of the square: inside the mapped plaza, at least a lane
 * and a kerb away from every road and tram track, out of buildings and clear
 * of the statue, the arch piers and the furniture.
 */
export function pracaWalkable(
  plaza: GeoArea,
  roads: readonly RoadEdge[],
  buildings: Parameters<typeof insideBuilding>[0],
  props: readonly PracaProp[],
) {
  const { outer, holes } = plaza.footprint;
  const minX = Math.min(...outer.map((p) => p.x)) - 25;
  const maxX = Math.max(...outer.map((p) => p.x)) + 25;
  const minZ = Math.min(...outer.map((p) => p.z)) - 25;
  const maxZ = Math.max(...outer.map((p) => p.z)) + 25;
  const near = (p: Vec2) => p.x > minX && p.x < maxX && p.z > minZ && p.z < maxZ;
  const vehicleRoads = roads.filter(
    (road) => !FOOT_CLASSES.has(road.class) && !road.tunnel && road.points.some(near),
  );
  const buildingList = [...buildings].map((chunk) => ({
    bounds: chunk.bounds,
    buildings: chunk.buildings.filter((building) => building.footprint.outer.some(near)),
  }));
  return (point: Vec2) => {
    if (!pointInFootprint(outer, holes, point.x, point.z)) return false;
    const statue = DOM_JOSE_STATUE.centre;
    if (Math.hypot(point.x - statue.x, point.z - statue.z) < 11) return false;
    for (const prop of props)
      if (Math.hypot(point.x - prop.x, point.z - prop.z) < prop.radius) return false;
    for (const road of vehicleRoads) {
      const clearance = Math.max(1, road.lanes) * 1.7 + 1.4;
      for (let i = 1; i < road.points.length; i++) {
        if (segmentDistance(point, road.points[i - 1]!, road.points[i]!) < clearance) return false;
      }
    }
    return !insideBuilding(buildingList, point, 0.8);
  };
}

export interface PracaLifeHost {
  readonly life: PracaLife | undefined;
  update(
    dt: number,
    hour: number,
    focus: Vec3,
    vehicles: readonly PracaHazard[],
    walkers: readonly BirdThreat[],
    weatherScale?: number,
  ): void;
  render(focus: Vec2): number;
  readonly birds: { pigeons: number; airborne: number; gulls: number; scatters: number };
  readonly props: PracaProps | undefined;
}

/**
 * Owns the Praça life simulation and the birds, and rebuilds the walkable
 * grid when the square’s furniture changes.
 */
export function createPracaHost(
  scene: Scene,
  streamer: Pick<ChunkStreamer, "loaded">,
  terrain: Pick<TerrainSampler, "getHeightAt">,
  plaza: GeoArea | undefined,
  props?: PracaProps,
  /** Fraction of the hourly crowd to simulate (software renderers draw fewer people). */
  crowdScale = () => 1,
): PracaLifeHost {
  const height = (x: number, z: number) => terrain.getHeightAt(x, z) ?? 4;
  let life: PracaLife | undefined;
  let walkable: ((point: Vec2) => boolean) | undefined;
  let plannedProps: readonly PracaProp[] | undefined;
  const seats = pracaSeats();
  const arch = surveyDefinition(ARCO_DA_RUA_AUGUSTA);
  const sights = [arch.centre, DOM_JOSE_STATUE.centre];
  const pigeonMesh = createFlockMesh(scene, "pigeon", 96);
  const gullMesh = createFlockMesh(scene, "gull", 24);
  let pigeons: ReturnType<typeof createFlock> | undefined;
  const gulls = createFlock({
    count: 14,
    soar: 16,
    seed: 0x6011,
    height: (x, z) => Math.max(2, height(x, z)),
    spot: (random) => ({ x: -140 + random() * 320, z: 120 + random() * 260 }),
  });
  let cells: Vec2[] = [];

  function rebuild() {
    if (!plaza) return;
    // Both LODs carry identical footprints and roads. Height sampling stays
    // live. Changing the DEM resolution must not reset a crowd or rescan
    // thousands of walkable cells as each of the four tiles changes LOD.
    if (
      life &&
      plannedProps === props?.props &&
      (props?.built !== false || !PRACA_TILES.every((id) => streamer.loaded.get(id)?.lod === 0))
    )
      return;
    const chunks = PRACA_TILES.map((id) => streamer.loaded.get(id)).filter(
      (chunk) => chunk !== undefined,
    );
    if (chunks.length < PRACA_TILES.length) return;
    const roads = chunks.flatMap((chunk) => chunk.roads);
    const furniture = pracaFurnitureProps();
    // Terraces, stalls and parked cars are planned on the bare square first.
    if (props && !props.built) props.ensure(pracaWalkable(plaza, roads, chunks, furniture));
    plannedProps = props?.props;
    walkable = pracaWalkable(plaza, roads, chunks, [...furniture, ...(props?.props ?? [])]);
    const xs = plaza.footprint.outer.map((p) => p.x);
    const zs = plaza.footprint.outer.map((p) => p.z);
    const area = {
      bounds: {
        minX: Math.min(...xs),
        maxX: Math.max(...xs),
        minZ: Math.min(...zs),
        maxZ: Math.max(...zs),
      },
      walkable,
    };
    if (life) {
      life.clear();
    }
    const statue = DOM_JOSE_STATUE.centre;
    life = createPracaLife({
      area,
      height,
      seats: [...seats, ...(props?.seats ?? [])],
      sights,
      seed: 0x1755,
      hotspots: [
        // In front of the arch, round the statue, along the river edge and the terraces.
        { x: arch.centre.x, z: arch.centre.z + 30, radius: 26 },
        { x: statue.x, z: statue.z, radius: 24 },
        // The promenade line from the statue to the arch.
        { x: (statue.x + arch.centre.x) / 2, z: (statue.z + arch.centre.z) / 2 + 10, radius: 30 },
        { x: PRACA_CENTRE.x, z: area.bounds.maxZ - 12, radius: 40 },
        ...(props?.seats ?? [])
          .filter((_, i) => i % 8 === 0)
          .map(({ x, z }) => ({ x, z, radius: 9 })),
      ],
    });
    cells = [];
    for (let x = area.bounds.minX; x < area.bounds.maxX; x += 4)
      for (let z = area.bounds.minZ; z < area.bounds.maxZ; z += 4)
        if (walkable({ x, z })) cells.push({ x, z });
    pigeons = createFlock({
      count: 72,
      seed: 0xb1d,
      height,
      spot: (random) => cells[Math.floor(random() * cells.length)],
    });
  }

  return {
    get life() {
      return life;
    },
    get props() {
      return props;
    },
    get birds() {
      return {
        pigeons: pigeons?.birds.length ?? 0,
        airborne: pigeons?.airborne ?? 0,
        gulls: gulls.birds.length,
        scatters: pigeons?.scatters ?? 0,
      };
    },
    update(dt, hour, focus, vehicles, walkers, weatherScale = 1) {
      const near = Math.hypot(focus.x - PRACA_CENTRE.x, focus.z - PRACA_CENTRE.z) < ACTIVE_RADIUS;
      props?.update(dt, focus);
      if (!near) return;
      rebuild();
      // Fewer people after dark, and almost no pigeons on the ground at night.
      life?.update(
        dt,
        hour,
        vehicles,
        crowdScale() * weatherScale,
        walkers.map(({ position }) => position),
      );
      const threats: BirdThreat[] = [
        ...walkers,
        ...vehicles
          .filter((vehicle) => vehicle.speed > 1)
          .map((vehicle) => ({ position: vehicle.position, radius: 6 + vehicle.speed * 0.4 })),
      ];
      if (life)
        for (const person of life.agents())
          if (person.state.activity === "run")
            threats.push({ position: person.state.position, radius: 2.2 });
      pigeons?.update(dt, threats);
      gulls.update(dt);
    },
    render(focus) {
      const near = Math.hypot(focus.x - PRACA_CENTRE.x, focus.z - PRACA_CENTRE.z) < ACTIVE_RADIUS;
      if (!near || !pigeons) {
        pigeonMesh.mesh.count = 0;
        gullMesh.sync(gulls, focus, 400);
        return 0;
      }
      return pigeonMesh.sync(pigeons, focus) + gullMesh.sync(gulls, focus, 400);
    },
  };
}
