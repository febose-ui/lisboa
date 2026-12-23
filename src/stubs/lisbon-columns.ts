import {
  BoxGeometry,
  BufferGeometry,
  Euler,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { chunkIdAt, type ChunkId, type TerrainSampler, type Vec2 } from "../contracts";
import type { FieldKind } from "../world/props";
import { CarvedStone } from "../world/landmarks/stone";
import { cityModels } from "./lisbon-models";

/** The four sculpts in tools/blender/columns.py: height, and half the width of the lowest step. */
export const COLUMN_DESIGNS = {
  rossio: { tall: 27.5, half: 4.2 },
  obelisk: { tall: 30, half: 5.4 },
  marques: { tall: 40, half: 7 },
  pedestal: { tall: 12, half: 4 },
} as const;
export type ColumnDesign = keyof typeof COLUMN_DESIGNS;

export interface ColumnMonument {
  readonly osmId: string;
  readonly name: string;
  readonly design: ColumnDesign;
  readonly centre: Vec2;
  /** Turn about the vertical; 0 faces the river. */
  readonly heading: number;
  readonly scale: number;
}

/**
 * Monuments that OSM maps as `building=yes`: extruded, each became a small
 * house in the middle of its square. Centres are the footprints' centroids.
 */
export const COLUMN_MONUMENTS: readonly ColumnMonument[] = [
  {
    osmId: "way/663311597",
    name: "Dom Pedro IV",
    design: "rossio",
    centre: { x: -249.2, z: -686.2 },
    heading: 0,
    scale: 1,
  },
  {
    osmId: "way/663347630",
    name: "Aos Restauradores de 1640",
    design: "obelisk",
    centre: { x: -451.3, z: -903.9 },
    heading: 0,
    scale: 1,
  },
  {
    osmId: "way/822816252",
    name: "Marquês de Pombal",
    design: "marques",
    centre: { x: -1172.5, z: -1960.9 },
    heading: 0,
    scale: 1,
  },
  {
    osmId: "way/1197171793",
    name: "Duque de Saldanha",
    design: "pedestal",
    centre: { x: -721.8, z: -2902.9 },
    heading: 0,
    scale: 1.1,
  },
  {
    osmId: "way/1281287789",
    name: "Aos Heróis da Guerra Peninsular",
    design: "pedestal",
    centre: { x: -1025.7, z: -4517.9 },
    heading: 0,
    scale: 1.15,
  },
  {
    osmId: "way/1286594754",
    name: "Pedro Álvares Cabral",
    design: "pedestal",
    centre: { x: -1930.9, z: -910.4 },
    heading: 0,
    scale: 0.9,
  },
  {
    osmId: "way/1556554135",
    name: "Santo António",
    design: "pedestal",
    centre: { x: -643.1, z: -5048.7 },
    heading: 0,
    scale: 0.85,
  },
];

export const columnsIn = (id: ChunkId) =>
  COLUMN_MONUMENTS.filter(({ centre }) => chunkIdAt(centre) === id);

function part(design: ColumnDesign, name: string): BufferGeometry | undefined {
  const mesh = cityModels.columns?.getObjectByName(`${design}_${name}`);
  return mesh instanceof Mesh ? (mesh.geometry as BufferGeometry) : undefined;
}

/** One design at three levels of detail, or nothing when the model is missing. */
export function columnKind(
  design: ColumnDesign,
  finish: (material: MeshStandardMaterial) => MeshStandardMaterial,
): FieldKind | undefined {
  const pairs = ["", "-1", "-2"].map((level) => [
    part(design, `stone${level}`),
    part(design, `bronze${level}`),
  ]);
  if (!pairs.every((pair): pair is [BufferGeometry, BufferGeometry] => pair.every(Boolean)))
    return undefined;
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
  const outline = mergeGeometries(
    pairs[1]!.map((geometry) => {
      const plain = new BufferGeometry().setIndex(geometry.getIndex());
      return plain.setAttribute("position", geometry.getAttribute("position"));
    }),
  );
  const { tall } = COLUMN_DESIGNS[design];
  return {
    name: `column:${design}`,
    levels: pairs.map(([base, figures], level) => ({
      parts: [
        { geometry: base, material: stone },
        { geometry: figures, material: bronze },
      ],
      reach: [30 + tall, 110 + tall * 2, Infinity][level]!,
    })),
    shadows: [{ geometry: outline, reach: Infinity }],
    radius: tall * 0.62,
    middle: tall / 2,
  };
}

/** Stands on the lowest ground under its steps, so none of them floats on a slope. */
export function columnPlace(
  { design, centre, heading, scale }: ColumnMonument,
  terrain: TerrainSampler,
): Matrix4 {
  const half = COLUMN_DESIGNS[design].half * scale;
  const ground = [
    [0, 0],
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].flatMap(([x, z]) => terrain.getHeightAt(centre.x + x! * half, centre.z + z! * half) ?? []);
  return new Matrix4().compose(
    new Vector3(centre.x, ground.length ? Math.min(...ground) : 0, centre.z),
    new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), heading),
    new Vector3().setScalar(scale),
  );
}

