import { bicaRails } from "../transit/lisbon/bica-rails";
import { advanceService } from "../transit/service-clock";
import { Group, Mesh, MeshStandardMaterial, type Scene } from "three";
import type { TrafficObstacle } from "../ai/traffic";
import type { GeoLine, Vec2, Vec3 } from "../contracts";
import type { StreetGround } from "../game/street-ground";
import type { KinematicHost } from "../transit/lisbon";
import { createTransitFollower, routeFromGeoLine, type TransitDirection } from "../transit";
import { buildBicaGeometry } from "../transit/lisbon/models";
import { createSculptLibrary, type SculptedCar } from "../transit/lisbon/sculpted";

export async function loadBica() {
  const response = await fetch(`${import.meta.env.BASE_URL}lisbon/bica.json`);
  if (!response.ok || !response.headers.get("content-type")?.includes("application/json")) return;
  const line = (await response.json()) as GeoLine;
  if (line.id !== "way/1378977865" || line.points.length < 2)
    throw new Error("Invalid Bica alignment");
  return line;
}

/**
 * The mapped track starts in the traffic of Largo do Calhariz and ends inside
 * the lower station. The car waits clear of both: where the hill begins, and a
 * car's length short of the portal.
 */
const HILL_START_M = 8;
const PORTAL_ROOM_M = 5;
/** Running surface of the rails above the paving (bica-rails.ts). */
const RAIL_TOP_M = 0.1;
/** Half the distance between the axles that carry the car. */
const AXLE_REACH_M = 1.75;
const SCULPT_LOAD_M = 260;
const HALF_LENGTH_M = 3.1;
const HALF_WIDTH_M = 1.18;

/** Cuts metres off both ends of a line, keeping the vertices in between. */
export function trimLine(line: GeoLine, start: number, end: number): GeoLine {
  const cut = (points: GeoLine["points"], metres: number) => {
    const rest = [...points];
    let left = Math.max(0, metres);
    while (rest.length > 1) {
      const [a, b] = rest as [Vec2, Vec2];
      const length = Math.hypot(b.x - a.x, b.z - a.z);
      if (length > left || rest.length === 2) {
        const t = length > 0 ? Math.min(1, left / length) : 0;
        rest[0] = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
        break;
      }
      left -= length;
      rest.shift();
    }
    return rest;
  };
  return { ...line, points: cut(cut(line.points, start).reverse(), end).reverse() };
}

