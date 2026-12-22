import {
  DynamicDrawUsage,
  InstancedMesh,
  MeshBasicMaterial,
  Object3D,
  PlaneGeometry,
  type Scene,
} from "three";
import { falloff } from "./shadow-texture";
import type { Vec3 } from "../contracts";

// Keep contact under the feet and tyres even under cover or after sunset.
// Stamp soft contact patches in a single draw per batch, even in Fast mode.
export function contactShadows(scene: Scene, capacity: number) {
  const quad = new PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
  const material = new MeshBasicMaterial({
    map: falloff(),
    transparent: true,
    opacity: 0.66,
    color: 0x211c23,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  const batch = new InstancedMesh(quad, material, capacity);
  batch.name = "Ground contact";
  batch.count = 0;
  batch.frustumCulled = false;
  batch.instanceMatrix.setUsage(DynamicDrawUsage);
  scene.add(batch);
  const stamp = new Object3D();
  return {
    clear() {
      batch.count = 0;
    },
    add(p: Vec3, width: number, length: number, yaw: number, ground = p.y) {
      if (batch.count >= capacity) return;
      stamp.position.set(p.x, ground + 0.046, p.z);
      stamp.scale.set(width, 1, length);
      stamp.rotation.y = yaw;
      stamp.updateMatrix();
      batch.setMatrixAt(batch.count++, stamp.matrix);
    },
    flush() {
      batch.instanceMatrix.needsUpdate = true;
    },
  };
}
