import { makeDataTexture } from "../rendering/texture-factory";
import * as THREE from "three";
import type { Vec3 } from "../contracts";
import type { VehiclePose } from "../vehicles";

const UP = new THREE.Vector3(0, 1, 0);

/** Small, surface-aligned ambient shadows that stay with the active character and car. */
export function contactFalloff() {
  const size = 32;
  const rgba = new Uint8Array(size * size * 4);
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      const x = (2 * col + 1) / size - 1;
      const z = (2 * row + 1) / size - 1;
      const value = Math.round(
        255 * (1 - THREE.MathUtils.smoothstep(x * x + z * z, 0.04, 0.98)) ** 1.8,
      );
      rgba.fill(value, (row * size + col) * 4, (row * size + col + 1) * 4);
    }
  }
  return makeDataTexture(
    { name: `contact-shadow`, role: "data", sampling: "linear" },
    rgba,
    size,
    size,
  );
}

function shadowMaterial() {
  const texture = contactFalloff();
  const geometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const material = new THREE.MeshBasicMaterial({
    color: "#171b1d",
    alphaMap: texture,
    transparent: true,
    opacity: 0.56,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
  });
  return { geometry, material, texture };
}

/** Reuse the visible walkers' exact instance order, transforms and GPU buffer. */
export function crowdContacts(crowd: THREE.InstancedMesh) {
  const { geometry, material, texture } = shadowMaterial();
  geometry.scale(0.94, 1, 0.75).translate(0, 0.045, -0.045);
  material.opacity = 0.42;
  const contacts = new THREE.InstancedMesh(geometry, material, 0);
  contacts.name = "Lisbon pedestrian contact shadows";
  contacts.frustumCulled = false;
  contacts.instanceMatrix = crowd.instanceMatrix;
  crowd.add(contacts);
  crowd.addEventListener("dispose", () => {
    contacts.removeFromParent();
    geometry.dispose();
    material.dispose();
    texture.dispose();
    contacts.dispose();
  });
  return contacts;
}
export function createContactShadows(scene: THREE.Scene) {
  const { geometry, material, texture } = shadowMaterial();
  const walker = new THREE.Mesh(geometry, material);
  const car = new THREE.Mesh(geometry, material);
  walker.name = "contact shadow: player";
  car.name = "contact shadow: car";
  walker.visible = car.visible = false;
  scene.add(walker, car);
  const normal = new THREE.Vector3();
  const base = new THREE.Vector3();
  const turn = new THREE.Quaternion();
  function place(
    mesh: THREE.Mesh,
    position: Vec3,
    surface: Vec3,
    heading: number,
    width: number,
    depth: number,
  ) {
    normal.set(surface.x, surface.y, surface.z).normalize();
    mesh.position.copy(position).addScaledVector(normal, 0.083);
    mesh.quaternion.setFromUnitVectors(UP, normal).multiply(turn.setFromAxisAngle(UP, heading));
    mesh.scale.set(width, 1, depth);
    mesh.visible = true;
  }
  return {
    walker(position: Vec3, slope: Vec3, heading: number, grounded: boolean) {
      walker.visible = false;
      if (grounded && slope.y > 0.58) place(walker, position, slope, heading, 0.94, 0.91);
    },
    vehicle(pose: VehiclePose, heading: number, width: number, length: number) {
      car.visible = false;
      const contacts = pose.wheels.filter(
        (wheel) => wheel.contact && wheel.contactPoint && wheel.contactNormal,
      );
      if (contacts.length < 2) return;
      normal.set(0, 0, 0);
      base.set(0, 0, 0);
      for (const wheel of contacts) {
        const point = wheel.contactPoint!;
        const slope = wheel.contactNormal!;
        base.x += point.x;
        base.y += point.y;
        base.z += point.z;
        normal.x += slope.x;
        normal.y += slope.y;
        normal.z += slope.z;
      }
      base.divideScalar(contacts.length);
      normal.normalize();
      if (normal.y < 0.58) return;
      const { x, z } = pose.groundPosition;
      const y = base.y - ((x - base.x) * normal.x + (z - base.z) * normal.z) / normal.y;
      place(car, { x, y, z }, normal, heading, width * 1.24, length * 1.12);
    },
    hideCar() {
      car.visible = false;
    },
    dispose() {
      walker.removeFromParent();
      car.removeFromParent();
      geometry.dispose();
      material.dispose();
      texture.dispose();
    },
  };
}
