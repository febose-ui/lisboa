import type { Camera, Object3D, Scene, WebGLRenderer, WebGLRenderTarget } from "three";

/**
 * Compiles shaders before they are first drawn, and keeps them. three.js deletes
 * a program with the last material that uses it, so a tile leaving and another
 * arriving would otherwise compile the same shader again in the middle of a drive.
 */
export function createShaderWarmup(
  renderer: WebGLRenderer,
  scene: Scene,
  camera: Camera,
  /** Where the scene is drawn. The target decides the output colour space. */
  target: () => WebGLRenderTarget | null,
) {
  type Program = NonNullable<WebGLRenderer["info"]["programs"]>[number];
  const kept = new WeakSet<Program>();
  let count = 0;

  /** Holds every program made so far. Returns whether any was new. */
  function keep(): boolean {
    const programs = renderer.info.programs ?? [];
    // Nothing kept is ever deleted, so the list only grows.
    if (programs.length === count) return false;
    for (const program of programs) {
      if (kept.has(program)) continue;
      kept.add(program);
      program.usedTimes++;
    }
    count = programs.length;
    return true;
  }

  return {
    keep,
    /**
     * Prepares everything under `root`, hidden parts included. Resolves at once
     * when its shaders already exist, and otherwise when the driver has built them.
     */
    compile(root: Object3D): Promise<unknown> | undefined {
      keep();
      const current = renderer.getRenderTarget();
      renderer.setRenderTarget(target());
      try {
        const ready = renderer.compileAsync(root, camera, scene);
        return keep() ? ready : undefined;
      } finally {
        renderer.setRenderTarget(current);
      }
    },
  };
}
