import { BoxGeometry, Group, Mesh, MeshStandardMaterial, type Scene } from "three";
import type { GeoLine, TerrainSampler, Vec2, Vec3 } from "../contracts";
import {
  bicaCarYaw,
  bicaTrack,
  bicaTrackGeometry,
  HILL_START,
  pavingHeight,
  pavingNear,
  RAIL_TOP,
  sculptedBicaCar,
  type HeightAt,
} from "./lisbon-bica-car";
import { cityModels } from "./lisbon-models";
import { createTransitFollower, routeFromGeoLine } from "../transit";

export async function loadBica() {
  const response = await fetch(`${import.meta.env.BASE_URL}lisbon/bica.json`);
  if (!response.ok || !response.headers.get("content-type")?.includes("application/json")) return;
  const line = (await response.json()) as GeoLine;
  if (line.id !== "way/1378977865" || line.points.length < 2)
    throw new Error("Invalid Bica alignment");
  return line;
}

/** The mapped track ends inside the station; stop a car's length and a doorway short. */
const PORTAL_ROOM = 5;

export function shortenLine(line: GeoLine, metres: number): GeoLine {
  const points = [...line.points];
  let left = Math.max(0, metres);
  while (points.length >= 2) {
    const end = points.at(-1)!;
    const before = points.at(-2)!;
    const length = Math.hypot(end.x - before.x, end.z - before.z);
    if (length > left) {
      const share = left / length;
      points[points.length - 1] = {
        ...end,
        x: end.x + (before.x - end.x) * share,
        z: end.z + (before.z - end.z) * share,
      };
      break;
    }
    left -= length;
    if (points.length === 2) break;
    points.pop();
  }
  return { ...line, points };
}

/** The line without its level first metres in the square. */
function hillside(line: GeoLine): GeoLine {
  const uphill = { ...line, points: [...line.points].reverse() };
  return { ...line, points: [...shortenLine(uphill, HILL_START).points].reverse() };
}

