import { BufferGeometry, Matrix4, Mesh, MeshStandardMaterial, Quaternion, Vector3 } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { chunkIdAt, type ChunkId, type TerrainSampler, type Vec2 } from "../contracts";
import type { FieldKind } from "../world/props";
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
