import {
  InstancedBufferAttribute,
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
 * One batched draw call for a bounded crowd. Agents in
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
  update(focus?: Vec2, deltaSeconds?: number): PedestrianBatchMetrics;
  metrics(): PedestrianBatchMetrics;
  setVisible(visible: boolean): void;
  dispose(): void;
}

export const PEDESTRIAN_PALETTE = [
  0x2f4858, 0x7a3b2e, 0xc9a227, 0x3c6e71, 0x8c5e58, 0xd9c5b2, 0x4c5b5e, 0xa44a3f, 0x5c6b73,
] as const;

/** Elliptical sections in metres, joined into a single smooth, coloured mesh. */
export function createPedestrianGeometry(): BufferGeometry {
  const positions: number[] = [],
    colors: number[] = [],
    weights: number[] = [],
    indices: number[] = [];
  // Height, half width, half depth, forward/back offset.
  type Section = [number, number, number, number?];
  function shape(x: number, paint: number | null, swing: number, rings: Section[]) {
    const tint = new Color(paint ?? 0xffffff);
    const sides = 8;
    for (const [row, [y, w, d, z = 0]] of rings.entries()) {
      const start = positions.length / 3;
      for (let i = 0; i < sides; i++) {
        const a = (i * Math.PI * 2) / sides;
        positions.push(x + w * Math.sin(a), y, z + d * Math.cos(a));
        colors.push(tint.r, tint.g, tint.b);
        weights.push(paint === null ? 1 : 0, swing, Math.abs(x) > 0.18 ? 1.36 : 0.88);
        if (row) {
          const j = start + i,
            k = start + ((i + 1) % sides);
          indices.push(j - sides, k - sides, j, j, k - sides, k);
        }
      }
    }
  }
  const skin = 0xc28b69,
    denim = 0x344354;
  shape(0, denim, 0, [
    [0.75, 0.06, 0.06],
    [0.81, 0.18, 0.12],
    [0.95, 0.17, 0.115],
  ]);
  shape(0, null, 0, [
    [0.85, 0.17, 0.12],
    [0.91, 0.19, 0.135],
    [1.08, 0.165, 0.118],
    [1.31, 0.209, 0.139],
    [1.406, 0.206, 0.103],
    [1.45, 0.065, 0.069],
  ]);
  shape(0, skin, 0, [
    [1.4, 0.064, 0.067],
    [1.49, 0.061, 0.063],
    [1.51, 0.068, 0.091, -0.029],
    [1.6, 0.1, 0.112, -0.013],
    [1.68, 0.095, 0.105],
    [1.72, 0.05, 0.06],
  ]);
  shape(0, 0x382921, 0, [
    [1.565, 0.079, 0.065, 0.045],
    [1.66, 0.111, 0.12],
    [1.725, 0.093, 0.1],
    [1.761, 0.046, 0.054],
    [1.768, 0, 0],
  ]);
  for (const s of [-1, 1]) {
    shape(s * 0.095, denim, s, [
      [0.075, 0.055, 0.062],
      [0.17, 0.064, 0.07],
      [0.46, 0.071, 0.079, -0.012],
      [0.74, 0.092, 0.102],
      [0.87, 0.086, 0.093],
    ]);
    shape(s * 0.095, 0xe3ddd2, s, [
      [0, 0.064, 0.13, -0.057],
      [0.048, 0.068, 0.133, -0.057],
      [0.112, 0.055, 0.075],
      [0.12, 0, 0],
    ]);
    shape(s * 0.222, null, -s, [
      [1.125, 0.056, 0.06],
      [1.29, 0.073, 0.075],
      [1.385, 0.057, 0.063],
      [1.403, 0, 0],
    ]);
    shape(s * 0.23, skin, -s, [
      [0.735, 0, 0, -0.076],
      [0.77, 0.035, 0.048, -0.07],
      [0.88, 0.033, 0.036, -0.052],
      [1.06, 0.049, 0.048],
      [1.16, 0.048, 0.051],
    ]);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
  geometry.setAttribute("clothing", new Float32BufferAttribute(weights, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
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
  const strides = new InstancedBufferAttribute(new Float32Array(capacity), 1).setUsage(
    DynamicDrawUsage,
  );
  geometry.setAttribute("stride", strides);
  let elapsed = 0;
  const material = new MeshLambertMaterial({ vertexColors: true });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
    attribute vec3 clothing;
    attribute float stride;`,
      )
      .replace(
        "#include <color_vertex>",
        `
    vColor = vec4(color,1.);
    #ifdef USE_INSTANCING_COLOR
      vColor.rgb *= mix(vec3(1.),instanceColor.rgb,clothing.x);
    #endif`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
      float lever = clothing.z;
      float angle = stride * clothing.y;
      transformed.z += max(lever-position.y,0.) * sin(angle);
      transformed.y += max(lever-position.y,0.) * (1.-cos(angle));`,
      );
  };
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
    update(focus, deltaSeconds = 0) {
      elapsed += deltaSeconds;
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
        const hash = hashId(state.id);
        const scale = baseScale * (0.94 + (hash % 11) * 0.012);
        const running = state.activity === "react";
        strides.setX(
          used,
          running || state.activity === "walk"
            ? Math.sin(elapsed * (running ? 10 : 5.7) + (hash % 31)) * (running ? 0.57 : 0.32)
            : 0,
        );
        helper.position.set(state.position.x, state.position.y + yOffset, state.position.z);
        helper.rotation.set(0, state.heading, 0);
        helper.scale.set(scale, scale, scale);
        helper.updateMatrix();
        mesh.setMatrixAt(used, helper.matrix);
        const tint = palette[hash % palette.length] ?? palette[0];
        if (tint) {
          color.copy(tint);
          mesh.setColorAt(used, color);
        }
        used += 1;
      }
      mesh.count = used;
      instances = used;
      strides.needsUpdate = true;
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
