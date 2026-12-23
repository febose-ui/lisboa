import {
  Box3,
  InstancedMesh,
  Matrix4,
  Mesh,
  Ray,
  Vector3,
  type Camera,
  type Object3D,
} from "three";
import type { GameRuntime } from "./runtime";
import type { Vec3 } from "../contracts";

/** A short, tapered sight line from the near plane to the vehicle silhouette.
 * Clip the interval against both faces of each slab as the radius grows. */
export function obstructsVehicle(eye: Vec3, centre: Vec3, radius: number, box: Box3) {
  let enter = 0;
  let leave = 1;
  const near = 0.32;
  for (const axis of axes) {
    for (const sign of sides) {
      const bound = sign > 0 ? box.max[axis] : box.min[axis];
      const start = sign * (eye[axis] - bound) - near;
      const end = sign * (centre[axis] - bound) - radius;
      if (start > 0 && end > 0) return false;
      if (start > 0) enter = Math.max(enter, start / (start - end));
      else if (end > 0) leave = Math.min(leave, start / (start - end));
      if (enter > leave) return false;
    }
  }
  return true;
}
const axes = ["x", "y", "z"] as const;
const sides = [-1, 1] as const;

/** Only mask individual street props for the current draw. The physics boom still
 * stops at walls. Restore the CPU transforms before signal updates or tile eviction. */
export function createCameraClearance() {
  const box = new Box3();
  const matrix = new Matrix4();
  const centre = new Vector3();
  const eye = new Vector3();
  const ray = new Ray();
  const hit = new Vector3();
  let radius = 0;
  let audit = false;
  let inside = false;
  let blocked = false;
  const hidden: { mesh: InstancedMesh; index: number; height: number }[] = [];

  const signs: Mesh[] = [];
  function measureBounds() {
    inside ||= box.containsPoint(eye);
    blocked ||=
      !!ray.intersectBox(box, hit) && hit.distanceToSquared(eye) < eye.distanceToSquared(centre);
  }
  function visit(object: Object3D) {
    if (!(object instanceof Mesh) || !object.visible) return;
    if (!object.geometry.boundingBox) object.geometry.computeBoundingBox();
    object.updateWorldMatrix(true, false);
    if (!(object instanceof InstancedMesh)) {
      box.copy(object.geometry.boundingBox!).applyMatrix4(object.matrixWorld);
      if (obstructsVehicle(eye, centre, radius, box)) {
        signs.push(object);
        object.visible = false;
      } else if (audit) measureBounds();
      return;
    }
    if (!object.count) return;
    if (!object.boundingSphere) object.computeBoundingSphere();
    const data = object.instanceMatrix;
    for (let i = 0; i < object.count; i++) {
      object.getMatrixAt(i, matrix);
      matrix.premultiply(object.matrixWorld);
      box.copy(object.geometry.boundingBox!).applyMatrix4(matrix);
      if (obstructsVehicle(eye, centre, radius, box)) {
        const index = 16 * i + 13;
        hidden.push({ mesh: object, index, height: data.array[index]! });
        data.array[index] = -10000;
        data.needsUpdate = true;
        if (!audit) continue;
        object.getMatrixAt(i, matrix);
        box.copy(object.geometry.boundingBox!).applyMatrix4(matrix.premultiply(object.matrixWorld));
      }
      if (audit) measureBounds();
    }
  }
  return {
    begin(camera: Camera, position: Vec3, halfWidth: number, measure = false) {
      eye.copy(camera.position);
      centre.copy(position);
      centre.y += 0.25;
      radius = halfWidth + 0.28;
      audit = measure;
      inside = blocked = false;
      if (measure) ray.set(eye, hit.subVectors(centre, eye).normalize());
    },
    visit,
    sample(camera: Camera) {
      const ndc = hit.copy(centre).project(camera);
      return {
        hidden: hidden.length + signs.length,
        inside,
        blocked,
        onScreen: Math.max(Math.abs(ndc.x), Math.abs(ndc.y), Math.abs(ndc.z)) <= 1,
      };
    },
    restore() {
      for (const { mesh, index, height } of hidden) {
        mesh.instanceMatrix.array[index] = height;
        mesh.instanceMatrix.needsUpdate = true;
      }
      hidden.length = 0;
      for (const sign of signs) sign.visible = true;
      signs.length = 0;
    },
  };
}

export function createDrivingView(runtime: GameRuntime) {
  const { world, camera, play, search, contacts, groundHeight, game, garageSites, interiors } =
    runtime;
  const clearance = createCameraClearance();
  const auditCamera = search.has("qa") && search.has("cameraAudit");
  const sight = new Vector3();
  return {
    prepare() {
      if (!world || !play.motor || play.cameraOverride) return;
      const centre = play.motor.pose.position;
      clearance.begin(camera, centre, play.motor.spec.halfExtents.x, auditCamera);
      world.visitStreetProps(camera.position, centre, clearance.visit);
      garageSites?.visitSigns(clearance.visit);
      runtime.crowd?.belem.visit(clearance.visit);
      interiors?.visitSigns(clearance.visit);
      if (auditCamera) {
        const eye = camera.position;
        sight.copy(centre).sub(eye);
        const length = sight.length();
        const wall = contacts?.obstacleProbe(eye, sight.normalize(), length);
        const sample = clearance.sample(camera);
        sample.inside ||= wall === 0 || eye.y < groundHeight(eye);
        sample.blocked ||= wall !== undefined;
        // The centre can remain visible after a compressed boom has cropped
        // the bumper. Measure its lower corners using the live suspension tilt.
        const { pose, spec } = play.motor;
        let bumperY = Infinity;
        for (const side of sides) {
          sight
            .copy(pose.groundPosition)
            .addScaledVector(pose.forward, -spec.halfExtents.z - 0.1)
            .addScaledVector(pose.up, 0.22)
            .addScaledVector(pose.right, side * spec.halfExtents.x * 0.86)
            .project(camera);
          bumperY = Math.min(bumperY, Math.abs(sight.z) > 1 ? -2 : sight.y);
        }
        game!.dataset.cameraAudit = JSON.stringify({ ...sample, bumperY });
      }
    },
    restore: clearance.restore,
  };
}
