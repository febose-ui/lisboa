import * as THREE from "three";
import type { GeoPoint, TerrainSampler, Vec2, WorldChunk } from "../../../contracts";
import { insideBuilding, nearestRoad } from "../../../game/placement";
import { makeCanvasTexture } from "../../../rendering/texture-factory";
import { MeshKit, kitMesh, type KitMaterials } from "./kit";
import type { Sculpts } from "./sculpts";

export function fuelName(point: GeoPoint) {
  if (point.tags.amenity !== "fuel") return;
  return (point.tags.brand || point.tags.name || point.tags.operator || "Combustível")
    .split(";")[0]!
    .trim()
    .toLocaleUpperCase("pt-PT");
}

export function stationSignPosition(point: Vec2, chunks: readonly WorldChunk[]) {
  const road = nearestRoad(chunks, point, { groundOnly: true, maxDistance: 75 });
  if (!road) return;
  const c = Math.cos(road.heading),
    s = Math.sin(road.heading);
  const side = (point.x - road.x) * c - (point.z - road.z) * s >= 0 ? 1 : -1;
  const shoulder = Math.max(4.2, road.edge.lanes * 1.65 + 1.6);
  const sides = road.distance < 1 ? [side, -side] : [side];
  for (const direction of sides)
    for (const extra of [0, 2, 5, 9, 12, 14, 16]) {
      for (const along of [0, 4, -4, 8, -8, 12, -12, 16, -16, 20, -20]) {
        const x = road.x + direction * (shoulder + extra) * c + along * s;
        const z = road.z - direction * (shoulder + extra) * s + along * c;
        if (insideBuilding(chunks, { x, z }, 1)) continue;
        const lane = nearestRoad(chunks, { x, z }, { groundOnly: true, maxDistance: 16 });
        if (lane && lane.distance < Math.max(3, lane.edge.lanes * 1.65 + 0.9)) continue;
        return { x, z, heading: road.heading };
      }
    }
}

export function buildStationSign(
  point: GeoPoint,
  chunks: readonly WorldChunk[],
  terrain: TerrainSampler,
  materials: KitMaterials,
  parts?: Sculpts,
) {
  const text = fuelName(point);
  const place = stationSignPosition(point.position, chunks);
  if (!text || !place) return;
  const { x, z, heading } = place;
  const y = terrain.getHeightAt(x, z);
  if (y === undefined) return;
  const canvas = document.createElement("canvas");
  canvas.width = 384;
  canvas.height = 144;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.fillStyle = "#223a4b";
  ctx.fillRect(0, 0, 384, 144);
  ctx.fillStyle = "#fff1bd";
  ctx.font = "bold 78px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, 192, 74, 358);
  const texture = makeCanvasTexture({ name: `fuel:${point.id}`, role: "color" }, canvas);
  const label = new THREE.MeshBasicMaterial({ map: texture });
  const face = new THREE.PlaneGeometry(1.55, 0.58);
  const group = new THREE.Group();
  group.name = `fuel:${point.id}`;
  group.position.set(x, y, z);
  group.rotation.y = heading;
  const sculpt = parts?.get("posto");
  let shape = sculpt;
  if (!shape) {
    const kit = new MeshKit();
    kit.box(0, 1.6, 0, 0.27, 1.6, 0.12, 0, "#415366");
    kit.box(0, 3.55, 0, 0.875, 0.525, 0.18, 0, "#243c4c");
    shape = kit.build();
  }
  group.add(kitMesh(shape, materials.paintwork, "posto"));
  for (const sign of [-1, 1]) {
    const mesh = new THREE.Mesh(face, label);
    mesh.position.set(0, 3.57, sign * 0.186);
    mesh.rotation.y = sign === 1 ? 0 : Math.PI;
    group.add(mesh);
  }
  const walls = new THREE.BoxGeometry(0.56, 3.15, 0.27).rotateY(heading).translate(x, y + 1.55, z);
  return {
    group,
    walls,
    dispose() {
      walls.dispose();
      label.dispose();
      face.dispose();
      texture.dispose();
      if (!sculpt) shape.dispose();
    },
  };
}
