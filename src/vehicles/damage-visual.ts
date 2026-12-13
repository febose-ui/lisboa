import { makeDataTexture } from "../rendering/texture-factory";
import * as THREE from "three";
import type { VehicleHandle } from "./vehicle";

type Dents = VehicleHandle["dents"];

function smokeTexture(): THREE.DataTexture {
  const size = 32;
  const bytes = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const radius = Math.hypot(x - 15.5, y - 15.5) / 15.5;
      const grain = 0.79 + 0.21 * Math.sin(x * 0.67 + y * 0.73) ** 2;
      bytes[i] = bytes[i + 1] = bytes[i + 2] = 255;
      bytes[i + 3] = 255 * Math.max(0, 1 - radius * radius) ** 2 * grain;
    }
  }
  const texture = makeDataTexture(
    { name: `vehicle-damage`, role: "color", sampling: "linear" },
    bytes,
    size,
    size,
  );
  return texture;
}

export function createDamageVisual(
  root: THREE.Group,
  body: THREE.Object3D,
  halfWidth: number,
  halfLength: number,
) {
  const last = { front: 0, rear: 0, left: 0, right: 0 };
  const originals = new Map<THREE.Mesh, Float32Array>();
  const point = new THREE.Vector3();
  const basis = new THREE.Matrix4();
  const inverse = new THREE.Matrix4();
  let texture: THREE.DataTexture | undefined;
  const puffs: { sprite: THREE.Sprite; origin: THREE.Vector3; age: number }[] = [];
  let nextPuff = 0;
  let cursor = 0;

  function deform(dents: Dents) {
    root.updateWorldMatrix(true, true);
    const rootInverse = root.matrixWorld.clone().invert();
    body.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      const position = object.geometry.getAttribute("position");
      if (!(position instanceof THREE.BufferAttribute)) return;
      let original = originals.get(object);
      if (!original) {
        original = Float32Array.from(position.array);
        originals.set(object, original);
      }
      basis.multiplyMatrices(rootInverse, object.matrixWorld);
      inverse.copy(basis).invert();
      for (let i = 0; i < position.count; i++) {
        point.fromArray(original, i * 3).applyMatrix4(basis);
        const x = point.x / halfWidth;
        const z = point.z / halfLength;
        const end = THREE.MathUtils.smoothstep(Math.abs(z), 0.4, 1);
        const flank = THREE.MathUtils.smoothstep(Math.abs(x), 0.55, 1) * (1 - 0.65 * end);
        const frontRear = end * (z < 0 ? dents.front : dents.rear);
        const side = flank * (x < 0 ? dents.left : dents.right);
        point.z *= 1 - 0.19 * frontRear;
        point.x *= 1 - 0.23 * side;
        point.y += (frontRear + side) * (0.03 + 0.09 * Math.sin(x * 8 + z * 3));
        point.applyMatrix4(inverse);
        position.setXYZ(i, point.x, point.y, point.z);
      }
      position.needsUpdate = true;
      object.geometry.computeVertexNormals();
      object.geometry.computeBoundingSphere();
    });
    Object.assign(last, dents);
  }

  return {
    update(vehicle: VehicleHandle, delta: number) {
      const { dents } = vehicle;
      if (
        last.front !== dents.front ||
        last.rear !== dents.rear ||
        last.left !== dents.left ||
        last.right !== dents.right
      )
        deform(dents);
      const { integrity } = vehicle.state;
      if (integrity < 0.4 && nextPuff <= 0) {
        if (!texture) texture = smokeTexture();
        if (puffs.length < 7) {
          const sprite = new THREE.Sprite(
            new THREE.SpriteMaterial({
              map: texture,
              depthWrite: false,
              transparent: true,
            }),
          );
          root.add(sprite);
          puffs.push({ sprite, origin: new THREE.Vector3(), age: 2 });
        }
        const puff = puffs[cursor++ % puffs.length]!;
        puff.origin.copy(root.localToWorld(point.set(0, 0.25, -halfLength * 0.66)));
        puff.sprite.material.color.set(integrity === 0 ? 0x272424 : 0x645e58);
        puff.age = 0;
        nextPuff = integrity === 0 ? 0.22 : 0.34;
      }
      nextPuff -= delta;
      for (const [i, puff] of puffs.entries()) {
        puff.age += delta;
        puff.sprite.visible = puff.age < 1.65;
        if (!puff.sprite.visible) continue;
        puff.sprite.material.opacity = (1 - puff.age / 1.65) * 0.73;
        const size = 0.35 + puff.age * 1.35;
        puff.sprite.scale.setScalar(size);
        point.copy(puff.origin);
        point.x += puff.age * (0.6 + Math.sin(i) * 0.4);
        point.y += puff.age * 1.45;
        puff.sprite.position.copy(root.worldToLocal(point));
      }
    },
    dispose() {
      for (const { sprite } of puffs) sprite.material.dispose();
      texture?.dispose();
    },
  };
}
