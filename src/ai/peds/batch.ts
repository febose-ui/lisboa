import {
  BoxGeometry,
  BufferGeometry,
  Color,
  DynamicDrawUsage,
  Float32BufferAttribute,
  InstancedMesh,
  MeshLambertMaterial,
  Object3D,
} from "three";
import type { Pedestrian, Vec2 } from "../../contracts";

/**
 * One batched draw call for a bounded crowd. Geometry is an original low-poly
 * figure assembled from three boxes, so the demo ships no external art. Agents in
 * the `ride` activity (inside a tram or funicular) are hidden until they alight.
 */
export interface PedestrianSource {
  agents(): Iterable<Pedestrian>;
}

export interface PedestrianBatchOptions {
  /** Hard instance cap; defaults to 128 like the simulation. */
  readonly capacity?: number;
  /** Hide instances farther than this from the optional focus point. */
  readonly cullDistance?: number;
  readonly yOffset?: number;
  readonly scale?: number;
  readonly castShadow?: boolean;
  readonly receiveShadow?: boolean;
  /** Original CC0 coat palette. */
  readonly colors?: readonly number[];
}

export interface PedestrianBatchMetrics {
  readonly drawCalls: number;
  readonly instances: number;
  readonly capacity: number;
  readonly triangles: number;
  readonly trianglesPerInstance: number;
}

export interface PedestrianBatch {
  readonly object3D: InstancedMesh;
  readonly capacity: number;
  readonly baseTriangles: number;
  update(focus?: Vec2): PedestrianBatchMetrics;
  metrics(): PedestrianBatchMetrics;
  setVisible(visible: boolean): void;
  dispose(): void;
}

export const PEDESTRIAN_PALETTE = [
  0x2f4858, 0x7a3b2e, 0xc9a227, 0x3c6e71, 0x8c5e58, 0xd9c5b2, 0x4c5b5e, 0xa44a3f, 0x5c6b73,
] as const;

function mergeBoxes(
  parts: readonly {
    readonly width: number;
    readonly height: number;
    readonly depth: number;
    readonly x: number;
    readonly y: number;
    readonly z: number;
  }[],
): BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  for (const part of parts) {
    const box = new BoxGeometry(part.width, part.height, part.depth);
    box.translate(part.x, part.y, part.z);
    const flat = box.toNonIndexed();
    box.dispose();
    const position = flat.getAttribute("position");
    const normal = flat.getAttribute("normal");
    const uv = flat.getAttribute("uv");
    for (let index = 0; index < position.count; index += 1) {
      positions.push(position.getX(index), position.getY(index), position.getZ(index));
      if (normal) normals.push(normal.getX(index), normal.getY(index), normal.getZ(index));
      if (uv) uvs.push(uv.getX(index), uv.getY(index));
    }
    flat.dispose();
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  if (normals.length > 0) {
    geometry.setAttribute("normal", new Float32BufferAttribute(normals, 3));
  }
  if (uvs.length > 0) geometry.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
  geometry.computeBoundingSphere();
  geometry.computeBoundingBox();
  return geometry;
}

/** Original figure: two legs, torso and head, 60 triangles. */
export function createPedestrianGeometry(): BufferGeometry {
  return mergeBoxes([
    { width: 0.16, height: 0.46, depth: 0.2, x: -0.11, y: 0.23, z: 0 },
    { width: 0.16, height: 0.46, depth: 0.2, x: 0.11, y: 0.23, z: 0 },
    { width: 0.44, height: 0.62, depth: 0.27, x: 0, y: 0.78, z: 0 },
    { width: 0.25, height: 0.25, depth: 0.25, x: 0, y: 1.23, z: 0 },
  ]);
}

function hashId(id: string): number {
  let hash = 2166136261;
  for (let index = 0; index < id.length; index += 1) {
    hash ^= id.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function createPedestrianBatch(
  source: PedestrianSource,
  options: PedestrianBatchOptions = {},
): PedestrianBatch {
  const capacity = Math.max(1, Math.floor(options.capacity ?? 128));
  const cullDistance = options.cullDistance ?? Number.POSITIVE_INFINITY;
  const yOffset = options.yOffset ?? 0;
  const baseScale = Math.max(0.1, options.scale ?? 1);
  const palette = (options.colors ?? PEDESTRIAN_PALETTE).map((color) => new Color(color));
  const geometry = createPedestrianGeometry();
  const material = new MeshLambertMaterial({ color: 0xffffff, flatShading: true });
  material.name = "pedestrians:batch";
  const mesh = new InstancedMesh(geometry, material, capacity);
  mesh.name = "pedestrians:instanced";
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.castShadow = options.castShadow ?? false;
  mesh.receiveShadow = options.receiveShadow ?? false;
  mesh.frustumCulled = false;
  mesh.count = 0;

  const baseTriangles =
    geometry.getIndex() !== null
      ? (geometry.getIndex()?.count ?? 0) / 3
      : (geometry.getAttribute("position")?.count ?? 0) / 3;
  const helper = new Object3D();
  const color = new Color();
  let instances = 0;
  let visible = true;

  const metrics = (): PedestrianBatchMetrics => ({
    drawCalls: instances > 0 && visible ? 1 : 0,
    instances,
    capacity,
    triangles: Math.round(baseTriangles) * instances,
    trianglesPerInstance: Math.round(baseTriangles),
  });

  return {
    object3D: mesh,
    capacity,
    baseTriangles: Math.round(baseTriangles),
    update(focus) {
      if (!visible) {
        mesh.count = 0;
        instances = 0;
        return metrics();
      }
      let used = 0;
      for (const pedestrian of source.agents()) {
        if (used >= capacity) break;
        const state = pedestrian.state;
        if (state.activity === "ride") continue;
        if (focus && Number.isFinite(cullDistance)) {
          const distance = Math.hypot(state.position.x - focus.x, state.position.z - focus.z);
          if (distance > cullDistance) continue;
        }
        const scale = baseScale * (0.94 + (hashId(state.id) % 11) * 0.012);
        helper.position.set(state.position.x, state.position.y + yOffset, state.position.z);
        helper.rotation.set(0, state.heading, 0);
        helper.scale.set(scale, scale, scale);
        helper.updateMatrix();
        mesh.setMatrixAt(used, helper.matrix);
        const tint = palette[hashId(state.id) % palette.length] ?? palette[0];
        if (tint) {
          color.copy(tint);
          mesh.setColorAt(used, color);
        }
        used += 1;
      }
      mesh.count = used;
      instances = used;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      return metrics();
    },
    metrics,
    setVisible(next) {
      visible = next;
      mesh.visible = next;
    },
    dispose() {
      mesh.removeFromParent();
      mesh.dispose();
      geometry.dispose();
      material.dispose();
    },
  };
}
