import * as THREE from "three";
import type { Vec3, VehicleType } from "../contracts";
import { vehicleSpec, type VehicleSpec, type VehicleWheelSpec } from "./specs";
import type { VehiclePose } from "./vehicle";

/**
 * Original low-poly vehicle art. The hatchback is the Round 1 car; the other
 * five types share the rig and a simple body so a later art pass can replace
 * one builder without touching physics. No external or copied assets.
 */

export interface VehicleVisualWheel {
  readonly pivot: THREE.Group;
  readonly spin: THREE.Group;
  readonly radius: number;
}

export interface VehicleVisual {
  readonly group: THREE.Group;
  readonly wheels: readonly VehicleVisualWheel[];
  dispose(): void;
}

export interface VehicleVisualOptions {
  readonly castShadow?: boolean;
  readonly receiveShadow?: boolean;
}

interface Paint {
  readonly body: THREE.MeshStandardMaterial;
  readonly roof: THREE.MeshStandardMaterial;
  readonly trim: THREE.MeshStandardMaterial;
  readonly glass: THREE.MeshStandardMaterial;
  readonly accent: THREE.MeshStandardMaterial;
  readonly tire: THREE.MeshStandardMaterial;
  readonly hub: THREE.MeshStandardMaterial;
  readonly headlight: THREE.MeshStandardMaterial;
  readonly taillight: THREE.MeshStandardMaterial;
}

function makePaint(spec: VehicleSpec): Paint {
  return {
    body: new THREE.MeshStandardMaterial({
      color: spec.bodyColor,
      roughness: 0.58,
      metalness: 0.15,
    }),
    roof: new THREE.MeshStandardMaterial({
      color: spec.roofColor,
      roughness: 0.55,
      metalness: 0.12,
    }),
    trim: new THREE.MeshStandardMaterial({ color: spec.trimColor, roughness: 0.8 }),
    glass: new THREE.MeshStandardMaterial({
      color: spec.glassColor,
      roughness: 0.25,
      metalness: 0.35,
    }),
    accent: new THREE.MeshStandardMaterial({ color: spec.accentColor, roughness: 0.6 }),
    tire: new THREE.MeshStandardMaterial({ color: 0x17191a, roughness: 0.95 }),
    hub: new THREE.MeshStandardMaterial({ color: 0x8d9294, roughness: 0.45, metalness: 0.6 }),
    headlight: new THREE.MeshStandardMaterial({
      color: 0xf4e8c2,
      emissive: 0x5a4c1f,
      emissiveIntensity: 0.3,
      roughness: 0.3,
    }),
    taillight: new THREE.MeshStandardMaterial({
      color: 0x8e2a24,
      emissive: 0x3a0d0a,
      emissiveIntensity: 0.25,
    }),
  };
}

function box(
  width: number,
  height: number,
  depth: number,
  material: THREE.Material,
  x: number,
  y: number,
  z: number,
  rotationX = 0,
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
  mesh.position.set(x, y, z);
  mesh.rotation.x = rotationX;
  return mesh;
}

function addCarBody(
  group: THREE.Group,
  spec: VehicleSpec,
  paint: Paint,
  options: VehicleVisualOptions,
): void {
  const { x: hx, y: hy, z: hz } = spec.halfExtents;
  group.add(box(hx * 1.92, hy * 1.72, hz * 1.94, paint.body, 0, -hy * 0.03, 0));
  group.add(box(hx * 1.96, hy * 0.26, hz * 1.98, paint.trim, 0, -hy * 0.86, 0));
  group.add(box(hx * 1.5, hy * 0.36, hz * 0.96, paint.trim, 0, -hy * 0.97, 0));
  const cabin = box(hx * 1.68, hy * 1.42, hz * 1.1, paint.glass, 0, hy * 1.18, hz * 0.02);
  group.add(cabin);
  group.add(box(hx * 1.78, hy * 0.16, hz * 1.22, paint.roof, 0, hy * 1.95, hz * 0.02));
  group.add(box(hx * 1.88, hy * 0.16, hz * 0.18, paint.body, 0, hy * 0.32, -hz * 0.97));
  group.add(box(hx * 1.88, hy * 0.16, hz * 0.18, paint.body, 0, hy * 0.32, hz * 0.97));
  group.add(
    box(hx * 0.34, hy * 0.22, hz * 0.08, paint.headlight, -hx * 0.56, hy * 0.18, -hz * 1.01),
  );
  group.add(
    box(hx * 0.34, hy * 0.22, hz * 0.08, paint.headlight, hx * 0.56, hy * 0.18, -hz * 1.01),
  );
  group.add(box(hx * 0.3, hy * 0.2, hz * 0.07, paint.taillight, -hx * 0.58, hy * 0.2, hz * 1.01));
  group.add(box(hx * 0.3, hy * 0.2, hz * 0.07, paint.taillight, hx * 0.58, hy * 0.2, hz * 1.01));
  group.add(box(hx * 0.1, hy * 0.16, hz * 0.14, paint.trim, -hx * 1.04, hy * 0.62, -hz * 0.42));
  group.add(box(hx * 0.1, hy * 0.16, hz * 0.14, paint.trim, hx * 1.04, hy * 0.62, -hz * 0.42));
  group.add(box(hx * 1.06, hy * 0.09, hz * 0.34, paint.accent, 0, hy * 0.02, hz * 1.0));
  for (const mesh of group.children) {
    if (mesh instanceof THREE.Mesh) {
      mesh.castShadow = options.castShadow ?? false;
      mesh.receiveShadow = options.receiveShadow ?? false;
    }
  }
}

