import {
  BoxGeometry,
  BufferGeometry,
  Euler,
  Group,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Vec2 } from "../contracts";
import { CarvedStone } from "../world/landmarks/stone";
import type { FieldKind } from "../world/props";
import { cityModels } from "./lisbon-models";

/**
 * OSM way/663318739 maps the equestrian monument to D. José I (Machado de
 * Castro, 1775) as a `building=yes` footprint. The Blender sculpt
 * (tools/blender/monuments.py) stands on its centroid; the rider faces the Tagus.
 */
export const DOM_JOSE_STATUE = {
  osmId: "way/663318739",
  centre: { x: 2.62, z: 10.39 } satisfies Vec2,
  /** Overall height above the square, from the platform to the plume. */
  heightM: 14,
} as const;

function part(name: string): BufferGeometry | undefined {
  const mesh = cityModels.statue?.getObjectByName(name);
  return mesh instanceof Mesh ? (mesh.geometry as BufferGeometry) : undefined;
}

/** The monument at three levels of detail, or nothing when the model is missing. */
export function domJoseKind(finish: (material: MeshStandardMaterial) => MeshStandardMaterial) {
  const stone = finish(
    new MeshStandardMaterial({ color: "#e4dccb", roughness: 0.82, vertexColors: true }),
  );
  const bronze = finish(
    new MeshStandardMaterial({
      color: "#8fb3a0",
      roughness: 0.55,
      metalness: 0.2,
      vertexColors: true,
    }),
  );
  const pairs = ["", "-1", "-2"].map((level) => [part(`stone${level}`), part(`bronze${level}`)]);
  if (!pairs.every((pair): pair is [BufferGeometry, BufferGeometry] => pair.every(Boolean)))
    return undefined;
  const outline = mergeGeometries(
    pairs[1]!.map((geometry) => {
      const plain = new BufferGeometry().setIndex(geometry.getIndex());
      return plain.setAttribute("position", geometry.getAttribute("position"));
    }),
  );
  const kind: FieldKind = {
    name: "dom-jose-i",
    levels: pairs.map(([base, rider], level) => ({
      parts: [
        { geometry: base, material: stone },
        { geometry: rider, material: bronze },
      ],
      reach: [38, 130, Infinity][level]!,
    })),
    shadows: [{ geometry: outline, reach: Infinity }],
    radius: 11,
    middle: 7,
  };
  return kind;
}

/** Steps, pedestal and carved groups as plain blocks for the physics engine. */
export function domJoseCollision(groundY: number): Group | undefined {
  const plain = part("collider");
  if (!plain) return undefined;
  const group = new Group();
  group.name = "landmark:dom-jose-i:collision";
  group.position.set(DOM_JOSE_STATUE.centre.x, groundY, DOM_JOSE_STATUE.centre.z);
  group.add(new Mesh(plain));
  group.updateMatrixWorld(true);
  return group;
}

const STONE = "#d9d0bd";
const BRONZE = "#577666";

