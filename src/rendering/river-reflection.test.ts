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

it("leaves room for waves on all viewport edges before clipping", () => {
  const source = new PerspectiveCamera(65, 1.8, 0.1, 1000),
    mirror = new PerspectiveCamera();
  source.position.y = 2;
  const original = source.projectionMatrix.clone();
  expect(reflectedView(source, 0, mirror)).toBe(true);
  expect(source.projectionMatrix.equals(original)).toBe(true);
  for (const sign of [-1, 1]) {
    const point = new Vector3(sign, sign, 0).unproject(source);
    point.y *= -1;
    const mapped = point.project(mirror);
    expect(Math.abs(mapped.x)).toBeCloseTo(0.9);
    expect(Math.abs(mapped.y)).toBeCloseTo(0.84);
  }
});