function addTaxiSign(group: THREE.Group, spec: VehicleSpec, paint: Paint): void {
  const sign = box(
    spec.halfExtents.x * 0.5,
    0.12,
    0.22,
    paint.roof,
    0,
    spec.halfExtents.y * 2.12,
    0,
  );
  group.add(sign);
  group.add(
    box(spec.halfExtents.x * 0.22, 0.05, 0.16, paint.accent, 0, spec.halfExtents.y * 2.22, 0),
  );
}

function addPoliceBar(group: THREE.Group, spec: VehicleSpec, paint: Paint): void {
  group.add(box(spec.halfExtents.x * 0.8, 0.08, 0.24, paint.trim, 0, spec.halfExtents.y * 2.1, 0));
  group.add(
    box(
      spec.halfExtents.x * 0.34,
      0.1,
      0.2,
      paint.accent,
      -spec.halfExtents.x * 0.28,
      spec.halfExtents.y * 2.18,
      0,
    ),
  );
  group.add(
    box(
      spec.halfExtents.x * 0.34,
      0.1,
      0.2,
      paint.headlight,
      spec.halfExtents.x * 0.28,
      spec.halfExtents.y * 2.18,
      0,
    ),
  );
}

function addVanBody(
  group: THREE.Group,
  spec: VehicleSpec,
  paint: Paint,
  options: VehicleVisualOptions,
): void {
  const { x: hx, y: hy, z: hz } = spec.halfExtents;
  group.add(box(hx * 1.94, hy * 1.9, hz * 1.94, paint.body, 0, 0, 0));
  group.add(box(hx * 1.9, hy * 0.5, hz * 1.9, paint.roof, 0, hy * 1.17, 0));
  group.add(box(hx * 1.72, hy * 0.5, hz * 0.06, paint.glass, 0, hy * 0.62, -hz * 0.97));
  group.add(box(hx * 0.06, hy * 0.34, hz * 0.72, paint.glass, -hx * 0.98, hy * 0.55, -hz * 0.1));
  group.add(box(hx * 0.06, hy * 0.34, hz * 0.72, paint.glass, hx * 0.98, hy * 0.55, -hz * 0.1));
  group.add(box(hx * 1.96, hy * 0.24, hz * 0.06, paint.accent, 0, -hy * 0.2, -hz * 1));
  group.add(
    box(hx * 0.3, hy * 0.18, hz * 0.06, paint.headlight, -hx * 0.62, hy * 0.02, -hz * 1.01),
  );
  group.add(box(hx * 0.3, hy * 0.18, hz * 0.06, paint.headlight, hx * 0.62, hy * 0.02, -hz * 1.01));
  for (const mesh of group.children) {
    if (mesh instanceof THREE.Mesh) {
      mesh.castShadow = options.castShadow ?? false;
      mesh.receiveShadow = options.receiveShadow ?? false;
    }
  }
}

function addBusBody(
  group: THREE.Group,
  spec: VehicleSpec,
  paint: Paint,
  options: VehicleVisualOptions,
): void {
  const { x: hx, y: hy, z: hz } = spec.halfExtents;
  group.add(box(hx * 1.96, hy * 1.94, hz * 1.96, paint.body, 0, 0, 0));
  group.add(box(hx * 1.9, hy * 0.16, hz * 1.94, paint.roof, 0, hy, 0));
  for (const side of [-1, 1]) {
    group.add(
      box(hx * 0.04, hy * 0.46, hz * 1.64, paint.glass, side * hx * 0.99, hy * 0.28, -hz * 0.06),
    );
  }
  group.add(box(hx * 1.62, hy * 0.62, hz * 0.04, paint.glass, 0, hy * 0.32, -hz * 0.995));
  group.add(box(hx * 1.9, hy * 0.12, hz * 1.9, paint.accent, 0, -hy * 0.3, 0));
  group.add(box(hx * 0.34, hy * 0.2, hz * 0.05, paint.headlight, -hx * 0.66, -hy * 0.55, -hz));
  group.add(box(hx * 0.34, hy * 0.2, hz * 0.05, paint.headlight, hx * 0.66, -hy * 0.55, -hz));
  for (const mesh of group.children) {
    if (mesh instanceof THREE.Mesh) {
      mesh.castShadow = options.castShadow ?? false;
      mesh.receiveShadow = options.receiveShadow ?? false;
    }
  }
}

