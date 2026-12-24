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
 * A bounded crowd of animated original low-poly humans: one draw for people near
 * the camera and one for the simpler figures beyond them. Agents in the `ride`
 * activity (inside a tram or funicular) are hidden until they alight.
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
  /** Beyond this distance from the camera people use the simpler figure. */
  readonly detailDistance?: number;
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
  /**
   * The near layer, with the distant layer as its child. Its instance matrices
   * list everyone, near first, for overlays such as contact shadows.
   */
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
  const material = createPedestrianMaterial();
  const detailDistance = options.detailDistance ?? 28;
  let depth: MeshDepthMaterial | undefined;
  if (options.shadowRange) {
    depth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking });
    const pose = material.onBeforeCompile;
    depth.onBeforeCompile = (shader, renderer) => {
      const fragment = shader.fragmentShader;
      pose.call(material, shader, renderer);
      shader.fragmentShader = fragment;
    };
  }

  /** One level of detail with its own per-person attributes. */
  function createLayer(detail: "near" | "far") {
    const geometry = createPedestrianGeometry(detail);
    const attribute = () =>
      new InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(DynamicDrawUsage);
    const motion = attribute(),
      legs = attribute(),
      styles = attribute(),
      poses = attribute();
    geometry.setAttribute("pedLegs", legs);
    geometry.setAttribute("pedMotion", motion);
    geometry.setAttribute("pedPose", poses);
    geometry.setAttribute("pedStyle", styles);
    const mesh = new InstancedMesh(geometry, material, capacity);
    mesh.name = detail === "near" ? "pedestrians:instanced" : "pedestrians:distant";
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.castShadow = options.castShadow ?? false;
    mesh.receiveShadow = options.receiveShadow ?? false;
    mesh.frustumCulled = false;
    mesh.count = 0;
    const layer = {
      mesh,
      motion,
      legs,
      styles,
      poses,
      triangles: (geometry.getIndex()?.count ?? geometry.getAttribute("position").count) / 3,
      instances: 0,
      casters: 0,
      upload(matrices: number) {
        for (const [buffer, count] of [
          [motion, layer.instances],
          [legs, layer.instances],
          [styles, layer.instances],
          [poses, layer.instances],
          [mesh.instanceMatrix, matrices],
          [mesh.instanceColor, layer.instances],
        ] as const) {
          if (!buffer || count === 0) continue;
          buffer.clearUpdateRanges();
          buffer.addUpdateRange(0, count * buffer.itemSize);
          buffer.needsUpdate = true;
        }
      },
      dispose() {
        mesh.dispose();
        geometry.dispose();
      },
    };
    if (depth) {
      mesh.customDepthMaterial = depth;
      // Keep casters in a contiguous prefix of the same animated buffers.
      mesh.onBeforeShadow = () => {
        mesh.count = layer.casters;
      };
      mesh.onAfterShadow = () => {
        mesh.count = layer.instances;
      };
    }
    return layer;
  }
  const close = createLayer("near");
  const remote = createLayer("far");
  const mesh = close.mesh;
  mesh.add(remote.mesh);
  const baseTriangles = close.triangles;
  const helper = new Object3D();
  const frustum = new Frustum();
  const bounds = new Sphere(undefined, 1.28 * baseScale);
  const viewProjection = new Matrix4();
  let instances = 0;
  const lists = {
    closeCasters: [] as PedestrianVisual[],
    close: [] as PedestrianVisual[],
    remoteCasters: [] as PedestrianVisual[],
    remote: [] as PedestrianVisual[],
  };
  let visible = true;
  let frame = 0;
  const cycles = new Map<
    string,
    { phase: number; speed: number; frame: number; x: number; z: number; breath: number }
  >();

  const metrics = (): PedestrianBatchMetrics => ({
    drawCalls: visible ? Number(close.instances > 0) + Number(remote.instances > 0) : 0,
    instances,
    capacity,
    triangles: close.triangles * close.instances + remote.triangles * remote.instances,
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
        for (const layer of [close, remote]) layer.mesh.count = layer.instances = 0;
        instances = 0;
        return metrics();
      }
      const range = options.shadowRange?.() ?? 0;
      const origin = camera?.position ?? focus;
      const casting = options.shadowRange ? range > 0 && !!origin : (options.castShadow ?? false);
      const cullOffscreen = camera && (!casting || !!options.shadowRange);
      if (cullOffscreen) {
        camera.updateMatrixWorld();
        frustum.setFromProjectionMatrix(
          viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
        );
      }
      for (const list of Object.values(lists)) list.length = 0;
      for (const pedestrian of source.agents()) {
        const state = pedestrian.state;
        if (state.activity === "ride") continue;
        const { x, y, z } = state.position;
        if (focus && (x - focus.x) ** 2 + (z - focus.z) ** 2 > cullDistanceSquared) continue;
        // Without a camera there is no viewpoint to simplify for.
        const simple =
          camera !== undefined &&
          (x - camera.position.x) ** 2 +
            (y - camera.position.y) ** 2 +
            (z - camera.position.z) ** 2 >
            detailDistance * detailDistance;
        if (range > 0 && origin && (x - origin.x) ** 2 + (z - origin.z) ** 2 <= range * range) {
          (simple ? lists.remoteCasters : lists.closeCasters).push(pedestrian);
          continue;
        }
        if (cullOffscreen) {
          bounds.center.set(x, y + yOffset + 0.85 * baseScale, z);
          if (!frustum.intersectsSphere(bounds)) continue;
        }
        (simple ? lists.remote : lists.close).push(pedestrian);
      }
      const detailed = lists.closeCasters.length + lists.close.length;
      close.instances = Math.min(capacity, detailed);
      close.casters = Math.min(capacity, lists.closeCasters.length);
      const order = lists.closeCasters.concat(lists.close, lists.remoteCasters, lists.remote);
      const total = Math.min(capacity, order.length);
      remote.instances = total - close.instances;
      remote.casters = Math.min(remote.instances, lists.remoteCasters.length);
      if (options.shadowRange)
        for (const layer of [close, remote]) layer.mesh.castShadow = layer.casters > 0;
      for (let i = 0; i < total; i++) {
        const pedestrian = order[i]!;
        const layer = i < close.instances ? close : remote;
        const used = i - (layer === close ? 0 : close.instances);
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
        layer.legs.setXYZW(
          used,
          gait.left.hip * walking,
          gait.left.knee * walking,
          gait.right.hip * walking,
          gait.right.knee * walking,
        );
        const idle = Math.sin(cycle.breath);
        if (state.activity === "stumble") layer.motion.setXYZW(used, idle, 0.06, -1.35, -0.035);
        else
          layer.motion.setXYZW(
            used,
            idle + (gait.swing - idle) * amount,
            amount,
            run,
            gait.bob * amount,
          );
        const pose = pedestrian.pose;

        layer.styles.setXYZW(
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
        mesh.setMatrixAt(i, helper.matrix);
        if (layer === remote) remote.mesh.setMatrixAt(used, helper.matrix);
        const holding =
          state.activity !== "stumble" &&
          !pose?.sit &&
          !pose?.photo &&
          !pose?.phone &&
          options.holdUmbrella?.(hash, helper.matrix);
        layer.poses.setXYZW(
          used,
          pose?.sit ?? 0,
          holding ? -1 : (pose?.talk ?? 0),
          pose?.photo ?? 0,
          pose?.phone ?? 0,
        );
        const tint = palette[hash % palette.length] ?? palette[0];
        if (tint) layer.mesh.setColorAt(used, tint);
      }
      for (const [id, cycle] of cycles) if (cycle.frame !== frame) cycles.delete(id);
      instances = total;
      for (const layer of [close, remote]) layer.mesh.count = layer.instances;
      close.upload(total);
      remote.upload(remote.instances);
      return metrics();
    },
    metrics,
    setVisible(next) {
      visible = next;
      mesh.visible = next;
    },
    dispose() {
      mesh.removeFromParent();
      depth?.dispose();
      close.dispose();
      remote.dispose();
      material.dispose();
    },
  };
}