/** Steps and pedestal as plain blocks for the physics engine. */
export function columnCollision({ osmId, design }: ColumnMonument, place: Matrix4) {
  const plain = part(design, "collider");
  if (!plain) return undefined;
  const solid = new Mesh(plain);
  solid.name = `landmark:${osmId}:collision`;
  solid.applyMatrix4(place);
  return solid;
}

const fallbackStone = "#d9d0bc";
const fallbackShade = "#c3bba8";
const fallbackBronze = "#577666";

type V3 = readonly [number, number, number];

function rod(kit: CarvedStone, from: V3, to: V3, radiusA: number, radiusB: number, color: string) {
  const a = new Vector3(...from);
  const b = new Vector3(...to);
  const direction = b.clone().sub(a);
  const length = direction.length();
  const rotation = new Euler().setFromQuaternion(
    new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), direction.normalize()),
    "YXZ",
  );
  const centre = a.add(b).multiplyScalar(0.5);
  kit.cylinder(
    radiusB,
    radiusA,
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
    color,
  );
}

function figure(
  kit: CarvedStone,
  x: number,
  base: number,
  z: number,
  scale: number,
  color: string,
  wings = false,
) {
  const s = scale;
  for (const side of [-1, 1])
    rod(
      kit,
      [x + side * 0.17 * s, base, z],
      [x + side * 0.16 * s, base + 0.88 * s, z],
      0.105 * s,
      0.085 * s,
      color,
    );
  rod(kit, [x, base + 0.82 * s, z], [x, base + 1.57 * s, z], 0.245 * s, 0.215 * s, color);
  kit.sphere(0.21 * s, { x, y: base + 1.78 * s, z }, color, 7, 5);
  rod(
    kit,
    [x + 0.19 * s, base + 1.49 * s, z],
    [x + 0.45 * s, base + 1.22 * s, z],
    0.085 * s,
    0.06 * s,
    color,
  );
  rod(
    kit,
    [x - 0.19 * s, base + 1.49 * s, z],
    [x - 0.43 * s, base + 1.18 * s, z],
    0.085 * s,
    0.06 * s,
    color,
  );
  if (wings) {
    for (const side of [-1, 1]) {
      rod(
        kit,
        [x + side * 0.17 * s, base + 1.48 * s, z],
        [x + side * 0.78 * s, base + 1.95 * s, z - 0.08 * s],
        0.075 * s,
        0.04 * s,
        color,
      );
      rod(
        kit,
        [x + side * 0.3 * s, base + 1.55 * s, z],
        [x + side * 0.92 * s, base + 1.46 * s, z - 0.1 * s],
        0.065 * s,
        0.025 * s,
        color,
      );
    }
  }
}

function tiers(
  stone: CarvedStone,
  levels: readonly (readonly [number, number, number])[],
  color = fallbackStone,
) {
  for (const [half, low, high] of levels)
    stone.box(half * 2, high - low, half * 2, { x: 0, y: (low + high) / 2, z: 0 }, color);
}