export function createBica(
  scene: Scene,
  terrain: TerrainSampler,
  line: GeoLine,
  startNearby: boolean,
) {
  const route = routeFromGeoLine(hillside(shortenLine(line, PORTAL_ROOM)), {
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
  const cabin = new Group();
  cabin.name = "Ascensor da Bica";
  let track: Mesh | undefined;
  let pavingCheck = 0;
  let pavingKey: string | undefined;
  const bareGround = (x: number, z: number) => terrain.getHeightAt(x, z) ?? undefined;
  let groundAt: HeightAt = bareGround;
  function part(width: number, height: number, depth: number, y: number, color: number) {
    const mesh = new Mesh(
      new BoxGeometry(width, height, depth),
      new MeshStandardMaterial({ color }),
    );
    mesh.position.y = y;
    cabin.add(mesh);
    return mesh;
  }
  const car = cityModels.bica && sculptedBicaCar(cityModels.bica);
  if (car) cabin.add(car.object);
  else boxCar();
  cabin.visible = false;
  cabin.rotation.order = "YXZ";
  scene.add(cabin);

  function boxCar() {
    part(2.05, 0.27, 6.05, 0.22, 0x332d25);
    part(2.08, 1.24, 6.15, 0.93, 0xe7ae32);
    part(1.94, 0.72, 5.94, 1.9, 0x2a4651);
    part(2.17, 0.23, 6.24, 2.37, 0xeae0cd);
    part(2.22, 0.08, 6.31, 2.255, 0x443626);
    part(2.12, 0.075, 6.19, 1.51, 0xffefcf);
    part(2.12, 0.053, 6.19, 0.47, 0x573321);
    part(1.62, 0.21, 4.54, 2.54, 0x655549);
    for (const sign of [-1, 1]) {
      for (const z of [-2.47, 2.47]) {
        part(0.06, 1.46, 0.86, 0.98, 0x643d26).position.set(sign * 1.045, 0.98, z);
        part(0.07, 0.97, 0.61, 1.13, 0x253d43).position.set(sign * 1.048, 1.13, z);
      }
      for (const x of [-0.68, 0.68]) {
        part(0.24, 0.22, 0.11, 0.98, 0xffebc0).position.set(x, 0.98, sign * 3.1);
      }
      part(0.09, 0.74, 0.12, 1.9, 0xe8c876).position.z = sign * 2.99;
    }
    for (const z of [-2.93, -2, -1, 0, 1, 2, 2.93]) {
      part(2.01, 0.72, 0.13, 1.9, 0xe8c876).position.z = z;
    }
  }

  /**
   * The pavement side stays the same for the life of the line: a funicular car
   * never turns round, so the platform is always on the downhill right side.
   */
  function platform(position: Vec3, heading: number, direction: 1 | -1) {
    const side = direction === 1 ? heading : heading + Math.PI;
    return {
      x: position.x + Math.cos(side) * 2.15,
      y: 0,
      z: position.z - Math.sin(side) * 2.15,
    };
  }
  return {
    get state() {
      return follower.state;
    },
    /**
     * Opening view: uphill of the waiting cabin in the open square, looking past
     * it down the street. `parking` keeps the player's car clear of both.
     */
    get opening() {
      const { position, heading } = follower.state;
      const [top, next] = line.points as [Vec2, Vec2];
      /** Where the mapped line ends in the square, above the waiting car. */
      const square = { position: top, heading: Math.atan2(top.x - next.x, top.z - next.z) };
      const at = (
        uphill: number,
        right: number,
        from: { position: Vec2; heading: number } = { position, heading },
      ) => ({
        x: from.position.x + Math.sin(from.heading) * uphill + Math.cos(from.heading) * right,
        y: 0,
        z: from.position.z + Math.cos(from.heading) * uphill - Math.sin(from.heading) * right,
      });
      return {
        position: at(3.9, 1.45),
        heading: heading - 0.1,
        // Across the road at the far kerb, clear of both lanes and facing with the traffic.
        parking: { position: at(11.8, 5, square), heading: square.heading + Math.PI / 2 + 0.125 },
      };
    },
    get start() {
      return platform(follower.state.position, follower.state.heading, follower.state.direction);
    },
    nearby({ x, z }: Vec3) {
      const p = follower.state.position;
      return Math.hypot(x - p.x, z - p.z) < 5;
    },
    step(deltaSeconds: number, focus: Vec3) {
      if (!holdAtStart) follower.step(deltaSeconds);
      const { position, heading } = follower.state;
      const height = terrain.getHeightAt(position.x, position.z);
      cabin.visible =
        height !== undefined && Math.hypot(focus.x - position.x, focus.z - position.z) < 400;
      if (track) track.visible = cabin.visible;
      if (!cabin.visible) return;
      pavingCheck -= deltaSeconds;
      if (cityModels.bica && pavingCheck <= 0) {
        // Streets stream in and out; lay the rails again whenever they change.
        pavingCheck = 1;
        const paving = pavingNear(scene, line.points);
        if (paving.key !== pavingKey) {
          const next = pavingHeight(paving.meshes, line.points, bareGround);
          const geometry = bicaTrackGeometry(line.points, next);
          if (geometry) {
            pavingKey = paving.key;
            groundAt = next;
            if (track) {
              track.geometry.dispose();
              track.geometry = geometry;
            } else scene.add((track = bicaTrack(geometry)));
          }
        }
      }
      cabin.position.set(position.x, height ?? 0, position.z);
      // A funicular never turns round: the stepped car keeps its downhill end downhill.
      const yaw = cityModels.bica ? bicaCarYaw(heading, follower.state.direction) : heading;
      cabin.rotation.y = yaw;
      // Sit on the hillside: pitch by the ground under the two axles.
      const reach = 1.75;
      const under = (sign: number) =>
        groundAt(
          position.x - sign * Math.sin(yaw) * reach,
          position.z - sign * Math.cos(yaw) * reach,
        );
      const ahead = under(1);
      const behind = under(-1);
      if (cityModels.bica && ahead !== undefined && behind !== undefined) {
        cabin.position.y = (ahead + behind) / 2 + RAIL_TOP;
        cabin.rotation.x = Math.atan2(ahead - behind, reach * 2);
        car?.level(cabin.rotation.x);
      }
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
