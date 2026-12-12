import { PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { frameTightCorner } from "./game-camera";

describe("chase camera at a wall", () => {
  const base = new Vector3(0, 40, 0);
  it.each([1, 1.38, 1.86, 2, 2.6, 6])("keeps the normal view for half-length %s", (halfLength) => {
    const eye = new Vector3(0, 44, 7.1 + (halfLength - 1.86) * 1.85);
    const original = eye.clone();
    expect(frameTightCorner(eye, base, halfLength)).toBe(0);
    expect(eye).toEqual(original);
  });

  it("keeps a hatchback's lower rear edge visible through the Bica approach", () => {
    const camera = new PerspectiveCamera(54, 16 / 9, 0.08, 1200);
    const bumper = new Vector3(0.73, 40.22, 1.96);
    for (let d = 1.45; d < 7.1; d += 0.1) {
      camera.position.set(0, 41.55 + (d * 2.55) / 7.1, d);
      const blend = frameTightCorner(camera.position, base, 1.86);
      camera.lookAt(new Vector3(0, 41.4, -2).lerp(new Vector3(0, 40.58, 0), blend));
      camera.updateMatrixWorld();
      const p = bumper.clone().project(camera);
      expect(Math.abs(p.z)).toBeLessThan(1);
      expect(p.y).toBeGreaterThan(-0.96);
    }
  });
});
