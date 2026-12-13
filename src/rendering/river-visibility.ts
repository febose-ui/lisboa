import type { Camera, Group, Object3D, WebGLRenderer } from "three";

/** Keep a pending result per water mesh. Unknown and stale results fail open.
 * Tests wrap the real draw after opaque land, with no extra geometry pass. */
export function riverVisibility(renderer: WebGLRenderer, source: Camera, water: Group) {
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const target = gl.ANY_SAMPLES_PASSED;
  const entries = new Map<Object3D, () => void>();
  let anyVisible = true;
  let probing = false;
  let waiting = 0;
  let frame = 0;
  let lastProbe = -Infinity;
  let visibleThisProbe = false;
  let active = false;
  const pending = new Set<WebGLQuery>();
  function attach(mesh: Object3D) {
    if (entries.has(mesh)) return;
    const query = gl.createQuery();
    if (!query) return;
    const before = mesh.onBeforeRender,
      after = mesh.onAfterRender;
    mesh.onBeforeRender = function (...args) {
      before.apply(this, args);
      if (probing && args[2] === source) {
        gl.beginQuery(target, query);
        active = true;
      }
    };
    mesh.onAfterRender = function (...args) {
      if (active && args[2] === source) {
        gl.endQuery(target);
        pending.add(query);
        active = false;
      }
      after.apply(this, args);
    };
    const release = () => {
      mesh.onBeforeRender = before;
      mesh.onAfterRender = after;
      mesh.removeEventListener("removed", release);
      entries.delete(mesh);
      pending.delete(query);
      gl.deleteQuery(query);
      anyVisible = true;
    };
    mesh.addEventListener("removed", release);
    entries.set(mesh, release);
    anyVisible = true;
  }
  return {
    shouldRender() {
      frame++;
      for (const mesh of water.children) attach(mesh);
      if (entries.size !== water.children.length) return true;
      if (probing) {
        probing = false;
        waiting = pending.size;
      }
      for (const q of pending) {
        if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) continue;
        if (gl.getQueryParameter(q, gl.QUERY_RESULT)) visibleThisProbe = true;
        pending.delete(q);
      }
      if (visibleThisProbe) anyVisible = true;
      if (waiting && pending.size === 0) {
        anyVisible = visibleThisProbe;
        waiting = 0;
      }
      if (frame - lastProbe > 10) anyVisible = true;
      if (!pending.size && frame - lastProbe >= (anyVisible ? 8 : 1)) {
        probing = true;
        lastProbe = frame;
        visibleThisProbe = false;
      }
      return anyVisible;
    },
    dispose() {
      for (const release of entries.values()) release();
      pending.clear();
    },
  };
}
