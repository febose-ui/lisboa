import {
  BoxGeometry,
  BufferGeometry,
  CapsuleGeometry,
  ConeGeometry,
  CylinderGeometry,
  Euler,
  Group,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  SphereGeometry,
  Vector3,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Vec2 } from "../contracts";

/**
 * OSM way/663318739 maps the equestrian monument to D. José I (Machado de
 * Castro, 1775) as a `building=yes` footprint. Its centroid replaces that
 * footprint with an original low-poly monument; the rider faces the Tagus.
 */
export const DOM_JOSE_STATUE = {
  osmId: "way/663318739",
  centre: { x: 2.62, z: 10.39 } satisfies Vec2,
  /** Overall height above the square, from the platform to the plume. */
  heightM: 14,
} as const;

type Part = [
  geometry: BufferGeometry,
  position: [number, number, number],
  rotation?: [number, number, number],
  scale?: [number, number, number],
];

function place([geometry, position, rotation = [0, 0, 0], scale = [1, 1, 1]]: Part) {
  const matrix = new Matrix4().compose(
    new Vector3(...position),
    new Quaternion().setFromEuler(new Euler(...rotation)),
    new Vector3(...scale),
  );
  const placed = geometry.index ? geometry.toNonIndexed() : geometry.clone();
  placed.applyMatrix4(matrix);
  for (const name of Object.keys(placed.attributes)) {
    if (name !== "position" && name !== "normal") placed.deleteAttribute(name);
  }
  geometry.dispose();
  return placed;
}

function merge(parts: Part[]) {
  const geometries = parts.map(place);
  const merged = mergeGeometries(geometries, false);
  for (const geometry of geometries) geometry.dispose();
  if (!merged) throw new Error("Statue parts could not be merged");
  merged.computeBoundingSphere();
  return merged;
}

/** Limestone pedestal and stepped oval platform. */
function stoneParts(): Part[] {
  const parts: Part[] = [];
  // Three oval steps, 15 m by 12.5 m at the base.
  [7.5, 6.9, 6.3].forEach((radius, step) => {
    parts.push([
      new CylinderGeometry(radius, radius, 0.36, 40),
      [0, 0.18 + step * 0.36, 0],
      undefined,
      [1, 1, 0.83],
    ]);
  });
  const top = 1.08;
  parts.push([new BoxGeometry(8.2, 1.1, 5.8), [0, top + 0.55, 0]]);
  parts.push([new BoxGeometry(7.4, 0.25, 5.1), [0, top + 1.22, 0]]);
  // Tapering shaft with a moulded cornice.
  parts.push([new BoxGeometry(5.0, 4.6, 3.2), [0, top + 3.65, 0]]);
  parts.push([new BoxGeometry(5.5, 0.32, 3.7), [0, top + 1.5, 0]]);
  parts.push([new BoxGeometry(5.7, 0.42, 3.9), [0, top + 6.08, 0]]);
  parts.push([new BoxGeometry(5.2, 0.3, 3.4), [0, top + 6.44, 0]]);
  // Allegorical groups at the east and west ends of the pedestal.
  for (const side of [-1, 1]) {
    const x = side * 3.55;
    parts.push([new BoxGeometry(1.7, 1.0, 3.6), [x, top + 1.7, 0]]);
    parts.push([
      new CapsuleGeometry(0.42, 1.5, 4, 10),
      [x, top + 3.0, 0.7],
      [0.12, 0, side * 0.18],
    ]);
    parts.push([new SphereGeometry(0.34, 10, 8), [x, top + 4.15, 0.75]]);
    parts.push([
      new CapsuleGeometry(0.4, 1.1, 4, 10),
      [x + side * 0.1, top + 2.65, -0.75],
      [-0.3, 0, side * 0.35],
    ]);
    parts.push([new SphereGeometry(0.32, 10, 8), [x + side * 0.35, top + 3.55, -0.95]]);
    parts.push([
      new BoxGeometry(1.2, 0.55, 2.2),
      [x + side * 0.15, top + 2.45, 0],
      [0, 0, side * 0.08],
    ]);
  }
  return parts;
}

