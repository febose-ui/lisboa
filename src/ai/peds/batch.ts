import { sampleGait } from "../../game/gait";
import {
  Color,
  DynamicDrawUsage,
  Frustum,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshDepthMaterial,
  RGBADepthPacking,
  Object3D,
  Sphere,
} from "three";
import type { Camera } from "three";
import type { PedestrianState, Vec2 } from "../../contracts";
import { createPedestrianGeometry, createPedestrianMaterial } from "./model";

export { createPedestrianGeometry } from "./model";

/**
 * One batched draw call for a bounded crowd of animated original low-poly humans. Agents in
 * the `ride` activity (inside a tram or funicular) are hidden until they alight.
 */
export interface PedestrianVisual {
  readonly state: PedestrianState;
  /** Optional held pose: seated, talking gesture, phone or camera raised (each 0…1). */
  readonly pose?: {
    readonly sit: number;
    readonly talk: number;
    readonly photo: number;
    readonly phone?: number;
  };
}

export interface PedestrianSource {
  agents(): Iterable<PedestrianVisual>;
}

export interface PedestrianBatchOptions {
  /** Hard instance cap; defaults to 128 like the simulation. */
  readonly capacity?: number;
  /** Hide instances farther than this from the optional focus point. */
  readonly cullDistance?: number;
  readonly yOffset?: number;
  readonly scale?: number;
  readonly castShadow?: boolean;
  readonly shadowRange?: () => number;
  readonly receiveShadow?: boolean;
  /** Original CC0 coat palette. */
  readonly colors?: readonly number[];
  /** A weather layer may attach an umbrella to the right hand of a visible walker. */
  readonly holdUmbrella?: (hash: number, transform: Matrix4) => boolean;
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
  update(focus?: Vec2, deltaSeconds?: number, camera?: Camera): PedestrianBatchMetrics;
  metrics(): PedestrianBatchMetrics;
  setVisible(visible: boolean): void;
  dispose(): void;
}

/**
 * Coat and top colours, weighted like a Lisbon street rather than a uniform:
 * mostly navy, black, greys, denim, cream and camel, with a few greens and
 * only two warm reds (R7 C6: the old nine-colour set put a third of people in
 * red).
 */
export const PEDESTRIAN_PALETTE = [
  0x1f2a3a, 0x2b2b2e, 0x4a4f55, 0x8a8f94, 0xe7e3da, 0xcdbb9a, 0x9a8463, 0x3e5872, 0x6f8fae,
  0x55603f, 0x2f5a57, 0xc9a227, 0x7d2f33, 0x9fb0a0, 0x5a3e36, 0xb46a55,
] as const;

