import {
  BufferGeometry,
  ExtrudeGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  Shape,
  Vector2,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { GeoArea, TerrainSampler, Vec2 } from "../contracts";

/**
 * OSM maps the free-standing arcade columns of the Pombaline squares as
 * `building=pillar`. Extruded like houses they stood in the Praça as tiny
 * shuttered towers with doors. They are built here as plain limestone piers
 * with a moulded cap instead, at arcade height, and keep their colliders.
 */
export const PIER_HEIGHT = 7.3;

export function isPillar(area: GeoArea) {
  return area.tags.building === "pillar" || area.tags["building:part"] === "column";
}

function ringCentre(ring: readonly Vec2[]) {
  let x = 0;
  let z = 0;
  for (const point of ring) {
    x += point.x;
    z += point.z;
  }
  return { x: x / ring.length, z: z / ring.length };
}

/** Footprint shrunk or grown about its centre by `delta` metres. */
function offsetRing(ring: readonly Vec2[], delta: number) {
  const c = ringCentre(ring);
  return ring.map((p) => {
    const dx = p.x - c.x;
    const dz = p.z - c.z;
    const length = Math.hypot(dx, dz) || 1;
    return { x: p.x + (dx / length) * delta, z: p.z + (dz / length) * delta };
  });
}

function prism(ring: readonly Vec2[], bottom: number, top: number) {
  // Shape lives in XY; extrude along +Z, then rotate so +Z becomes +Y.
  const shape = new Shape(ring.map((p) => new Vector2(p.x, -p.z)));
  const geometry = new ExtrudeGeometry(shape, { depth: top - bottom, bevelEnabled: false });
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, bottom, 0);
  return geometry;
}

let material: MeshStandardMaterial | undefined;

export function buildPiers(
  pillars: readonly GeoArea[],
  terrain: TerrainSampler,
): { group: Group; dispose(): void } | undefined {
  const parts: BufferGeometry[] = [];
  for (const pillar of pillars) {
    const ring = pillar.footprint.outer;
    if (ring.length < 3) continue;
    const centre = ringCentre(ring);
    const ground = terrain.getHeightAt(centre.x, centre.z) ?? 0;
    const tagged = Number.parseFloat(pillar.tags.height ?? "");
    const height = Number.isFinite(tagged) && tagged > 2 && tagged < 12 ? tagged : PIER_HEIGHT;
    const base = ground - 0.6;
    parts.push(prism(offsetRing(ring, 0.08), base, ground + 0.45));
    parts.push(prism(ring, ground + 0.45, ground + height - 0.55));
    parts.push(prism(offsetRing(ring, 0.14), ground + height - 0.55, ground + height - 0.3));
    parts.push(prism(offsetRing(ring, 0.22), ground + height - 0.3, ground + height));
  }
  if (!parts.length) return undefined;
  const geometry = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  geometry.computeVertexNormals();
  material ??= new MeshStandardMaterial({ color: "#e4d8b8", roughness: 0.82 });
  const mesh = new Mesh(geometry, material);
  mesh.name = "lisbon:piers";
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  const group = new Group();
  group.name = "lisbon-piers";
  group.add(mesh);
  return {
    group,
    dispose() {
      geometry.dispose();
    },
  };
}
