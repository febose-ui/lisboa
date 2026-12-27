import { Box3, InstancedMesh, Matrix4, Vector3, type Object3D } from "three";
import type { Vec2, Vec3, WorldChunk } from "../contracts";
import type { GameRuntime } from "./runtime";
import {
  ANY_ROAD,
  insideBuilding,
  insideWater,
  nearestRoad,
  roadsAround,
  safeGroundPoint,
} from "./placement";

/** Reach of the last resort: the closest usable street rather than no landing. */
const WIDE_SEARCH_M = 180;
/** The 25 de Abril deck stands about 80 m over the bed of the Tagus. */
const HIGHEST_DECK_M = 120;
/** Lower decks are streets on their own embankment, which `groundLanding` finds. */
const LOWEST_DECK_M = 4.4;

type Landing = { position: Vec3; heading: number; snapped: boolean };
type Visit = (visit: (object: Object3D) => void) => void;

/** Snapshot only nearby grounded instances at the requested destination. A
 * tree's crown should not make the entire patch of ground below it unusable. */
export function groundObstacles(visit: Visit, focus: Vec2) {
  const boxes: Box3[] = [];
  const transform = new Matrix4();
  const bounds = new Box3();
  const centre = new Vector3();
  visit((object) => {
    if (!(object instanceof InstancedMesh)) return;
    if (!object.geometry.boundingBox) object.geometry.computeBoundingBox();
    object.updateWorldMatrix(true, false);
    const tree = object.name.startsWith("vegetation:");
    for (let i = 0; i < object.count; i++) {
      object.getMatrixAt(i, transform);
      transform.premultiply(object.matrixWorld);
      centre.setFromMatrixPosition(transform);
      if ((centre.x - focus.x) ** 2 + (centre.z - focus.z) ** 2 > 40 ** 2) continue;
      if (tree) {
        const radius = Math.max(0.35, 0.42 * transform.getMaxScaleOnAxis());
        bounds.min.set(centre.x - radius, centre.y, centre.z - radius);
        bounds.max.set(centre.x + radius, centre.y + 4, centre.z + radius);
      } else {
        bounds.copy(object.geometry.boundingBox!).applyMatrix4(transform);
      }
      boxes.push(bounds.clone());
    }
  });
  return boxes;
}

/** Separating axes for the yawed chassis and a prop's world-space bounds. */
export function overlapsProp(base: Vec3, yaw: number, half: Vec3, prop: Box3) {
  if (prop.max.y < base.y + 0.12 || prop.min.y > base.y + half.y * 2) return false;
  const s = Math.sin(yaw),
    c = Math.cos(yaw);
  const x = (prop.min.x + prop.max.x) / 2 - base.x,
    z = (prop.min.z + prop.max.z) / 2 - base.z;
  const w = (prop.max.x - prop.min.x) / 2,
    d = (prop.max.z - prop.min.z) / 2;
  return (
    Math.abs(x) <= w + Math.abs(c) * half.x + Math.abs(s) * half.z &&
    Math.abs(z) <= d + Math.abs(s) * half.x + Math.abs(c) * half.z &&
    Math.abs(x * c - z * s) <= half.x + Math.abs(c) * w + Math.abs(s) * d &&
    Math.abs(x * s + z * c) <= half.z + Math.abs(s) * w + Math.abs(c) * d
  );
}

/** Run only on a teleport, travel or reset. Keep a valid requested pose, then
 * try along the nearest mapped road or, on foot, a short step around the prop. */
