import {
  BoxGeometry,
  BufferAttribute,
  Color,
  CylinderGeometry,
  Group,
  InstancedMesh,
  MeshStandardMaterial,
  Object3D,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { ChunkId, GeoSource, TerrainSampler, WorldChunk } from "../contracts";
import { buildLampPools } from "./lisbon-lamp-pools";
import type { TreeInstance, TreeSpecies } from "../world/props";

type InventoryPoint = readonly [x: number, z: number, type: number];

export interface StreetInventoryTile {
  readonly trees: readonly InventoryPoint[];
  readonly lamps: readonly InventoryPoint[];
}

interface StreetInventoryIndex {
  readonly version: 1;
  readonly sources: readonly GeoSource[];
  readonly tiles: readonly ChunkId[];
}

async function getInventoryJson<T>(url: URL, signal?: AbortSignal): Promise<T | undefined> {
  try {
    const response = await fetch(url, { signal });
    if (!response.ok || !response.headers.get("content-type")?.includes("application/json"))
      return undefined;
    return (await response.json()) as T;
  } catch (error) {
    if (signal?.aborted) throw error;
    return undefined;
  }
}

export async function loadStreetInventory(manifestUrl: URL) {
  const base = new URL("street-inventory/", manifestUrl);
  const index = await getInventoryJson<StreetInventoryIndex>(new URL("index.json", base));
  if (index?.version !== 1 || !Array.isArray(index.tiles) || !Array.isArray(index.sources)) return;
  const tileIds = new Set(index.tiles);
  return {
    sources: index.sources,
    async getTile(id: ChunkId, signal: AbortSignal) {
      if (!tileIds.has(id)) return;
      const tile = await getInventoryJson<StreetInventoryTile>(new URL(`${id}.json`, base), signal);
      if (tile && Array.isArray(tile.trees) && Array.isArray(tile.lamps)) return tile;
    },
  };
}

function sampleInventory(points: readonly InventoryPoint[], max: number) {
  if (points.length <= max) return points;
  const interval = points.length / max;
  return Array.from({ length: max }, (_, index) => points[Math.floor(index * interval)]!);
}

const streetSpecies: readonly TreeSpecies[] = [
  "broadleaf",
  "jacaranda",
  "stone-pine",
  "eucalyptus",
];

export function inventoryTrees(
  points: readonly InventoryPoint[],
  chunk: WorldChunk,
  sampler: TerrainSampler,
): TreeInstance[] {
  const capped = sampleInventory(points, chunk.lod === 0 ? 32 : 16);
  return capped.flatMap(([x, z, kind]) => {
    const y = sampler.getHeightAt(x, z);
    if (y === undefined) return [];
    const variation = ((Math.abs(Math.round(x * 13 + z * 37)) % 109) + 1) / 110;
    return [
      {
        species: streetSpecies[kind] ?? "broadleaf",
        x,
        y,
        z,
        heading: variation * Math.PI * 2,
        scale: 0.62 + 0.45 * variation,
      },
    ];
  });
}

/** All active tiles share one geometry with an emissive lens attribute. */
export function createInventoryLamps() {
  const pieces = [
    new CylinderGeometry(0.055, 0.1, 5.2, 6).translate(0, 2.6, 0),
    new CylinderGeometry(0.12, 0.17, 0.38, 6).translate(0, 0.19, 0),
    new BoxGeometry(0.1, 0.11, 0.83).translate(0, 5.15, 0.39),
    new BoxGeometry(0.25, 0.1, 0.48).translate(0, 5.15, 0.79),
  ];
  const lens = new BoxGeometry(0.2, 0.06, 0.38).translate(0, 5.08, 0.79);
  pieces.push(lens);
  for (const piece of pieces) {
    const vertexCount = piece.getAttribute("position").count;
    const paint = new Color(piece === lens ? "#e0d9c1" : "#434842");
    const colors = new Float32Array(vertexCount * 3);
    for (let offset = 0; offset < colors.length; offset += 3) paint.toArray(colors, offset);
    piece.setAttribute("color", new BufferAttribute(colors, 3));
    piece.setAttribute(
      "lisbonLampLens",
      new BufferAttribute(new Uint8Array(vertexCount).fill(piece === lens ? 1 : 0), 1),
    );
  }
  const lamp = mergeGeometries(pieces);
  pieces.forEach((piece) => piece.dispose());
  const material = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.68,
    metalness: 0.25,
    emissive: "#ffe2ac",
    emissiveIntensity: 0,
  });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute float lisbonLampLens;\nvarying float vLampLens;",
      )
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvLampLens = lisbonLampLens;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vLampLens;")
      .replace(
        "#include <emissivemap_fragment>",
        "#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vLampLens;",
      );
  };
  const pose = new Object3D();
  return {
    build(points: readonly InventoryPoint[], chunk: WorldChunk, sampler: TerrainSampler) {
      const capped = sampleInventory(points, chunk.lod === 0 ? 32 : 18);
      const lampPositions = capped.flatMap(([x, z, kind]) => {
        const y = sampler.getHeightAt(x, z);
        return y === undefined ? [] : [{ x, y, z, kind }];
      });
      if (lampPositions.length === 0) return undefined;
      const group = new Group();
      group.name = "lisbon:municipal-streetlights";
      const mesh = new InstancedMesh(lamp, material, lampPositions.length);
      lampPositions.forEach(({ x, y, z, kind }, index) => {
        pose.position.set(x, y, z);
        pose.rotation.y = (Math.abs(Math.round(x * 19 + z * 31)) % 4) * (Math.PI / 2);
        pose.scale.set(1, kind === 0 ? 1.1 : kind === 2 ? 0.99 : 0.83, 1);
        pose.updateMatrix();
        mesh.setMatrixAt(index, pose.matrix);
      });
      group.add(mesh);
      // Pools fall a little out from the pole, under the head.
      const pools =
        chunk.lod === 0
          ? buildLampPools(
              lampPositions.map(({ x, z }) => {
                const yaw = (Math.abs(Math.round(x * 19 + z * 31)) % 4) * (Math.PI / 2);
                return { x: x + Math.sin(yaw) * 1.4, z: z + Math.cos(yaw) * 1.4 };
              }),
              sampler,
            )
          : undefined;
      if (pools) group.add(pools.mesh);
      return {
        group,
        mesh,
        count: lampPositions.length,
        dispose() {
          mesh.dispose();
          pools?.dispose();
        },
      };
    },
    setGlow(value: number) {
      material.emissiveIntensity = value * 1.8;
    },
    dispose() {
      lamp.dispose();
      material.dispose();
    },
  };
}
