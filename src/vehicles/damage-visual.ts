import * as THREE from "three";
import type { VehicleHandle } from "./vehicle";

export type Dents = VehicleHandle["dents"];

/** Moves a chassis-space point with the crumpled panel around it. */
export function dentPoint(
  point: THREE.Vector3,
  dents: Dents,
  halfWidth: number,
  halfLength: number,
) {
  const x = point.x / halfWidth;
  const z = point.z / halfLength;
  const end = THREE.MathUtils.smoothstep(Math.abs(z), 0.4, 1);
  const flank = THREE.MathUtils.smoothstep(Math.abs(x), 0.55, 1) * (1 - 0.65 * end);
  const frontRear = end * (z < 0 ? dents.front : dents.rear);
  const side = flank * (x < 0 ? dents.left : dents.right);
  point.z *= 1 - 0.19 * frontRear;
  point.x *= 1 - 0.23 * side;
  point.y += (frontRear + side) * (0.03 + 0.09 * Math.sin(x * 8 + z * 3));
  return point;
}

/** Evaluate the radial puff in sprite space, independent of the city renderer.
 * The angle changes between puffs so overlapping wisps do not line up. */
function smokeMaterial(index: number) {
  const material = new THREE.SpriteMaterial({
    depthWrite: false,
    transparent: true,
    rotation: index * 2.39996,
  });
  material.name = "vehicle-smoke";
  material.onBeforeCompile = (shader) => {
    shader.vertexShader =
      "varying vec2 puffPosition;\n" +
      shader.vertexShader.replace(
        "#include <uv_vertex>",
        "#include <uv_vertex>\n puffPosition=uv*2.0-1.0;",
      );
    shader.fragmentShader =
      "varying vec2 puffPosition;\n" +
      shader.fragmentShader.replace(
        "#include <map_fragment>",
        `
      float puffRadius=max(0.0,1.0-dot(puffPosition,puffPosition));
      float eddy=sin(9.0*puffPosition.x+2.0*sin(5.0*puffPosition.y))*sin(7.0*puffPosition.y-3.0*puffPosition.x);
      diffuseColor.a*=puffRadius*puffRadius*(0.82+0.18*eddy);
    `,
      );
  };
  return material;
}

export function createDamageVisual(
  root: THREE.Group,
  body: THREE.Object3D,
  halfWidth: number,
  halfLength: number,
  onDent?: (dents: Dents) => void,
) {
  const last = { front: 0, rear: 0, left: 0, right: 0 };
  const originals = new Map<THREE.Mesh, Float32Array>();
  const point = new THREE.Vector3();
  const basis = new THREE.Matrix4();
  const inverse = new THREE.Matrix4();
  const puffs: { sprite: THREE.Sprite; origin: THREE.Vector3; age: number }[] = [];
  let nextPuff = 0;
  let cursor = 0;

  function deform(dents: Dents) {
    root.updateWorldMatrix(true, true);
    const rootInverse = root.matrixWorld.clone().invert();
    body.traverse((object) => {
      if (!(object instanceof THREE.Mesh) || object.userData.sharedVertices) return;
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
        dentPoint(
          point.fromArray(original, i * 3).applyMatrix4(basis),
          dents,
          halfWidth,
          halfLength,
        ).applyMatrix4(inverse);
        position.setXYZ(i, point.x, point.y, point.z);
      }
      position.needsUpdate = true;
      // Panes shot out are left off the index but still need their normals.
      const { index } = object.geometry;
      object.geometry.setIndex(null);
      object.geometry.computeVertexNormals();
      object.geometry.setIndex(index);
      object.geometry.computeBoundingSphere();
    });
    Object.assign(last, dents);
    onDent?.(dents);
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
        if (puffs.length < 7) {
          const sprite = new THREE.Sprite(smokeMaterial(puffs.length));
          root.add(sprite);
          puffs.push({ sprite, origin: new THREE.Vector3(), age: 2 });
        }
        const puff = puffs[cursor++ % puffs.length]!;
        const engine =
          vehicle.type === "motorbike"
            ? 0
            : vehicle.type === "bus" || vehicle.type === "tuktuk"
              ? 0.8
              : -0.66;
        puff.origin.copy(root.localToWorld(point.set(0, 0.25, halfLength * engine)));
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
    },
  };
}
