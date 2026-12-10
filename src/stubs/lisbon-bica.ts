import { BoxGeometry, Group, Mesh, MeshStandardMaterial, type Scene } from "three";
import type { GeoLine, TerrainSampler, Vec3 } from "../contracts";
import { createTransitFollower, routeFromGeoLine } from "../transit";

export async function loadBica() {
  const response = await fetch(`${import.meta.env.BASE_URL}lisbon/bica.json`);
  if (!response.ok || !response.headers.get("content-type")?.includes("application/json")) return;
  const line = (await response.json()) as GeoLine;
  if (line.id !== "way/1378977865" || line.points.length < 2)
    throw new Error("Invalid Bica alignment");
  return line;
}

export function createBica(
  scene: Scene,
  terrain: TerrainSampler,
  line: GeoLine,
  startNearby: boolean,
) {
  const route = routeFromGeoLine(line, {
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
      { id: "bica-portal", name: "Bica station portal" },
    ],
    cruiseSpeedMps: 4.5,
    dwellSeconds: 14,
  });
  const follower = createTransitFollower({ route });
  follower.step(1 / 60);
  let holdAtStart = startNearby;
  const cabin = new Group();
  cabin.name = "Ascensor da Bica";
  function part(width: number, height: number, depth: number, y: number, color: number) {
    const mesh = new Mesh(
      new BoxGeometry(width, height, depth),
      new MeshStandardMaterial({ color }),
    );
    mesh.position.y = y;
    cabin.add(mesh);
    return mesh;
  }
  part(2.05, 0.27, 6.05, 0.22, 0x332d25);
  part(2.08, 1.24, 6.15, 0.93, 0xe7ae32);
  part(1.94, 0.72, 5.94, 1.9, 0x2a4651);
  part(2.17, 0.23, 6.24, 2.37, 0xeae0cd);
  for (const z of [-2, 0, 2]) {
    part(2.01, 0.72, 0.13, 1.9, 0xe8c876).position.z = z;
  }
  cabin.visible = false;
  scene.add(cabin);

  function platform(position: Vec3, heading: number) {
    return {
      x: position.x + Math.cos(heading) * 2.15,
      y: 0,
      z: position.z - Math.sin(heading) * 2.15,
    };
  }
  return {
    get state() {
      return follower.state;
    },
    get start() {
      return platform(follower.state.position, follower.state.heading);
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
      if (!cabin.visible) return;
      cabin.position.set(position.x, height ?? 0, position.z);
      cabin.rotation.y = heading;
    },
    board() {
      if (!follower.board("player")) return false;
      if (holdAtStart) follower.depart();
      holdAtStart = false;
      return true;
    },
    alight() {
      if (!follower.alight("player")) return;
      const { position, heading } = follower.state;
      return { position: platform(position, heading), heading };
    },
  };
}