export function groundLanding(
  runtime: GameRuntime,
  point: Vec2,
  heading: number,
  vehicle: boolean,
  keepClear?: Vec2,
  chassis = runtime.play.motor?.spec.halfExtents,
): Landing | undefined {
  const { world, terrain, streamer, contacts, landmarks } = runtime;
  const chunks = [...streamer.loaded.values()];
  const waterLevel = world?.environment?.state.waterLevel;
  const dimensions = vehicle ? chassis : undefined;
  const half = dimensions
    ? { x: dimensions.x + 0.36, y: Math.max(0.85, dimensions.y + 0.35), z: dimensions.z + 0.7 }
    : { x: 0.46, y: 0.93, z: 0.46 };
  const margin = dimensions ? Math.max(1.6, half.x) : 0.46;
  const start = safeGroundPoint(chunks, point, heading, margin);
  const railCars = [
    ...(runtime.transit?.streetVehicles(false) ?? []),
    ...(runtime.transit?.funicularVehicles(false) ?? []),
    ...(runtime.bica?.obstacles ?? []),
  ];
  let anchor: Vec2 | undefined;
  let props: Box3[] = [];
  // A fixed 1.6 m radial margin rejects every car on the narrow approach
  // to Pinturas Martim. Only on the mapped centreline, check the actual
  // width along the chassis. Keep the full safety buffer for street props.
  // Off it, the four radial probes miss a corner under the bumpers.
  function fitsLane(p: Vec2, yaw: number) {
    if (!dimensions) return false;
    const c = Math.cos(yaw),
      s = Math.sin(yaw);
    const reach = dimensions.z + 0.15;
    const width = dimensions.x + 0.15;
    const steps = Math.ceil(reach);
    for (let i = -steps; i <= steps; i++) {
      const along = (i * reach) / steps;
      for (const side of [-width, 0, width]) {
        const sample = { x: p.x + c * side + s * along, z: p.z - s * side + c * along };
        if (insideBuilding(chunks, sample)) return false;
      }
    }
    return true;
  }
  function option(p: Vec2, yaw: number, onRoad = false): Landing | undefined {
    const { x, z } = p;
    const terrainY = terrain.getHeightAt(x, z);
    if (terrainY === undefined || (insideBuilding(chunks, p, margin) && !(onRoad && dimensions)))
      return;
    if (dimensions && !fitsLane(p, yaw)) return;
    // Load landmark physics before probing. Ferry and lookout decks can stand
    // several metres over a riverbed, but are still the intended landing.
    landmarks?.refresh(p);
    let y = terrainY;
    // Search down to the actual terrain. The normal two-metre walking probe
    // skips low pontoons when cast from four metres above the riverbed.
    const elevated = contacts?.deckSupport(x, z, terrainY + 4, 4);
    if (elevated && elevated.height > terrainY + 0.24 && elevated.height < terrainY + 4.8)
      y = elevated.height;
    if (waterLevel !== undefined && y < waterLevel + 0.05 && insideWater(chunks, p)) return;
    if (!anchor || (anchor.x - x) ** 2 + (anchor.z - z) ** 2 > 24 ** 2) {
      anchor = p;
      const focus = new Vector3(x, y, z);
      world?.details?.updateVegetation(p);
      // visitStreetProps expands the eye-to-target span by 14 m. Cover 40 m
      // so adjacent candidates share one snapshot including their bumpers.
      props = groundObstacles(
        (visit) => world?.visitStreetProps(focus, { x: x + 26, z }, visit),
        p,
      );
    }
    const position = { x, y, z };
    if (keepClear) {
      const dx = x - keepClear.x,
        dz = z - keepClear.z;
      const s = Math.sin(yaw),
        c = Math.cos(yaw);
      if (Math.abs(dx * c - dz * s) < half.x + 0.46 && Math.abs(dx * s + dz * c) < half.z + 0.46)
        return;
    }
    if (props.some((box) => overlapsProp(position, yaw, half, box))) return;
    for (const car of railCars) {
      const dx = x - car.position.x;
      const dz = z - car.position.z;
      if (Math.hypot(dx, dz) > car.halfLength + car.halfWidth + half.x + half.z) continue;
      const angle = car.heading ?? 0;
      const s = Math.sin(angle),
        c = Math.cos(angle);
      const local = { x: dx * c - dz * s, y: 0, z: dx * s + dz * c };
      const bounds = new Box3(
        new Vector3(-car.halfWidth, 0, -car.halfLength),
        new Vector3(car.halfWidth, 3, car.halfLength),
      );
      if (overlapsProp(local, yaw - angle, half, bounds)) return;
    }
    if (contacts?.overlapsLandmark(position, yaw, half)) return;
    // The statue and tower stream with their tiles, outside the landmark registry.
    if (contacts?.laneOpen) {
      const length = dimensions ? dimensions.z + 0.1 : half.z;
      const dx = Math.sin(yaw) * length;
      const dz = Math.cos(yaw) * length;
      if (
        !contacts.laneOpen(
          [
            { x: x - dx, y, z: z - dz },
            { x: x + dx, y, z: z + dz },
          ],
          dimensions ? dimensions.x + 0.1 : half.x,
        )
      )
        return;
    }
    // Off the mesh's round numbers, so the test never runs along an edge.
    if (landmarks?.encloses({ x: x + 0.013, y: y + 1.017, z: z + 0.011 })) return;
    return { position, heading: yaw, snapped: x !== point.x || z !== point.z };
  }
  const exact = option(start, start.heading);
  if (exact) return exact;
  const nearby = () => {
    for (const r of vehicle ? [3, 5, 8, 12] : [1, 2, 3, 5, 8, 12]) {
      for (let i = 0; i < 12; i++) {
        const a = (i * Math.PI) / 6;
        const found = option(
          { x: start.x + Math.cos(a) * r, z: start.z + Math.sin(a) * r },
          start.heading,
        );
        if (found) return found;
      }
    }
  };
  if (!vehicle) {
    const step = nearby();
    if (step) return step;
  }
  const road = nearestRoad(chunks, start, { groundOnly: true, maxDistance: vehicle ? 35 : 18 });
  if (road) {
    const yaw = Math.cos(road.heading - heading) < 0 ? road.heading + Math.PI : road.heading;
    for (const shift of [0, 3, -3, 6, -6, 9, -9, 12, -12]) {
      const p = { x: road.x - Math.sin(yaw) * shift, z: road.z - Math.cos(yaw) * shift };
      const found = option(p, yaw, true);
      if (found) return found;
    }
  }
  const step = vehicle ? nearby() : undefined;
  // A car parked beside somebody belongs beside them or nowhere.
  if (step || keepClear) return step;
  for (const { x, z, heading: along } of roadsAround(
    chunks,
    point,
    WIDE_SEARCH_M,
    vehicle ? undefined : ANY_ROAD,
  )) {
    const yaw = Math.cos(along - heading) < 0 ? along + Math.PI : along;
    const found = option({ x, z }, yaw, true);
    if (found) return found;
  }
}

