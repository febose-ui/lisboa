import { Box3, BufferAttribute, Sphere, type BufferGeometry } from "three";

export function setStaticBounds(geometry: BufferGeometry) {
  const position = geometry.getAttribute("position");
  if (
    !(position instanceof BufferAttribute) ||
    position.normalized ||
    position.itemSize !== 3 ||
    !(position.array instanceof Float32Array) ||
    geometry.morphAttributes.position
  ) {
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    return;
  }
  const positions = position.array;
  const box = new Box3().setFromArray(positions);
  const sphere = new Sphere();
  const centre = box.getCenter(sphere.center);
  let radiusSquared = 0;
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i]! - centre.x;
    const y = positions[i + 1]! - centre.y;
    const z = positions[i + 2]! - centre.z;
    radiusSquared = Math.max(radiusSquared, x * x + y * y + z * z);
  }
  sphere.radius = Math.sqrt(radiusSquared);
  geometry.boundingBox = box;
  geometry.boundingSphere = sphere;
}
