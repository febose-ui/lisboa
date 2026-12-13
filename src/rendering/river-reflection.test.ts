import { PerspectiveCamera, Vector3, Group, Mesh } from "three";
import { it, expect } from "vitest";
import { reflectedView, reflectInRiver } from "./river-reflection";
it("mirrors the view and clips geometry below tide level", () => {
  const camera = new PerspectiveCamera(60, 1.6, 0.1, 1500),
    mirror = new PerspectiveCamera();
  camera.position.set(1, 6, 9);
  camera.lookAt(1, 1, -10);
  expect(reflectedView(camera, 1, mirror)).toBe(true);
  expect(mirror.position.y).toBe(-4);
  expect(new Vector3(1, 0, -10).project(mirror).z).toBeLessThan(-1);
  expect(new Vector3(1, 2, -10).project(mirror).z).toBeGreaterThan(-1);
  expect(new Vector3(1, 1, -10).project(mirror).z).toBeCloseTo(-1);
});
it("adds complete landmark groups without removing their player layer", () => {
  const group = new Group(),
    child = new Mesh();
  group.add(child);
  reflectInRiver(group);
  expect(group.layers.mask).toBe(child.layers.mask);
  expect(child.layers.isEnabled(0)).toBe(true);
  expect(child.layers.mask).toBeGreaterThan(1);
});