/**
 * A pose on the bridge deck or viaduct at `level`, trying `offsets` along
 * (`z`) and across (`x`) the heading. Undefined where the deck is only a
 * graded street close to the ground, which `groundLanding` handles.
 */
export function deckLanding(
  { terrain, contacts, play }: GameRuntime,
  point: Vec2,
  heading: number,
  vehicle: boolean,
  { level, drop, offsets }: { level: number; drop: number; offsets: readonly Vec2[] },
): Landing | undefined {
  const surface = terrain.getHeightAt(point.x, point.z);
  if (!contacts || surface === undefined) return;
  const spec = vehicle ? play.motor?.spec.halfExtents : undefined;
  const half = spec
    ? { x: spec.x + 0.36, y: spec.y + 0.35, z: spec.z + 0.7 }
    : { x: 0.46, y: 0.93, z: 0.46 };
  const sin = Math.sin(heading);
  const cos = Math.cos(heading);
  for (const offset of offsets) {
    const x = point.x + cos * offset.x - sin * offset.z;
    const z = point.z - sin * offset.x - cos * offset.z;
    const deck = contacts.deckSupport(x, z, level, drop);
    if (!deck || deck.height < surface + LOWEST_DECK_M) continue;
    const position = { x, y: deck.height, z };
    if (!contacts.overlapsLandmark(position, heading, half))
      return { position, heading, snapped: offset.x !== 0 || offset.z !== 0 };
  }
}

const ALONG_DECK = [0, 4, -4, 8, -8, 14, -14, 20, -20].map((z) => ({ x: 0, z }));

/** Waypoints are corners of the road graph. True for a corner with no street on the ground. */
function isBridgeCorner(chunks: Iterable<WorldChunk>, point: Vec2, surface: number) {
  let raised = false;
  for (const { roads } of chunks)
    for (const { points, bridge, layer, tunnel, id, class: kind } of roads) {
      if (tunnel || kind === "path" || kind === "pedestrian") continue;
      const corner = points.find((p) => Math.hypot(p.x - point.x, p.z - point.z) < 0.5);
      if (!corner) continue;
      // The street behind an abutment meets the ramp at the ramp's height.
      if (!bridge && layer <= 0 && !id.startsWith("ramp:") && corner.y < surface + LOWEST_DECK_M)
        return false;
      raised = true;
    }
  return raised;
}

/**
 * Where fast travel puts somebody. A waypoint names a street without a height.
 * On a bridge's own corner, or where nothing but a bridge passes, land on its
 * deck instead of the river or the street below. `beside` is where the player stands when this is their car.
 */
export function travelLanding(
  runtime: GameRuntime,
  point: Vec2,
  heading: number,
  vehicle: boolean,
  beside?: Vec3,
): Landing | undefined {
  const { terrain, streamer, landmarks } = runtime;
  landmarks?.refresh(point);
  const surface = terrain.getHeightAt(point.x, point.z);
  if (surface === undefined) return;
  if (beside && beside.y > surface + LOWEST_DECK_M)
    return deckLanding(runtime, point, heading, vehicle, {
      level: beside.y + 0.5,
      drop: 1.5,
      offsets: [{ x: 0, z: 0 }],
    });
  const onStreet =
    !isBridgeCorner(streamer.loaded.values(), point, surface) &&
    nearestRoad(streamer.loaded.values(), point, {
      groundOnly: true,
      classes: ANY_ROAD,
      maxDistance: 4,
    });
  const deck =
    beside || onStreet
      ? undefined
      : deckLanding(runtime, point, heading, vehicle, {
          level: surface + HIGHEST_DECK_M,
          drop: HIGHEST_DECK_M,
          offsets: ALONG_DECK,
        });
  return deck ?? groundLanding(runtime, point, heading, vehicle, beside);
}