/** Original low-detail pedestal, horse and rider used when the sculpt is not loaded. */
export function domJoseFallbackKind(
  finish: (material: MeshStandardMaterial) => MeshStandardMaterial,
): FieldKind {
  const stone = new CarvedStone(0.025);
  const bronze = new CarvedStone(0.02);
  let y = 0;
  for (const [radius, height] of [
    [7.5, 0.36],
    [6.9, 0.36],
    [6.3, 0.36],
  ] as const) {
    stone.cylinder(
      radius,
      radius,
      height,
      12,
      { x: 0, y: y + height / 2, z: 0, scaleZ: 0.96 },
      STONE,
    );
    y += height;
  }
  const tiers: readonly (readonly [number, number, number, number])[] = [
    [4.1, 4.1, 1.08, 1.5],
    [4.02, 4.02, 1.5, 2.24],
    [2.72, 2.72, 2.24, 2.68],
    [2.4, 2.4, 2.68, 6.6],
    [2.52, 2.52, 6.6, 6.74],
    [2.86, 2.86, 6.74, 7.18],
    [2.96, 2.96, 7.18, 7.32],
    [2.5, 2.5, 7.32, 7.6],
  ];
  for (const [hx, hz, low, high] of tiers)
    stone.box(hx * 2, high - low, hz * 2, { x: 0, y: (low + high) / 2, z: 0 }, STONE);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      stone.box(0.44, 3.5, 0.24, { x: sx * 2.12, y: 4.5, z: sz * 2.9 }, "#e3dac7");
      stone.box(0.55, 0.24, 0.3, { x: sx * 2.12, y: 6.34, z: sz * 2.9 }, "#e3dac7");
    }
    // Allegorical stone groups at the two ends of the pedestal.
    const x = sx * 3.32;
    stone.sphere(1, { x, y: 3.15, z: 0.05, scaleX: 0.7, scaleY: 1.9, scaleZ: 1.02 }, STONE);
    stone.sphere(
      1,
      { x: x + sx * 0.15, y: 4.75, z: 0.22, scaleX: 0.34, scaleY: 0.48, scaleZ: 0.32 },
      STONE,
    );
    stone.box(1.35, 0.48, 1.15, { x, y: 1.25, z: 0 }, "#e3dac7");
  }
  // Flat plinth carrying the bronze.
  bronze.box(2.9, 0.28, 5.6, { x: 0, y: 7.74, z: 0 }, "#393f3a");
  const ground = 7.88;
  const grow = 1.17;
  const at = (x: number, py: number, z: number) => ({
    x: x * grow,
    y: ground + (py - ground) * grow,
    z: z * grow,
  });
  const ellipsoid = (x: number, py: number, z: number, rx: number, ry: number, rz: number) =>
    bronze.sphere(
      1,
      { ...at(x, py, z), scaleX: rx * grow, scaleY: ry * grow, scaleZ: rz * grow },
      BRONZE,
    );
  const limb = (
    a: readonly [number, number, number],
    b: readonly [number, number, number],
    radiusA: number,
    radiusB: number,
  ) => {
    const start = at(a[0], a[1], a[2]);
    const end = at(b[0], b[1], b[2]);
    const from = new Vector3(start.x, start.y, start.z);
    const to = new Vector3(end.x, end.y, end.z);
    const direction = to.clone().sub(from);
    const length = direction.length();
    const quaternion = new Quaternion().setFromUnitVectors(
      new Vector3(0, 1, 0),
      direction.normalize(),
    );
    const rotation = new Euler().setFromQuaternion(quaternion, "YXZ");
    const centre = from.add(to).multiplyScalar(0.5);
    bronze.cylinder(
      radiusB * grow,
      radiusA * grow,
      length,
      6,
      {
        x: centre.x,
        y: centre.y,
        z: centre.z,
        rotationX: rotation.x,
        rotationY: rotation.y,
        rotationZ: rotation.z,
      },
      BRONZE,
    );
  };
  // Horse, facing the river (+Z).
  ellipsoid(0, 9.25, -0.1, 0.8, 0.95, 1.7);
  ellipsoid(0, 9.42, 0.92, 0.73, 0.86, 0.82);
  ellipsoid(0, 9.31, -1.06, 0.74, 0.81, 0.9);
  limb([0, 9.88, 0.85], [0, 10.92, 1.49], 0.56, 0.32);
  ellipsoid(0, 11.09, 1.93, 0.32, 0.43, 0.66);
  limb([-0.17, 11.38, 1.66], [-0.25, 11.65, 1.53], 0.105, 0.025);
  limb([0.17, 11.38, 1.66], [0.25, 11.65, 1.53], 0.105, 0.025);
  for (const side of [-1, 1]) {
    limb([side * 0.44, 9.08, -1.02], [side * 0.5, 8.68, -1.52], 0.24, 0.14);
    limb([side * 0.5, 8.68, -1.52], [side * 0.51, 8.02, -1.4], 0.13, 0.085);
    limb([side * 0.51, 8.02, -1.4], [side * 0.5, 7.9, -1.43], 0.085, 0.15);
  }
  limb([-0.42, 9.15, 0.73], [-0.42, 8.68, 0.96], 0.23, 0.125);
  limb([-0.42, 8.68, 0.96], [-0.41, 7.99, 0.96], 0.12, 0.08);
  limb([-0.41, 7.99, 0.96], [-0.4, 7.9, 0.94], 0.085, 0.15);
  limb([0.42, 9.18, 0.73], [0.44, 9.58, 0.84], 0.23, 0.135);
  limb([0.44, 9.58, 0.84], [0.4, 9.73, 1.3], 0.125, 0.085);
  limb([0.4, 9.73, 1.3], [0.38, 9.5, 1.44], 0.085, 0.1);
  limb([0, 9.65, -1.74], [0, 9.16, -2.35], 0.15, 0.105);
  limb([0, 9.16, -2.35], [0, 8.3, -2.55], 0.105, 0.07);
  limb([0, 8.3, -2.55], [0, 7.95, -2.4], 0.07, 0.05);
  // Rider's saddle cloth, torso, cloak, helmet and plume.
  ellipsoid(0, 10.05, 0.02, 0.92, 0.26, 0.72);
  limb([0, 10.0, 0.04], [0, 11.38, 0.06], 0.4, 0.31);
  ellipsoid(0, 11.2, 0.03, 0.58, 0.32, 0.32);
  ellipsoid(0, 11.18, -0.38, 0.57, 0.88, 0.22);
  ellipsoid(0, 11.78, 0.1, 0.26, 0.31, 0.285);
  limb([0, 12.03, 0.1], [0, 12.4, 0.03], 0.19, 0.035);
  for (const side of [-1, 1]) {
    limb([side * 0.23, 10.26, 0.08], [side * 0.58, 10.0, 0.35], 0.19, 0.135);
    limb([side * 0.58, 10.0, 0.35], [side * 0.63, 9.58, 0.62], 0.125, 0.095);
    limb([side * 0.63, 9.58, 0.62], [side * 0.6, 9.43, 0.76], 0.1, 0.085);
  }
  limb([0.36, 11.27, 0.1], [0.58, 10.88, 0.47], 0.13, 0.1);
  limb([0.58, 10.88, 0.47], [0.57, 11.52, 0.64], 0.105, 0.085);
  limb([0.57, 10.82, 0.64], [0.59, 12.42, 0.82], 0.048, 0.035);
  bronze.sphere(0.09 * grow, at(0.59, 12.48, 0.83), BRONZE, 6, 4);
  limb([-0.36, 11.27, 0.1], [-0.56, 10.9, 0.49], 0.13, 0.1);
  limb([-0.56, 10.9, 0.49], [-0.27, 10.76, 0.67], 0.105, 0.08);
  // Serpents beneath the hooves.
  for (const [sx, sz] of [
    [-0.65, 0.45],
    [0.65, -0.3],
  ] as const)
    limb([sx - 0.5, 7.98, sz - 0.4], [sx + 0.45, 8.0, sz + 0.45], 0.08, 0.075);

  const stoneGeometry = stone.build()!;
  const bronzeGeometry = bronze.build()!;
  const stoneMaterial = finish(new MeshStandardMaterial({ vertexColors: true, roughness: 0.82 }));
  const bronzeMaterial = finish(
    new MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.22 }),
  );
  return {
    name: "dom-jose-i",
    levels: [0, 1, 2].map((level) => ({
      parts: [
        { geometry: stoneGeometry, material: stoneMaterial },
        { geometry: bronzeGeometry, material: bronzeMaterial },
      ],
      reach: [38, 130, Infinity][level]!,
    })),
    shadows: [],
    radius: 10,
    middle: 7,
  };
}

/** Plain stepped collision for the procedural monument. */
export function domJoseFallbackCollision(groundY: number): Group {
  const group = new Group();
  group.name = "landmark:dom-jose-i:collision";
  group.position.set(DOM_JOSE_STATUE.centre.x, groundY, DOM_JOSE_STATUE.centre.z);
  const parts = [
    new BoxGeometry(15, 1.1, 14.4).translate(0, 0.55, 0),
    new BoxGeometry(8.4, 6.5, 8.4).translate(0, 4.35, 0),
  ];
  const merged = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  if (merged) group.add(new Mesh(merged));
  group.updateMatrixWorld(true);
  return group;
}
