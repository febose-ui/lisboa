import {
  type Vector3,
  SphereGeometry,
  CylinderGeometry,
  InstancedBufferAttribute,
  BufferGeometry,
  Color,
  DynamicDrawUsage,
  Float32BufferAttribute,
  InstancedMesh,
  MeshLambertMaterial,
  Object3D,
} from "three";
import { createWalkers, type WalkerOptions } from "./walkers";
import type { Pedestrian, Vec2, Vec3, VehicleSpawn } from "../../contracts";

// Offset a straight walking segment around the car without moving nav nodes.
// The perpendicular distance is constant along the segment, so the chosen
// side stays stable even when the walker crosses the car's centre line.
export function skirtVehicle(point: Vector3, heading: number, car: VehicleSpawn, walker?: Vec3) {
  const dx = point.x - car.position.x,
    dz = point.z - car.position.z;
  const nearCar = dx * dx + dz * dz <= 36 && Math.abs(point.y - car.position.y) <= 1.7;
  const nearWalker =
    walker &&
    Math.abs(point.y - walker.y) < 1.7 &&
    (point.x - walker.x) ** 2 + (point.z - walker.z) ** 2 < 25;
  if (!nearCar && !nearWalker) return;
  const sin = Math.sin(heading),
    cos = Math.cos(heading);
  const side = dx * cos - dz * sin;
  const ahead = Math.abs(dx * sin + dz * cos);
  const cross = Math.abs(Math.sin(heading - car.heading));
  const along = Math.abs(Math.cos(heading - car.heading));
  const clearance = 1.27 * along + 2.35 * cross;
  const extent = 2.35 * along + 1.27 * cross;
  const t = Math.max(0, Math.min(1, 1 - (ahead - extent) / 2.5));
  let shift = !nearCar
    ? 0
    : (side < -0.001 ? -1 : 1) * Math.max(0, clearance - Math.abs(side)) * t * t * (3 - 2 * t);
  if (nearWalker) {
    const x = point.x - walker.x,
      z = point.z - walker.z;
    const lateral = x * cos - z * sin + shift;
    const distance = Math.abs(x * sin + z * cos);
    const blend = Math.max(0, Math.min(1, (2.25 - distance) / 1.4));
    if (Math.abs(lateral) < 0.89 && blend > 0) {
      // Prefer the nearer side unless it would put the walker back inside the car.
      let direction = lateral < 0 ? -1 : 1;
      if (
        nearCar &&
        ahead < extent + 0.5 &&
        Math.abs(side + shift - lateral + direction * 0.89) < clearance
      )
        direction = -direction;
      shift += (direction * 0.89 - lateral) * blend * blend * (3 - 2 * blend);
    }
  }
  point.x += cos * shift;
  point.z -= sin * shift;
}

/**
 * One batched draw call for a bounded crowd. Geometry is an original low-poly
 * figure with a per-instance stride and coat colour. Agents in
 * the `ride` activity (inside a tram or funicular) are hidden until they alight.
 */
export interface PedestrianSource {
  agents(): Iterable<Pedestrian>;
}

