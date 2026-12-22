import { Box3, Group, InstancedMesh, Matrix4, Ray, Vector3 } from "three";
import type { Vec3, Vehicle } from "../contracts";
import { radius } from "./leash";

// The scaffold has no physics bodies. Cache its building bounds once and test
// the moving hatchback in car-local space against its expanded body.
export function fixtureSweep(fixture: Group, vehicle: Vehicle) {
  const buildings: Box3[] = [];
  const matrix = new Matrix4();
  if (fixture.visible)
    for (const mesh of fixture.children) {
      if (!(mesh instanceof InstancedMesh)) continue;
      mesh.geometry.computeBoundingBox();
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, matrix);
        const box = mesh.geometry.boundingBox!.clone().applyMatrix4(matrix);
        if (box.max.y > 1) buildings.push(box.expandByScalar(radius));
      }
    }
  const car = new Box3(new Vector3(-0.85, 0.22, -1.8), new Vector3(0.85, 1.28, 1.8)).expandByScalar(
    radius,
  );
  const ray = new Ray(),
    point = new Vector3(),
    up = new Vector3(0, 1, 0);
  const hit = { time_of_impact: 1, normal1: new Vector3() };
  function check(box: Box3, length: number, yaw: number) {
    if (box.containsPoint(ray.origin) || !ray.intersectBox(box, point)) return;
    const fraction = point.distanceTo(ray.origin) / length;
    if (fraction >= hit.time_of_impact) return;
    hit.time_of_impact = fraction;
    const n = hit.normal1;
    if (Math.abs(point.x - box.min.x) < 1e-6) n.set(-1, 0, 0);
    else if (Math.abs(point.x - box.max.x) < 1e-6) n.set(1, 0, 0);
    else if (Math.abs(point.z - box.min.z) < 1e-6) n.set(0, 0, -1);
    else if (Math.abs(point.z - box.max.z) < 1e-6) n.set(0, 0, 1);
    else n.set(0, ray.direction.y > 0 ? -1 : 1, 0);
    n.applyAxisAngle(up, yaw);
  }
  return (origin: Vec3, delta: Vec3) => {
    hit.time_of_impact = 1;
    ray.origin.copy(origin);
    const length = ray.direction.copy(delta).length();
    if (length < 1e-6) return null;
    ray.direction.normalize();
    for (const box of buildings) check(box, length, 0);
    const { position, heading } = vehicle.state;
    ray.origin.sub(position).applyAxisAngle(up, -heading);
    ray.direction.applyAxisAngle(up, -heading);
    check(car, length, heading);
    return hit.time_of_impact < 1 ? hit : null;
  };
}
