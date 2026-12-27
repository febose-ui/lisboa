import type { WebGLRenderer } from "three";

type Counts = { calls: number; triangles: number };
const boundaries = new WeakMap<WebGLRenderer, Counts>();

export function beginRenderFrame(renderer: WebGLRenderer) {
  renderer.info.autoReset = false;
  renderer.info.reset();
  boundaries.delete(renderer);
}

export function markSceneComplete(renderer: WebGLRenderer) {
  const { calls, triangles } = renderer.info.render;
  boundaries.set(renderer, { calls, triangles });
}

export function framePasses(renderer: WebGLRenderer) {
  const { calls, triangles } = renderer.info.render;
  const scene = boundaries.get(renderer) ?? { calls, triangles };
  return { scene, post: { calls: calls - scene.calls, triangles: triangles - scene.triangles } };
}
