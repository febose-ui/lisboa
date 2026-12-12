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
import { nearestRoad, DRIVABLE } from "../game/placement";
import type { Wall } from "../game/wall-visibility";
import type { RoadClass, Vec3 } from "../contracts";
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

const lampStreets = new Set<RoadClass>([...DRIVABLE, "pedestrian"]);

/** Original bracket lamps for streets missing from the municipal inventory.
 * Pick a real wall facing a nearby parallel road. The bracket projects from
 * the wall at first-floor height and never requires a pole on a narrow kerb. */
export function wallLanterns(
  chunk: WorldChunk,
  mapped: readonly InventoryPoint[],
  terrain: TerrainSampler,
  walls?: readonly Wall[],
) {
  const lamps: (Vec3 & { yaw: number })[] = [];
  if (chunk.lod !== 0 || !chunk.roads.length) return lamps;
  const { minX, maxX, minZ, maxZ } = chunk.bounds;
  if (minX > 1500 || maxX < -2500 || minZ > 750 || maxZ < -2000) return lamps;
  for (const building of chunk.buildings) {
    const ring = building.footprint.outer;
    let area = 0;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!,
        b = ring[(i + 1) % ring.length]!;
      area += a.x * b.z - b.x * a.z;
    }
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!,
        b = ring[(i + 1) % ring.length]!;
      const dx = b.x - a.x,
        dz = b.z - a.z,
        length = Math.hypot(dx, dz);
      if (
        length < 6 ||
        Math.max(a.x, b.x) <= minX + 0.05 ||
        Math.min(a.x, b.x) >= maxX - 0.05 ||
        Math.max(a.z, b.z) <= minZ + 0.05 ||
        Math.min(a.z, b.z) >= maxZ - 0.05
      )
        continue;
      const nx = (Math.sign(area) * dz) / length,
        nz = (-Math.sign(area) * dx) / length;
      const count = Math.ceil(length / 28);
      for (let j = 0; j < count; j++) {
        const t = (j + 0.5) / count;
        const x = a.x + dx * t,
          z = a.z + dz * t;
        if (
          lamps.some((l) => (l.x - x) ** 2 + (l.z - z) ** 2 < 18 ** 2) ||
          mapped.some(([u, v]) => (u - x) ** 2 + (v - z) ** 2 < 14 ** 2)
        )
          continue;
        const road = nearestRoad(
          [chunk],
          { x: x + nx * 4, z: z + nz * 4 },
          { classes: lampStreets, groundOnly: true, maxDistance: 5 },
        );
        if (
          !road ||
          (road.x - x) * nx + (road.z - z) * nz < 2.2 ||
          Math.abs(Math.sin(road.heading) * nx + Math.cos(road.heading) * nz) > 0.42
        )
          continue;
        const y = terrain.getHeightAt(x, z);
        if (y === undefined) continue;
        // A sloping building may terminate below the bracket even though its
        // footprint reaches the road. Reject fittings over those lower roofs.
        if (
          walls &&
          !walls.some((w) => {
            if (y + 4.0 < w.y || y + 4.7 > w.y + w.height || w.nx * nx + w.nz * nz < 0.995)
              return false;
            const dx = x - w.x,
              dz = z - w.z;
            const along = dz * w.nx - dx * w.nz;
            return Math.abs(dx * w.nx + dz * w.nz) < 0.06 && along >= 0.1 && along < w.width - 0.1;
          })
        )
          continue;
        lamps.push({ x, y, z, yaw: Math.atan2(nx, nz) });
        if (lamps.length >= 96) return lamps;
      }
    }
  }
  return lamps;
}

function lampGeometry(wall: boolean) {
  const pieces = wall
    ? [
        new BoxGeometry(0.16, 0.67, 0.15).translate(0, 4.35, 0),
        new BoxGeometry(0.075, 0.085, 1.18).translate(0, 4.6, 0.55),
        new BoxGeometry(0.05, 0.07, 0.87).rotateX(-0.6).translate(0, 4.32, 0.37),
        new CylinderGeometry(0.055, 0.34, 0.19, 6).translate(0, 4.5, 1),
        new CylinderGeometry(0.24, 0.09, 0.13, 6).translate(0, 3.98, 1),
      ]
    : [
        new CylinderGeometry(0.055, 0.1, 5.2, 6).translate(0, 2.6, 0),
        new CylinderGeometry(0.12, 0.17, 0.38, 6).translate(0, 0.19, 0),
        new BoxGeometry(0.1, 0.11, 0.83).translate(0, 5.15, 0.39),
        new BoxGeometry(0.25, 0.1, 0.48).translate(0, 5.15, 0.79),
      ];
  const lens = wall
    ? new CylinderGeometry(0.26, 0.185, 0.4, 6).translate(0, 4.21, 1)
    : new BoxGeometry(0.2, 0.06, 0.38).translate(0, 5.08, 0.79);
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
  return lamp;
}

export function createInventoryLamps() {
  const lamp = lampGeometry(false),
    lantern = lampGeometry(true);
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
    build(
      points: readonly InventoryPoint[],
      chunk: WorldChunk,
      sampler: TerrainSampler,
      walls?: readonly Wall[],
    ) {
      const capped = sampleInventory(points, chunk.lod === 0 ? 32 : 18);
      const lampPositions = capped.flatMap(([x, z, kind]) => {
        const y = sampler.getHeightAt(x, z);
        return y === undefined ? [] : [{ x, y, z, kind }];
      });
      const wall = wallLanterns(chunk, points, sampler, walls);
      if (lampPositions.length === 0 && !wall.length) return undefined;
      const group = new Group();
      group.name = "lisbon:municipal-streetlights";
      const mesh = new InstancedMesh(lamp, material, lampPositions.length);
      const lights: Vec3[] = [];
      lampPositions.forEach(({ x, y, z, kind }, index) => {
        pose.position.set(x, y, z);
        pose.rotation.y = (Math.abs(Math.round(x * 19 + z * 31)) % 4) * (Math.PI / 2);
        lights.push({
          x: x + Math.sin(pose.rotation.y) * 1.4,
          y,
          z: z + Math.cos(pose.rotation.y) * 1.4,
        });
        pose.scale.set(1, kind === 0 ? 1.1 : kind === 2 ? 0.99 : 0.83, 1);
        pose.updateMatrix();
        mesh.setMatrixAt(index, pose.matrix);
      });
      if (lampPositions.length) group.add(mesh);
      const brackets = new InstancedMesh(lantern, material, wall.length);
      pose.scale.setScalar(1);
      wall.forEach(({ x, y, z, yaw }, index) => {
        pose.position.set(x, y, z);
        pose.rotation.y = yaw;
        pose.updateMatrix();
        brackets.setMatrixAt(index, pose.matrix);
        lights.push({ x: x + Math.sin(yaw) * 2.1, y, z: z + Math.cos(yaw) * 2.1 });
      });
      if (wall.length) group.add(brackets);
      return {
        group,
        lights,
        count: lights.length,
        dispose() {
          mesh.dispose();
          brackets.dispose();
        },
      };
    },
    setGlow(value: number) {
      material.emissiveIntensity = value * 1.8;
    },
    dispose() {
      lamp.dispose();
      lantern.dispose();
      material.dispose();
    },
  };
}