export function createBica(
  scene: Scene,
  terrain: Pick<StreetGround, "getHeightAt" | "deckCount">,
  line: GeoLine,
  startNearby: boolean,
  options: { shadows?: boolean; lodScale?: () => number; physics?: KinematicHost | undefined } = {},
) {
  const route = routeFromGeoLine(trimLine(line, HILL_START_M, PORTAL_ROOM_M), {
    id: "bica",
    name: "Ascensor da Bica",
    mode: "funicular",
    provenance: "imported",
    source: {
      key: line.id,
      line: "Bica",
      mode: "funicular",
      name: "Ascensor da Bica",
      url: `https://www.openstreetmap.org/${line.id}`,
      license: "ODbL-1.0",
      attribution: "© OpenStreetMap contributors",
      verification: "verified",
      alignmentIncluded: true,
      notes: "Outdoor track from Largo do Calhariz to the lower station portal. Simulated service.",
    },
    stops: [
      { id: "calhariz", name: "Largo do Calhariz" },
      { id: "bica-portal", name: "Rua de São Paulo" },
    ],
    cruiseSpeedMps: 4.5,
    dwellSeconds: 14,
  });
  const follower = createTransitFollower({ route });
  follower.step(1 / 60);
  let holdAtStart = startNearby;
  // The rails surface where the car waits, not across the traffic in the square.
  const rails = bicaRails(scene, terrain, trimLine(line, HILL_START_M - HALF_LENGTH_M, 0).points);
  const geometry = buildBicaGeometry();
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.66 });
  const cabin = new Group();
  cabin.name = "Ascensor da Bica";
  cabin.visible = false;
  cabin.rotation.order = "YXZ";
  const standIn = new Mesh(geometry, material);
  standIn.receiveShadow = true;
  cabin.add(standIn);
  scene.add(cabin);
  const sculpts = createSculptLibrary({
    shadows: Boolean(options.shadows),
    ...(options.lodScale ? { lodScale: options.lodScale } : {}),
  });
  let sculpt: SculptedCar | undefined;
  let body: ReturnType<KinematicHost["addKinematicBox"]> | undefined;
  window.addEventListener("pagehide", (event) => {
    if (event.persisted) return;
    rails.dispose();
    body?.remove();
    sculpts.dispose();
    geometry.dispose();
    material.dispose();
  });

  /** Heading of the end that always points downhill: a funicular never turns round. */
  const downhill = (heading: number, direction: TransitDirection) =>
    direction === 1 ? heading : heading + Math.PI;

  /** The kerb stays on the same side of the street whichever way the car runs. */
  function platform(position: Vec3, heading: number, direction: TransitDirection) {
    const side = downhill(heading, direction);
    const x = position.x + Math.cos(side) * 2.15;
    const z = position.z - Math.sin(side) * 2.15;
    // The street can stand on a deck above the terrain: landing at any other
    // height would put the passenger underneath it.
    return { x, y: terrain.getHeightAt(x, z) ?? cabin.position.y, z };
  }
  return {
    get state() {
      return follower.state;
    },
    get start() {
      const { position, heading } = follower.state;
      // Begin behind the car so the view opens down the tracks, inside boarding range.
      return {
        x: position.x + Math.sin(heading) * 4.3 + Math.cos(heading) * 0.95,
        y: position.y,
        z: position.z + Math.cos(heading) * 4.3 - Math.sin(heading) * 0.95,
      };
    },
    nearby({ x, z }: Vec3) {
      const p = follower.state.position;
      return Math.hypot(x - p.x, z - p.z) < 5;
    },
    /** The car as something in the street for AI traffic, while it is in view. */
    get obstacles(): readonly TrafficObstacle[] {
      if (!cabin.visible) return [];
      const { position, heading, speedMps } = follower.state;
      return [
        {
          kind: "tram",
          position: { x: position.x, y: cabin.position.y, z: position.z },
          velocity: { x: -Math.sin(heading) * speedMps, y: 0, z: -Math.cos(heading) * speedMps },
          halfLength: HALF_LENGTH_M,
          halfWidth: HALF_WIDTH_M,
          heading,
        },
      ];
    },
    /** `lamps` lights the headlamps: 0 by day, 1 after dusk. */
    step(deltaSeconds: number, focus: Vec3, lamps = 0) {
      rails.update(focus);
      sculpts.setLamps(lamps);
      if (!holdAtStart) advanceService(deltaSeconds, follower.step);
      const { position, heading, direction } = follower.state;
      const height = terrain.getHeightAt(position.x, position.z);
      const away = Math.hypot(focus.x - position.x, focus.z - position.z);
      cabin.visible = height !== undefined && away < 400;
      if (body && (!cabin.visible || away >= SCULPT_LOAD_M)) {
        body.remove();
        body = undefined;
      }
      if (height === undefined || !cabin.visible) return;
      const yaw = downhill(heading, direction);
      cabin.position.set(position.x, height, position.z);
      cabin.rotation.set(0, yaw, 0);
      if (!sculpt && away < SCULPT_LOAD_M) {
        sculpt = sculpts.car("bica");
        if (sculpt) cabin.remove(standIn).add(sculpt.object);
      }
      // Sit on the hillside: pitch by the ground under the two axles.
      const under = (sign: number) =>
        terrain.getHeightAt(
          position.x - sign * Math.sin(yaw) * AXLE_REACH_M,
          position.z - sign * Math.cos(yaw) * AXLE_REACH_M,
        ) ?? height;
      const front = under(1);
      const back = under(-1);
      cabin.position.y = (front + back) / 2 + RAIL_TOP_M;
      cabin.rotation.x = Math.atan2(front - back, AXLE_REACH_M * 2);
      sculpt?.level(cabin.rotation.x);
      if (options.physics && !body && away < SCULPT_LOAD_M)
        body = options.physics.addKinematicBox(HALF_WIDTH_M, 1.45, HALF_LENGTH_M);
      body?.set(cabin.position, yaw, cabin.rotation.x);
    },
    board() {
      if (!follower.board("player")) return false;
      if (holdAtStart) follower.depart();
      holdAtStart = false;
      return true;
    },
    alight() {
      if (!follower.alight("player")) return;
      const { position, heading, direction } = follower.state;
      return { position: platform(position, heading, direction), heading };
    },
  };
}