function hashId(id: string): number {
  let hash = 2166136261;
  for (let index = 0; index < id.length; index += 1) {
    hash ^= id.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  // Mix the high bits too. Consecutive IDs otherwise share hair, hats and bags.
  hash = Math.imul(hash ^ (hash >>> 16), 0x7feb352d);
  hash = Math.imul(hash ^ (hash >>> 15), 0x846ca68b);
  return (hash ^ (hash >>> 16)) >>> 0;
}

export function createPedestrianBatch(
  source: PedestrianSource,
  options: PedestrianBatchOptions = {},
): PedestrianBatch {
  const capacity = Math.max(1, Math.floor(options.capacity ?? 128));
  const cullDistanceSquared = (options.cullDistance ?? Infinity) ** 2;
  const yOffset = options.yOffset ?? 0;
  const baseScale = Math.max(0.1, options.scale ?? 1);
  const palette = (options.colors ?? PEDESTRIAN_PALETTE).map((color) => new Color(color));
  const geometry = createPedestrianGeometry();
  const material = createPedestrianMaterial();
  const motion = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(
    DynamicDrawUsage,
  );
  const legs = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(
    DynamicDrawUsage,
  );
  geometry.setAttribute("pedLegs", legs);
  const styles = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(
    DynamicDrawUsage,
  );
  const poses = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(
    DynamicDrawUsage,
  );
  geometry.setAttribute("pedMotion", motion);
  geometry.setAttribute("pedPose", poses);
  geometry.setAttribute("pedStyle", styles);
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
  const frustum = new Frustum();
  const bounds = new Sphere(undefined, 1.28 * baseScale);
  const viewProjection = new Matrix4();
  let instances = 0;
  const near: PedestrianVisual[] = [],
    distant: PedestrianVisual[] = [];
  let casterCount = 0;
  if (options.shadowRange) {
    const depth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking });
    const pose = material.onBeforeCompile;
    depth.onBeforeCompile = (shader, renderer) => {
      const fragment = shader.fragmentShader;
      pose.call(material, shader, renderer);
      shader.fragmentShader = fragment;
    };
    mesh.customDepthMaterial = depth;
    // Keep near casters in a contiguous prefix of the same animated buffers.
    mesh.onBeforeShadow = () => {
      mesh.count = casterCount;
    };
    mesh.onAfterShadow = () => {
      mesh.count = instances;
    };
  }
  let visible = true;
  let frame = 0;
  const cycles = new Map<
    string,
    { phase: number; speed: number; frame: number; x: number; z: number; breath: number }
  >();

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
    update(focus, deltaSeconds = 1 / 60, camera) {
      const dt = Math.max(0, Math.min(0.1, deltaSeconds));
      frame++;
      if (!visible) {
        mesh.count = 0;
        instances = 0;
        return metrics();
      }
      const range = options.shadowRange?.() ?? 0;
      const origin = camera?.position ?? focus;
      if (options.shadowRange) mesh.castShadow = range > 0 && !!origin;
      const cullOffscreen = camera && (!mesh.castShadow || !!options.shadowRange);
      if (cullOffscreen) {
        camera.updateMatrixWorld();
        frustum.setFromProjectionMatrix(
          viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
        );
      }
      near.length = distant.length = 0;
      for (const pedestrian of source.agents()) {
        const state = pedestrian.state;
        if (state.activity === "ride") continue;
        const { x, y, z } = state.position;
        if (focus && (x - focus.x) ** 2 + (z - focus.z) ** 2 > cullDistanceSquared) continue;
        if (range > 0 && origin && (x - origin.x) ** 2 + (z - origin.z) ** 2 <= range * range) {
          near.push(pedestrian);
          continue;
        }
        if (cullOffscreen) {
          bounds.center.set(x, y + yOffset + 0.85 * baseScale, z);
          if (!frustum.intersectsSphere(bounds)) continue;
        }
        distant.push(pedestrian);
      }
      casterCount = Math.min(capacity, near.length);
      if (options.shadowRange) mesh.castShadow = casterCount > 0;
      let used = 0;
      const total = Math.min(capacity, near.length + distant.length);
      for (let i = 0; i < total; i++) {
        const pedestrian = (i < near.length ? near[i] : distant[i - near.length])!;
        const state = pedestrian.state;
        const { x, z } = state.position;
        const hash = hashId(state.id);
        const scale = baseScale * (0.9 + (hash % 23) * 0.008);
        const build = 0.85 + ((hash >>> 10) % 17) * 0.026;
        let cycle = cycles.get(state.id);
        if (!cycle) {
          cycle = { phase: (hash % 360) / 360, speed: 0, frame, x, z, breath: hash % 31 };
          cycles.set(state.id, cycle);
        }
        cycle.frame = frame;
        const speed =
          state.activity === "idle" ? 0 : Math.hypot(state.velocity.x, state.velocity.z);
        cycle.speed += (speed - cycle.speed) * (1 - Math.exp(-9 * dt));
        const run = Math.min(1, Math.max(0, (cycle.speed - 1.8) / 1.5));
        const amount = Math.min(1, cycle.speed / 0.4);
        // Use rendered displacement, including frames between simulation ticks.
        // Changes in build or height must not change the world-space plant speed.
        const distance = Math.min(0.7, Math.hypot(x - cycle.x, z - cycle.z));
        cycle.x = x;
        cycle.z = z;
        cycle.breath += dt * (1.1 + (hash % 13) * 0.048);
        const stride = 1.38 + run * 0.58;
        cycle.phase = (cycle.phase + distance / (stride * scale)) % 1;
        const gait = sampleGait(cycle.phase, stride, run);
        const walking = state.activity === "stumble" ? 0 : amount;
        legs.setXYZW(
          used,
          gait.left.hip * walking,
          gait.left.knee * walking,
          gait.right.hip * walking,
          gait.right.knee * walking,
        );
        const idle = Math.sin(cycle.breath);
        if (state.activity === "stumble") motion.setXYZW(used, idle, 0.06, -1.35, -0.035);
        else
          motion.setXYZW(used, idle + (gait.swing - idle) * amount, amount, run, gait.bob * amount);
        const pose = pedestrian.pose;

        styles.setXYZW(
          used,
          ((hash >>> 5) & 31) / 31,
          ((hash >>> 11) & 31) / 31,
          ((hash >>> 18) & 31) / 31,
          ((hash >>> 25) & 31) / 31,
        );
        helper.position.set(state.position.x, state.position.y + yOffset, state.position.z);
        helper.rotation.set(0, state.heading, 0);
        helper.scale.set(scale * build, scale, scale);
        helper.updateMatrix();
        mesh.setMatrixAt(used, helper.matrix);
        const holding =
          state.activity !== "stumble" &&
          !pose?.sit &&
          !pose?.photo &&
          !pose?.phone &&
          options.holdUmbrella?.(hash, helper.matrix);
        poses.setXYZW(
          used,
          pose?.sit ?? 0,
          holding ? -1 : (pose?.talk ?? 0),
          pose?.photo ?? 0,
          pose?.phone ?? 0,
        );
        const tint = palette[hash % palette.length] ?? palette[0];
        if (tint) mesh.setColorAt(used, tint);
        used += 1;
      }
      for (const [id, cycle] of cycles) if (cycle.frame !== frame) cycles.delete(id);
      mesh.count = used;
      instances = used;
      if (used > 0) {
        for (const attribute of [
          motion,
          legs,
          styles,
          poses,
          mesh.instanceMatrix,
          mesh.instanceColor,
        ]) {
          if (!attribute) continue;
          attribute.clearUpdateRanges();
          attribute.addUpdateRange(0, used * attribute.itemSize);
          attribute.needsUpdate = true;
        }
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
      mesh.customDepthMaterial?.dispose();
      mesh.dispose();
      geometry.dispose();
      material.dispose();
    },
  };
}
