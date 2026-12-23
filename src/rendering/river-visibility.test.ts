import { it, expect, vi } from "vitest";
import { Group, Mesh, PerspectiveCamera, type WebGLRenderer } from "three";
import { riverVisibility } from "./river-visibility";
function fixture() {
  const gl = {
    ANY_SAMPLES_PASSED: 1,
    QUERY_RESULT_AVAILABLE: 2,
    QUERY_RESULT: 3,
    createQuery: () => ({}),
    beginQuery: vi.fn(),
    endQuery: vi.fn(),
    deleteQuery: vi.fn(),
    ready: false,
    visible: false,
    getQueryParameter: vi.fn((_: unknown, k: number) => (k === 2 ? gl.ready : gl.visible)),
  };
  const renderer = { getContext: () => gl } as unknown as WebGLRenderer;
  const group = new Group(),
    mesh = new Mesh(),
    camera = new PerspectiveCamera();
  group.add(mesh);
  const initial = mesh.onBeforeRender;
  const check = riverVisibility(renderer, camera, group);
  function draw(view = camera) {
    const args = [renderer, group, view] as unknown as Parameters<typeof mesh.onBeforeRender>;
    mesh.onBeforeRender(...args);
    mesh.onAfterRender(...args);
  }
  return { gl, mesh, check, draw, initial, group };
}
it("never waits for the depth test, skips hidden water and refreshes on visibility", () => {
  const { gl, check, draw } = fixture();
  expect(check.shouldRender()).toBe(true);
  draw(new PerspectiveCamera());
  expect(gl.beginQuery).not.toHaveBeenCalled();
  draw();
  expect(check.shouldRender()).toBe(true);
  expect(gl.getQueryParameter).toHaveBeenCalledTimes(1);
  gl.ready = true;
  expect(check.shouldRender()).toBe(false);
  draw();
  gl.visible = true;
  expect(check.shouldRender()).toBe(true);
  check.dispose();
  expect(gl.deleteQuery).toHaveBeenCalledTimes(1);
});
it("restores render callbacks and releases pending queries on eviction", () => {
  const { gl, check, draw, group, mesh, initial } = fixture();
  check.shouldRender();
  draw();
  group.remove(mesh);
  expect(mesh.onBeforeRender).toBe(initial);
  expect(gl.deleteQuery).toHaveBeenCalledTimes(1);
  check.dispose();
  expect(gl.deleteQuery).toHaveBeenCalledTimes(1);
});
