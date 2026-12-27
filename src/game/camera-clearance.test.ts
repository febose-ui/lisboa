import { Box3, BoxGeometry, InstancedMesh, Matrix4, Mesh, PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { createSignalTile } from "../stubs/lisbon-signals";
import { createCameraClearance, obstructsVehicle } from "./camera-clearance";

describe("vehicle camera clearance", () => {
  it("clears the signal and its active lens at the (-60, -250) Baixa teleport and restores both", () => {
    const camera = new PerspectiveCamera();
    // The requested point lies in a façade. safeGroundPoint snaps to the cross street.
    camera.position.set(-58.76, 14.54, -221.76);
    const centre = new Vector3(-51.95, 11.02, -223.83);
    camera.lookAt(centre);
    camera.updateMatrixWorld();
    const tile = createSignalTile(
      [
        { x: -57.418, z: -222.173 },
        { x: -65, z: -222 },
      ],
      {
        getHeightAt: () => 10.45,
        raycastGround: () => undefined,
      },
    )!;
    tile.update(() => ({ aspect: "red", yaw: -1.27 }));
    const parts = tile.group.children as InstancedMesh[];
    const originals = parts.map((m) => m.instanceMatrix.array.slice());
    const clearance = createCameraClearance();
    clearance.begin(camera, centre, 0.88, true);
    parts.forEach(clearance.visit);
    expect(clearance.sample(camera)).toEqual({
      hidden: 2,
      inside: false,
      blocked: false,
      onScreen: true,
    });
    for (const mesh of parts) {
      expect(mesh.instanceMatrix.array[13]).toBeLessThan(-1000);
      expect(mesh.instanceMatrix.array[29]).toBeGreaterThan(10);
    }
    clearance.restore();
    parts.forEach((mesh, i) => expect(mesh.instanceMatrix.array).toEqual(originals[i]));
    camera.position.set(-45, 14, -225);
    clearance.begin(camera, centre, 0.88);
    parts.forEach(clearance.visit);
    expect(clearance.sample(camera).hidden).toBe(0);
    tile.dispose();
  });

  it("includes the near plane and vehicle shoulders but excludes distant and off-axis props", () => {
    const eye = new Vector3(0, 4, 0);
    const centre = new Vector3(0, 1, -7);
    function test(x: number, y: number, z: number) {
      return obstructsVehicle(
        eye,
        centre,
        1.15,
        new Box3().setFromCenterAndSize(new Vector3(x, y, z), new Vector3(0.1, 0.1, 0.1)),
      );
    }
    expect(test(0, 4, 0)).toBe(true);
    expect(test(0.26, 4, 0)).toBe(true);
    expect(test(0.95, 1, -6.8)).toBe(true);
    expect(test(0.95, 4, 0)).toBe(false);
    expect(test(0, 1, -10)).toBe(false);
    expect(test(0, 4, 1)).toBe(false);
    expect(test(0, 0.2, -2)).toBe(false);
  });

  it("restores street-facing shop signs without reviving hidden ones", () => {
    const sign = new Mesh(new BoxGeometry(3, 0.7, 0.12));
    sign.position.set(0, 3, -2);
    const hidden = sign.clone();
    hidden.visible = false;
    const clearance = createCameraClearance();
    const camera = new PerspectiveCamera();
    camera.position.set(0, 4, 0);
    clearance.begin(camera, new Vector3(0, 1, -7), 1);
    clearance.visit(sign);
    clearance.visit(hidden);
    expect(sign.visible).toBe(false);
    clearance.restore();
    expect(sign.visible).toBe(true);
    expect(hidden.visible).toBe(false);
  });

  it("respects parent transforms, changing tree geometry and inactive slots", () => {
    const mesh = new InstancedMesh(new BoxGeometry(1, 1, 1), undefined, 2);
    mesh.position.x = -12;
    mesh.setMatrixAt(0, new Matrix4().makeTranslation(12, 0, -3));
    mesh.setMatrixAt(1, new Matrix4().makeTranslation(12, 3, -3));
    mesh.count = 1;
    const clearance = createCameraClearance();
    const camera = new PerspectiveCamera();
    camera.position.set(0, 4, 0);
    clearance.begin(camera, new Vector3(0, 1, -7), 1);
    clearance.visit(mesh);
    expect(clearance.sample(camera).hidden).toBe(0);
    mesh.geometry = new BoxGeometry(2, 7, 2);
    clearance.visit(mesh);
    expect(clearance.sample(camera).hidden).toBe(1);
    clearance.restore();
    expect(mesh.instanceMatrix.array[13]).toBe(0);
  });
});