/** Original stylised monuments used when the column sculpt is not loaded. */
export function columnFallbackKind(
  design: ColumnDesign,
  finish: (material: MeshStandardMaterial) => MeshStandardMaterial,
): FieldKind {
  const stone = new CarvedStone(0.022);
  const bronze = new CarvedStone(0.021);
  if (design === "rossio") {
    tiers(stone, [
      [4.2, 0, 0.3],
      [3.8, 0.3, 0.6],
      [3.4, 0.6, 0.9],
      [2.7, 0.9, 1.35],
      [2.55, 1.35, 1.6],
      [1.95, 1.6, 5.1],
      [2.1, 5.1, 5.25],
      [2.35, 5.25, 5.55],
      [1.7, 5.55, 5.9],
    ]);
    stone.cylinder(1.5, 1.52, 0.42, 18, { y: 6.16 }, fallbackShade);
    stone.cylinder(1.08, 1.08, 13.8, 20, { y: 13.6 }, fallbackStone);
    stone.cylinder(1.18, 1.18, 1.15, 18, { y: 10.33 }, fallbackShade);
    stone.cylinder(1.34, 1.08, 1.25, 18, { y: 21.15 }, fallbackStone);
    stone.box(2.7, 0.3, 2.7, { y: 22.3 }, fallbackShade);
    stone.cylinder(1.12, 0.94, 1.0, 18, { y: 23.38 }, fallbackStone);
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + (i * Math.PI) / 2;
      const x = Math.cos(a) * 2.95,
        z = Math.sin(a) * 2.95;
      stone.box(1.15, 0.8, 1.15, { x, y: 1.45, z, rotationY: -a }, fallbackShade);
      figure(stone, x, 1.85, z, 1.0, fallbackStone);
    }
    // The king on top.
    rod(bronze, [0, 23.97, 0], [0, 25.3, 0], 0.46, 0.31, fallbackBronze);
    bronze.sphere(0.32, { y: 25.71, z: 0.02 }, fallbackBronze, 9, 6);
    rod(bronze, [0, 26.01, 0.02], [0, 26.36, 0.02], 0.24, 0.035, fallbackBronze);
    bronze.sphere(
      1,
      { x: 0, y: 24.85, z: -0.27, scaleX: 0.62, scaleY: 1.05, scaleZ: 0.3 },
      fallbackBronze,
      8,
      6,
    );
    for (const side of [-1, 1]) {
      rod(bronze, [side * 0.2, 24.43, 0], [side * 0.56, 24.25, 0.2], 0.16, 0.1, fallbackBronze);
      rod(
        bronze,
        [side * 0.56, 24.25, 0.2],
        [side * 0.58, 23.96, 0.22],
        0.09,
        0.08,
        fallbackBronze,
      );
    }
    rod(bronze, [0.4, 25.2, 0], [0.73, 25.04, 0.2], 0.13, 0.095, fallbackBronze);
    rod(bronze, [0.73, 25.04, 0.2], [0.76, 26.02, 0.31], 0.095, 0.065, fallbackBronze);
    rod(bronze, [0.72, 25.95, 0.3], [0.75, 27.3, 0.34], 0.06, 0.025, fallbackBronze);
    bronze.sphere(0.1, { x: 0.75, y: 27.34, z: 0.34 }, fallbackBronze, 6, 4);
  } else if (design === "obelisk") {
    tiers(stone, [
      [5.4, 0, 0.35],
      [4.9, 0.35, 0.7],
      [4.4, 0.7, 1.05],
      [3.2, 1.05, 1.7],
      [3.0, 1.7, 2.0],
      [2.2, 2.0, 7.0],
      [2.35, 7.0, 7.2],
      [2.7, 7.2, 7.6],
      [1.85, 7.6, 8.4],
      [1.6, 8.4, 8.9],
    ]);
    const bottom = 1.3 * Math.SQRT2;
    const top = 0.86 * Math.SQRT2;
    stone.cylinder(
      top,
      bottom,
      19.3,
      4,
      { y: (8.9 + 28.2) / 2, rotationY: Math.PI / 4 },
      fallbackStone,
    );
    stone.cylinder(0.035, top, 1.8, 4, { y: 29.1, rotationY: Math.PI / 4 }, fallbackStone);
    for (const height of [11.2, 14.4, 17.6, 20.8, 24.0]) {
      const w = 1.3 + (0.86 - 1.3) * ((height - 8.9) / 19.3);
      stone.box(w * 1.32, 1.55, w * 2.08, { y: height }, fallbackShade);
    }
    for (const side of [-1, 1]) {
      figure(bronze, 0, 2.0, side * 2.98, 2.05, fallbackBronze, true);
      bronze.sphere(
        1,
        { x: side * 2.4, y: 2.33, z: 0, scaleX: 0.34, scaleY: 1.12, scaleZ: 0.77 },
        fallbackBronze,
        8,
        5,
      );
    }
  } else if (design === "marques") {
    tiers(stone, [
      [7, 0, 0.4],
      [6.5, 0.4, 0.8],
      [6, 0.8, 1.2],
      [4.9, 1.2, 2.0],
      [4.7, 2.0, 4.6],
      [4.9, 4.6, 5.0],
      [3.7, 5.0, 8.6],
      [3.9, 8.6, 9.0],
      [2.75, 9.0, 10.2],
      [2.35, 10.2, 27.2],
      [2.55, 27.2, 27.6],
      [2.4, 27.6, 28.6],
      [2.9, 28.6, 29.2],
      [3.2, 29.2, 29.7],
      [2.5, 29.7, 30.6],
    ]);
    for (const x of [-2.12, 2.12])
      for (const z of [-2.12, 2.12]) stone.box(0.68, 16.8, 0.68, { x, y: 18.9, z }, fallbackShade);
    for (let side = 0; side < 4; side++) {
      const a = (side * Math.PI) / 2;
      const nx = Math.sin(a),
        nz = Math.cos(a);
      for (const [along, lift, size] of [
        [-2.4, 2.0, 1.48],
        [0, 5.0, 1.68],
        [2.5, 2.0, 1.48],
      ] as const) {
        figure(stone, along * nz + nx * 3.15, lift, -along * nx + nz * 3.15, size, fallbackStone);
        if (along)
          stone.box(
            1.15,
            0.55,
            1.15,
            { x: along * nz + nx * 3.15, y: 1.67, z: -along * nx + nz * 3.15 },
            fallbackShade,
          );
      }
    }
    // Reformer with an outstretched arm, and the lion at his feet.
    rod(bronze, [-0.4, 30.62, 0], [-0.33, 34.6, 0.05], 0.85, 0.65, fallbackBronze);
    rod(bronze, [-0.33, 34.4, 0.05], [-0.28, 37.5, 0.08], 0.62, 0.48, fallbackBronze);
    bronze.sphere(0.55, { x: -0.26, y: 38.04, z: 0.09 }, fallbackBronze, 9, 6);
    for (const side of [-1, 1]) {
      rod(
        bronze,
        [-0.26 + side * 0.48, 37.1, 0.08],
        [-0.1 + side * 1.05, 37.7, 0.45],
        0.255,
        0.18,
        fallbackBronze,
      );
      rod(
        bronze,
        [-0.1 + side * 1.05, 37.7, 0.45],
        [-0.05 + side * 1.24, 38.86, 0.85],
        0.18,
        0.11,
        fallbackBronze,
      );
      rod(
        bronze,
        [-0.4 + side * 0.34, 30.86, 0],
        [-0.36 + side * 0.39, 34.45, 0.05],
        0.37,
        0.28,
        fallbackBronze,
      );
    }
    rod(bronze, [-0.05, 38.7, 0.83], [-0.02, 39.9, 0.96], 0.06, 0.03, fallbackBronze);
    bronze.sphere(
      1,
      { x: 1.58, y: 32.65, z: 0.12, scaleX: 0.86, scaleY: 0.8, scaleZ: 1.86 },
      fallbackBronze,
      9,
      6,
    );
    bronze.sphere(
      1,
      { x: 1.58, y: 33.61, z: 1.2, scaleX: 0.62, scaleY: 0.68, scaleZ: 0.7 },
      fallbackBronze,
      8,
      6,
    );
    bronze.sphere(
      1,
      { x: 1.58, y: 33.24, z: 1.72, scaleX: 0.29, scaleY: 0.28, scaleZ: 0.38 },
      fallbackBronze,
      7,
      5,
    );
    for (const [x, z] of [
      [1.2, 0.95],
      [1.96, 0.95],
      [1.2, -0.62],
      [1.96, -0.62],
    ] as const)
      rod(bronze, [x, 32.25, z], [x, 30.63, z + 0.12], 0.19, 0.14, fallbackBronze);
  } else {
    tiers(stone, [
      [4.0, 0, 0.3],
      [3.6, 0.3, 0.6],
      [3.2, 0.6, 0.9],
      [2.1, 0.9, 1.5],
      [1.95, 1.5, 1.8],
      [1.45, 1.8, 6.9],
      [1.55, 6.9, 7.1],
      [1.85, 7.1, 7.5],
      [1.35, 7.5, 8.1],
    ]);
    for (const x of [-1.35, 1.35])
      for (const z of [-1.35, 1.35]) stone.box(0.4, 5.1, 0.4, { x, y: 4.4, z }, fallbackShade);
    figure(bronze, 0, 1.05, 2.3, 1.7, fallbackBronze, true);
    rod(bronze, [0, 8.05, 0], [0, 9.35, 0], 0.6, 0.42, fallbackBronze);
    rod(bronze, [0, 9.25, 0], [0, 10.56, 0], 0.46, 0.38, fallbackBronze);
    bronze.sphere(0.34, { x: 0, y: 10.87, z: 0.03 }, fallbackBronze, 9, 6);
    rod(bronze, [0.36, 10.35, 0], [0.75, 10.25, 0.36], 0.17, 0.115, fallbackBronze);
    rod(bronze, [0.75, 10.25, 0.36], [0.79, 11.26, 0.59], 0.115, 0.075, fallbackBronze);
    rod(bronze, [0.78, 11.22, 0.58], [0.82, 11.98, 0.65], 0.07, 0.06, fallbackBronze);
    rod(bronze, [-0.36, 10.35, 0], [-0.68, 10.07, 0.34], 0.17, 0.105, fallbackBronze);
    for (const side of [-1, 1]) {
      rod(bronze, [side * 0.24, 8.63, 0], [side * 0.34, 8.08, 0.03], 0.25, 0.17, fallbackBronze);
      rod(bronze, [side * 0.34, 8.08, 0.03], [side * 0.37, 8.03, 0.12], 0.17, 0.15, fallbackBronze);
    }
  }
  const stoneGeometry = stone.build()!;
  const bronzeGeometry = bronze.build()!;
  const stoneMaterial = finish(new MeshStandardMaterial({ vertexColors: true, roughness: 0.82 }));
  const bronzeMaterial = finish(
    new MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.22 }),
  );
  const { tall } = COLUMN_DESIGNS[design];
  return {
    name: `column:${design}`,
    levels: [0, 1, 2].map((level) => ({
      parts: [
        { geometry: stoneGeometry, material: stoneMaterial },
        { geometry: bronzeGeometry, material: bronzeMaterial },
      ],
      reach: [30 + tall, 110 + tall * 2, Infinity][level]!,
    })),
    shadows: [],
    radius: tall * 0.62,
    middle: tall / 2,
  };
}

/** Plain collision boxes for a procedural column monument. */
export function columnFallbackCollision({ osmId, design }: ColumnMonument, place: Matrix4) {
  const { tall, half } = COLUMN_DESIGNS[design];
  const low = Math.min(tall, 8.2);
  const parts = [
    new BoxGeometry(half * 1.5, low, half * 1.5).translate(0, low / 2, 0),
    new BoxGeometry(half * 0.68, tall - low, half * 0.68).translate(0, low + (tall - low) / 2, 0),
  ];
  const merged = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  const solid = new Mesh(merged ?? new BoxGeometry(1, 1, 1));
  solid.name = `landmark:${osmId}:collision`;
  solid.applyMatrix4(place);
  return solid;
}