/** Bronze relief, horse and rider. The horse rears its left foreleg over the serpents. */
function bronzeParts(): Part[] {
  const base = 7.6;
  const parts: Part[] = [];
  // Relief medallion on the river face and a plinth for the hooves.
  parts.push([
    new CylinderGeometry(0.95, 0.95, 0.12, 24),
    [0, 4.4, 1.66],
    [Math.PI / 2, 0, 0],
    [1, 1, 0.8],
  ]);
  parts.push([new BoxGeometry(3.6, 0.28, 1.6), [0, base + 0.14, 0]]);
  // Serpents coiled beneath the hooves.
  for (const [x, z, yaw] of [
    [-0.7, 0.9, 0.4],
    [0.6, 0.6, -0.8],
    [0.1, -0.7, 1.4],
  ] as const) {
    parts.push([new CapsuleGeometry(0.11, 1.4, 3, 6), [x, base + 0.38, z], [Math.PI / 2, 0, yaw]]);
  }
  const body = base + 2.05;
  parts.push([new CapsuleGeometry(0.72, 1.9, 6, 14), [0, body, 0.05], [Math.PI / 2 - 0.08, 0, 0]]);
  parts.push([new CapsuleGeometry(0.36, 1.05, 4, 10), [0, body + 0.85, 1.55], [0.62, 0, 0]]);
  parts.push([new BoxGeometry(0.38, 0.48, 0.95), [0, body + 1.45, 2.05], [0.75, 0, 0]]);
  parts.push([new BoxGeometry(0.12, 0.55, 0.85), [0, body + 1.28, 1.45], [0.6, 0, 0]]);
  // Legs: three planted, the near foreleg raised.
  const leg = (x: number, z: number, pitch: number, length: number, lift = 0) =>
    parts.push([
      new CylinderGeometry(0.14, 0.11, length, 8),
      [x, body - 0.55 - length / 2 + lift, z],
      [pitch, 0, 0],
    ]);
  leg(-0.34, -0.95, -0.12, 1.75);
  leg(0.34, -0.95, -0.12, 1.75);
  leg(0.34, 1.0, 0.05, 1.8);
  leg(-0.34, 1.25, -1.05, 1.25, 0.65);
  parts.push([new CapsuleGeometry(0.13, 1.2, 3, 6), [0, body - 0.1, -1.75], [-0.4, 0, 0]]);
  // Rider in armour with cloak and plumed hat.
  const seat = body + 0.85;
  parts.push([new CapsuleGeometry(0.34, 0.8, 4, 10), [0, seat + 0.62, 0.1], [0.08, 0, 0]]);
  parts.push([new BoxGeometry(1.05, 1.0, 0.18), [0, seat + 0.5, -0.32], [0.2, 0, 0]]);
  for (const side of [-1, 1]) {
    parts.push([
      new CapsuleGeometry(0.13, 0.8, 3, 8),
      [side * 0.45, seat + 0.05, 0.25],
      [0.9, 0, side * 0.15],
    ]);
    parts.push([
      new CapsuleGeometry(0.1, 0.55, 3, 8),
      [side * 0.4, seat + 0.75, 0.45],
      [1.1, 0, side * 0.3],
    ]);
  }
  parts.push([new CylinderGeometry(0.035, 0.035, 1.1, 6), [0.55, seat + 1.05, 0.75], [0.9, 0, 0]]);
  parts.push([new SphereGeometry(0.22, 12, 10), [0, seat + 1.32, 0.18]]);
  parts.push([new CylinderGeometry(0.42, 0.42, 0.08, 16), [0, seat + 1.5, 0.18]]);
  parts.push([new CylinderGeometry(0.22, 0.25, 0.22, 12), [0, seat + 1.62, 0.18]]);
  parts.push([new ConeGeometry(0.2, 0.75, 8), [0.05, seat + 2.05, 0.08], [-0.35, 0, 0.1]]);
  return parts;
}

export function buildDomJoseStatue(groundY: number) {
  const stone = new MeshStandardMaterial({ color: "#e4dccb", roughness: 0.82 });
  const bronze = new MeshStandardMaterial({ color: "#5f7d69", roughness: 0.55, metalness: 0.2 });
  const group = new Group();
  group.name = "landmark:dom-jose-i";
  for (const [geometry, material] of [
    [merge(stoneParts()), stone],
    [merge(bronzeParts()), bronze],
  ] as const) {
    const mesh = new Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  group.position.set(DOM_JOSE_STATUE.centre.x, groundY, DOM_JOSE_STATUE.centre.z);
  group.updateMatrixWorld(true);
  return {
    group,
    dispose() {
      for (const child of group.children) (child as Mesh).geometry.dispose();
      stone.dispose();
      bronze.dispose();
    },
  };
}