function addMotorbikeBody(
  group: THREE.Group,
  spec: VehicleSpec,
  paint: Paint,
  options: VehicleVisualOptions,
): void {
  const { y: hy, z: hz } = spec.halfExtents;
  group.add(box(0.26, 0.3, 1.2, paint.body, 0, hy * 0.35, 0));
  group.add(box(0.44, 0.1, 0.36, paint.trim, 0, hy * 1.02, hz * 0.34));
  group.add(box(0.22, 0.14, 0.7, paint.roof, 0, hy * 0.72, hz * 0.2));
  group.add(box(0.7, 0.06, 0.06, paint.trim, 0, hy * 0.78, -hz * 0.62));
  group.add(box(0.08, 0.34, 0.55, paint.trim, 0, hy * 0.2, -hz * 0.42));
  group.add(box(0.16, 0.14, 0.05, paint.headlight, 0, hy * 0.5, -hz * 0.7));
  for (const mesh of group.children) {
    if (mesh instanceof THREE.Mesh) {
      mesh.castShadow = options.castShadow ?? false;
      mesh.receiveShadow = options.receiveShadow ?? false;
    }
  }
}

function makeWheel(wheel: VehicleWheelSpec, spec: VehicleSpec, paint: Paint): VehicleVisualWheel {
  const pivot = new THREE.Group();
  pivot.position.set(wheel.x, wheel.y - spec.suspension.restLength, wheel.z);
  const spin = new THREE.Group();
  pivot.add(spin);
  const width = spec.type === "motorbike" ? 0.14 : spec.type === "bus" ? 0.3 : 0.22;
  const tire = new THREE.Mesh(
    new THREE.CylinderGeometry(wheel.radius, wheel.radius, width, 14),
    paint.tire,
  );
  tire.rotation.z = Math.PI / 2;
  spin.add(tire);
  const hub = new THREE.Mesh(
    new THREE.CylinderGeometry(wheel.radius * 0.52, wheel.radius * 0.52, width * 1.06, 10),
    paint.hub,
  );
  hub.rotation.z = Math.PI / 2;
  spin.add(hub);
  return { pivot, spin, radius: wheel.radius };
}

export function createVehicleVisual(
  type: VehicleType,
  options: VehicleVisualOptions = {},
): VehicleVisual {
  const spec = vehicleSpec(type);
  const group = new THREE.Group();
  group.name = `vehicle-${type}`;
  const paint = makePaint(spec);
  switch (type) {
    case "van":
      addVanBody(group, spec, paint, options);
      break;
    case "bus":
      addBusBody(group, spec, paint, options);
      break;
    case "motorbike":
      addMotorbikeBody(group, spec, paint, options);
      break;
    default: {
      addCarBody(group, spec, paint, options);
      if (type === "taxi") addTaxiSign(group, spec, paint);
      if (type === "police") addPoliceBar(group, spec, paint);
    }
  }
  const wheels = spec.wheels.map((wheel) => {
    const visual = makeWheel(wheel, spec, paint);
    group.add(visual.pivot);
    return visual;
  });
  return {
    group,
    wheels,
    dispose() {
      const geometries = new Set<THREE.BufferGeometry>();
      const materials = new Set<THREE.Material>();
      group.traverse((object) => {
        if (!(object instanceof THREE.Mesh)) return;
        geometries.add(object.geometry);
        const material = object.material;
        if (Array.isArray(material)) for (const item of material) materials.add(item);
        else materials.add(material);
      });
      for (const geometry of geometries) geometry.dispose();
      for (const material of materials) material.dispose();
    },
  };
}

/** Applies a physics pose to the visual group and its wheel pivots. */
export function syncVehicleVisual(visual: VehicleVisual, pose: VehiclePose): void {
  visual.group.position.set(pose.position.x, pose.position.y, pose.position.z);
  visual.group.quaternion.set(pose.rotation.x, pose.rotation.y, pose.rotation.z, pose.rotation.w);
  for (let index = 0; index < visual.wheels.length; index++) {
    const wheelVisual = visual.wheels[index];
    const wheelPose = pose.wheels[index];
    if (!wheelVisual || !wheelPose) continue;
    wheelVisual.pivot.position.set(
      wheelPose.spec.x,
      wheelPose.spec.y - wheelPose.suspensionLength,
      wheelPose.spec.z,
    );
    wheelVisual.pivot.rotation.y = wheelPose.steering;
    wheelVisual.spin.rotation.x = wheelPose.rotation;
  }
}

export interface ChaseCameraOptions {
  readonly distance?: number;
  readonly height?: number;
  readonly lookAhead?: number;
  readonly lookHeight?: number;
}

export interface ChaseCameraTargets {
  readonly position: Vec3;
  readonly target: Vec3;
}

export function chaseCameraTargets(
  pose: VehiclePose,
  options: ChaseCameraOptions = {},
): ChaseCameraTargets {
  const distance = options.distance ?? 7.2;
  const height = options.height ?? 3.4;
  const lookAhead = options.lookAhead ?? 2.4;
  const lookHeight = options.lookHeight ?? 1.1;
  const ground = pose.groundPosition;
  return {
    position: {
      x: ground.x - pose.forward.x * distance,
      y: ground.y + height,
      z: ground.z - pose.forward.z * distance,
    },
    target: {
      x: ground.x + pose.forward.x * lookAhead,
      y: ground.y + lookHeight,
      z: ground.z + pose.forward.z * lookAhead,
    },
  };
}
