import * as THREE from "three";
import type { TerrainSampler } from "../../../contracts";
import { artGeometry } from "../../../art/mesh";
import torreao from "../../../art/torreao.json";
import { MeshKit, kitMesh, type KitMaterials } from "./kit";

/**
 * The two limestone pavilions that close Praça do Comércio on the river. OSM
 * maps each as an untyped 28 m footprint, which the facade generator would cut
 * into nine floors of flats. Both stand on their mapped squares (© OpenStreetMap
 * contributors, ODbL 1.0) with one original model from tools/blender/torreao.py.
 */
export interface TorreaoSite {
  readonly id: string;
  readonly name: string;
  /** Centre, side length and bearing of the mapped square. */
  readonly x: number;
  readonly z: number;
  readonly side: number;
  readonly yaw: number;
}

/** Side of the authored model's wall plane. */
const MODEL_SIDE = 23.4;
const WALL_HEIGHT = 24.8;

export const TORREAO_SITES: readonly TorreaoSite[] = [
  { id: "way/96315907", name: "Torreão Poente", x: -76.9, z: 92.25, side: 23.15, yaw: 0.298 },
  { id: "way/96313047", name: "Torreão Nascente", x: 115.53, z: 32.8, side: 23.9, yaw: 0.295 },
];
export const TORREAO_IDS: ReadonlySet<string> = new Set(TORREAO_SITES.map((site) => site.id));

export function buildTorreao(site: TorreaoSite, terrain: TerrainSampler, materials: KitMaterials) {
  const cos = Math.cos(site.yaw);
  const sin = Math.sin(site.yaw);
  const half = site.side / 2;
  // Sit at the mean pavement level; the socle carries on below the river side.
  const levels: number[] = [];
  for (const [lx, lz] of [
    [-half, -half],
    [half, -half],
    [half, half],
    [-half, half],
  ] as const) {
    const h = terrain.getHeightAt(site.x + lx * cos + lz * sin, site.z - lx * sin + lz * cos);
    if (h !== undefined) levels.push(h);
  }
  const ground = levels.length ? levels.reduce((sum, h) => sum + h, 0) / levels.length : 2.6;
  const group = new THREE.Group();
  group.name = `torreao:${site.id}`;
  const parts = [
    kitMesh(artGeometry(torreao, "stone"), materials.floodlit, `${site.name}:stone`),
    kitMesh(artGeometry(torreao, "glass"), materials.shop, `${site.name}:glass`, false),
  ];
  const scale = site.side / MODEL_SIDE;
  for (const part of parts) {
    part.position.set(site.x, ground, site.z);
    part.rotation.y = site.yaw;
    part.scale.set(scale, 1, scale);
    group.add(part);
  }
  const mass = new MeshKit();
  mass.box(
    site.x,
    ground + WALL_HEIGHT / 2 - 1.5,
    site.z,
    half,
    WALL_HEIGHT / 2 + 1.5,
    half,
    site.yaw,
    "white",
  );
  const walls = mass.build();
  return {
    group,
    walls,
    dispose() {
      for (const part of parts) part.geometry.dispose();
      walls.dispose();
    },
  };
}
