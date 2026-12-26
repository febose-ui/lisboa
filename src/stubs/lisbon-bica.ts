import { bicaRails } from "../transit/lisbon/bica-rails";
import { advanceService } from "../transit/service-clock";
import { Mesh, MeshStandardMaterial, type Scene } from "three";
import type { GeoLine, TerrainSampler, Vec3 } from "../contracts";
import { createTransitFollower, routeFromGeoLine } from "../transit";
import { buildBicaGeometry } from "../transit/lisbon/models";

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
  const rails = bicaRails(scene, terrain, line.points);
  const geometry = buildBicaGeometry();
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.66 });
  const cabin = new Mesh(geometry, material);
  cabin.name = "Ascensor da Bica";
  cabin.visible = false;
  cabin.receiveShadow = true;
  scene.add(cabin);
  window.addEventListener("pagehide", (event) => {
    if (event.persisted) return;
    rails.dispose();
    geometry.dispose();
    material.dispose();
  });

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
      const { position, heading } = follower.state;
      const kerb = platform(position, heading);
      // Begin behind the car so the view opens down the tracks, inside boarding range.
      return {
        x: kerb.x + Math.sin(heading) * 3.4,
        y: kerb.y,
        z: kerb.z + Math.cos(heading) * 3.4,
      };
    },
    nearby({ x, z }: Vec3) {
      const p = follower.state.position;
      return Math.hypot(x - p.x, z - p.z) < 5;
    },
    step(deltaSeconds: number, focus: Vec3) {
      rails.update(focus);
      if (!holdAtStart) advanceService(deltaSeconds, follower.step);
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