export interface PedestrianBatchOptions extends WalkerOptions {
  /** Hard instance cap; defaults to 128 like the simulation. */
  readonly capacity?: number;
  /** Hide instances farther than this from the optional focus point. */
  readonly cullDistance?: number;
  readonly yOffset?: number;
  readonly scale?: number;
  readonly onVisible?: (position: Vector3, heading: number) => void;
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

export interface PedestrianBatch<T extends Object3D = InstancedMesh> {
  readonly object3D: T;
  readonly capacity: number;
  readonly baseTriangles: number;
  update(
    focus?: Vec2,
    deltaSeconds?: number,
    car?: VehicleSpawn,
    walker?: Vec3,
  ): PedestrianBatchMetrics;
  metrics(): PedestrianBatchMetrics;
  setVisible(visible: boolean): void;
  dispose(): void;
}

export const PEDESTRIAN_PALETTE = [
  0x2f4858, 0x7a3b2e, 0xc9a227, 0x3c6e71, 0x8c5e58, 0xd9c5b2, 0x4c5b5e, 0xa44a3f, 0x5c6b73,
] as const;

// Limb sign encodes the stride phase. The other attributes keep skin, hair,
// shoes and trousers independent from the instanced jacket colour.
export function createPedestrianGeometry(): BufferGeometry {
  const vertices: number[] = [],
    normals: number[] = [],
    colors: number[] = [],
    parts: number[] = [];
  const tint = new Color();
  function part(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    paint: number,
    limb = 0,
    taper = 0,
  ) {
    const source = taper ? new CylinderGeometry(taper, 1, 2, 8) : new SphereGeometry(1, 8, 6);
    source.scale(w, h, d).translate(x, y, z);
    const flat = source.toNonIndexed(),
      pos = flat.getAttribute("position"),
      normal = flat.getAttribute("normal");
    tint.setHex(paint || 0xffffff);
    for (let i = 0; i < pos.count; i++) {
      vertices.push(pos.getX(i), pos.getY(i), pos.getZ(i));
      normals.push(normal.getX(i), normal.getY(i), normal.getZ(i));
      colors.push(tint.r, tint.g, tint.b);
      parts.push(limb, paint === 0 ? 1 : paint === skin ? 2 : 0);
    }
    flat.dispose();
    source.dispose();
  }
  const skin = 0xe6a57a;
  part(0, 1.12, 0, 0.175, 0.28, 0.124, 0, 0, 1.18);
  part(0, 1.38, 0, 0.216, 0.09, 0.135, 0);
  part(0, 0.87, 0, 0.18, 0.1, 0.124, 0x293950);
  part(0, 1.48, 0, 0.065, 0.09, 0.063, skin, 0, 1);
  part(0, 1.61, -0.012, 0.108, 0.14, 0.118, skin);
  part(0, 1.68, 0.012, 0.117, 0.095, 0.123, 0x402c27);
  part(0, 1.61, 0.062, 0.105, 0.094, 0.072, 0x402c27);
  part(0, 1.6, -0.122, 0.023, 0.029, 0.026, skin);
  part(0, 1.42, 0, 0.133, 0.05, 0.135, 0xffefd6);
  for (const side of [-1, 1]) {
    part(0.098 * side, 0.49, 0, 0.062, 0.395, 0.073, 0x30415a, side, 1.38);
    part(0.098 * side, 0.075, -0.04, 0.077, 0.075, 0.144, 0x392b27, side);
    part(0.098 * side, 0.029, -0.045, 0.078, 0.028, 0.141, 0xe9d8bd, side, 1);
    part(0.236 * side, 1.16, 0, 0.05, 0.246, 0.055, 0, -2 * side, 1.29);
    part(0.236 * side, 1.38, 0, 0.068, 0.071, 0.074, 0, -2 * side);
    part(0.236 * side, 0.893, -0.012, 0.046, 0.078, 0.05, skin, -2 * side);
    part(0.045 * side, 1.626, -0.118, 0.012, 0.014, 0.009, 0x392923);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(vertices, 3));
  geometry.setAttribute("normal", new Float32BufferAttribute(normals, 3));
  geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
  geometry.setAttribute("part", new Float32BufferAttribute(parts, 2));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

export function hashId(id: string): number {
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
  const gait = new InstancedBufferAttribute(new Float32Array(capacity * 2), 2).setUsage(
    DynamicDrawUsage,
  );
  geometry.setAttribute("gait", gait);
  const material = new MeshLambertMaterial({ vertexColors: true });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
    attribute vec2 part;
    attribute vec2 gait;`,
      )
      .replace(
        "#include <color_vertex>",
        `
    vColor = vec4(color,1.);
    #ifdef USE_INSTANCING_COLOR
    if(part.y==1.0) vColor.rgb*=instanceColor;
    #endif
    if(part.y==2.0) vColor.rgb*=mix(vec3(.32,.23,.19),vec3(1.,.98,.93),gait.y);
   `,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
    if(part.x!=0.){
      float pivot=abs(part.x)>1.5?1.38:.875;
      float angle=gait.x*sign(part.x);
      float c=cos(angle),s=sin(angle);
      transformed.yz=mat2(c,s,-s,c)*vec2(position.y-pivot,position.z)+vec2(pivot,0.);
    }
    transformed.y+=abs(gait.x)*.046;`,
      );
  };
  const walkers = createWalkers(options);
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
  const slotColor = new Int32Array(capacity).fill(-1);
  let colorDirty = false;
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
    update(focus, deltaSeconds = 1 / 60, car?: VehicleSpawn, walker?: Vec3) {
      if (!visible) {
        mesh.count = 0;
        instances = 0;
        return metrics();
      }
      walkers.begin();
      let used = 0;
      for (const pedestrian of source.agents()) {
        if (used >= capacity) break;
        const state = pedestrian.state;
        if (state.activity === "ride") continue;
        if (focus && Number.isFinite(cullDistance)) {
          const distance = Math.hypot(state.position.x - focus.x, state.position.z - focus.z);
          if (distance > cullDistance) continue;
        }

        const seed = hashId(state.id);
        const scale = baseScale * (0.94 + (seed % 11) * 0.012);
        const { position, heading, phase, speed } = walkers.follow(
          state,
          seed,
          scale,
          deltaSeconds,
        );
        const stride = Math.min(1, speed * 0.85) * 0.45 * Math.cos(phase * Math.PI * 2);
        gait.setXY(used, stride, (seed % 31) / 30);
        helper.position.set(position.x, position.y + yOffset, position.z);
        if (car) skirtVehicle(helper.position, heading, car, walker);
        options.onVisible?.(helper.position, heading);
        helper.rotation.set(0, heading, 0);
        helper.scale.set(scale * (0.86 + (seed % 13) * 0.023), scale, scale);
        helper.updateMatrix();
        mesh.setMatrixAt(used, helper.matrix);
        const tintIndex = seed % palette.length;
        if (slotColor[used] !== tintIndex) {
          slotColor[used] = tintIndex;
          const tint = palette[tintIndex] ?? palette[0];
          if (tint) {
            color.copy(tint);
            mesh.setColorAt(used, color);
            colorDirty = true;
          }
        }
        used += 1;
      }
      walkers.sweep();
      mesh.count = used;
      instances = used;
      gait.needsUpdate = true;
      mesh.instanceMatrix.needsUpdate = true;
      if (colorDirty && mesh.instanceColor) {
        mesh.instanceColor.needsUpdate = true;
        colorDirty = false;
      }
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
