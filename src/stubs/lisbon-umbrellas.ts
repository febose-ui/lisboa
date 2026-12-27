import {
  Color,
  DoubleSide,
  DynamicDrawUsage,
  InstancedMesh,
  type Matrix4,
  MeshLambertMaterial,
} from "three";
import { MeshKit } from "../world/landmarks/lisbon/kit";

const cloth = [0x9e2b43, 0x33797d, 0x324766, 0xd78b28, 0x273440, 0x753555, 0x567aa1, 0x355d49].map(
  (value) => new Color(value),
);

/** A single rain-only draw call. Use the same transforms, cull and height as the wearer. */
export function createUmbrellas(capacity: number) {
  const shape = new MeshKit();
  const point = (index: number, radius: number, y: number) => {
    const angle = (index * Math.PI) / 8;
    return { x: 0.12 + Math.cos(angle) * radius, y, z: -0.15 + Math.sin(angle) * radius };
  };
  const top = point(0, 0, 2.095);
  for (let i = 0; i < 16; i++) {
    const tint = i % 2 ? 0xf3f3f3 : 0xffffff;
    const a = point(i, 0.36, 2.015),
      b = point(i + 1, 0.36, 2.015);
    const c = point(i, 0.546, i % 2 ? 1.895 : 1.846),
      d = point(i + 1, 0.546, i % 2 ? 1.846 : 1.895);
    shape.tri(top.x, top.y, top.z, b.x, b.y, b.z, a.x, a.y, a.z, tint);
    shape.quad(a, b, d, c, tint);
  }
  shape.beam({ x: 0.27, y: 1.035, z: -0.23 }, { ...top, y: 2.136 }, 0.017, 0.017, 0x595b60);
  shape.box(0.26, 1.08, -0.23, 0.018, 0.066, 0.018, 0, 0x2a2a2d);
  const object = new InstancedMesh(
    shape.build(),
    new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }),
    capacity,
  );
  object.instanceMatrix.setUsage(DynamicDrawUsage);
  object.setColorAt(0, cloth[0]!);
  object.name = "Lisbon rain canopies";
  object.visible = false;
  object.count = 0;
  object.frustumCulled = false;
  let rain = 0;
  return {
    object,
    begin(intensity: number) {
      rain = intensity;
      object.count = 0;
    },
    hold(hash: number, matrix: Matrix4) {
      if (
        rain < 0.12 ||
        object.count >= capacity ||
        (hash % 1000) / 1000 > Math.min(0.87, (rain - 0.12) * 1.24)
      )
        return false;
      object.setMatrixAt(object.count, matrix);
      object.setColorAt(object.count, cloth[(hash >>> 12) % cloth.length]!);
      object.count++;
      return true;
    },
    end() {
      object.visible = object.count > 0;
      if (object.visible) {
        object.instanceMatrix.needsUpdate = true;
        if (object.instanceColor) object.instanceColor.needsUpdate = true;
      }
    },
  };
}
