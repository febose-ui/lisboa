import { renderProfile } from "./render-profile";
import type { Camera, Scene, WebGLRenderer, WebGLRenderTarget } from "three";

type Program = { id: number; name: string; cacheKey: string };

/** A constant program count can hide churn. Track the actual linked IDs and
 * distinguish new material variants from recompiles of a released program. */
export class ProgramRegistry {
  private readonly warm = new Set<number>();
  private readonly variants = new Set<string>();
  private readonly late = new Map<number, string>();

  seal(programs: readonly Program[]) {
    this.warm.clear();
    this.variants.clear();
    this.late.clear();
    for (const program of programs) {
      this.warm.add(program.id);
      this.variants.add(program.cacheKey);
    }
  }

  inspect(programs: readonly Program[], owner?: (id: number) => string | undefined) {
    for (const program of programs) {
      if (this.warm.has(program.id) || this.late.has(program.id)) continue;
      const kind = this.variants.has(program.cacheKey) ? "relinked" : "new";
      this.late.set(program.id, kind + " " + (program.name || owner?.(program.id) || "unnamed"));
      this.variants.add(program.cacheKey);
    }
    return { warmed: this.warm.size, late: [...this.late.values()] };
  }
}

const registries = new WeakMap<WebGLRenderer, ProgramRegistry>();

export function recordWarmPrograms(renderer: WebGLRenderer) {
  const registry = new ProgramRegistry();
  registry.seal(renderer.info.programs ?? []);
  registries.set(renderer, registry);
}

export function inspectPrograms(renderer: WebGLRenderer) {
  const resources = renderProfile(renderer)?.resources;
  return registries
    .get(renderer)
    ?.inspect(renderer.info.programs ?? [], (id) => resources?.programOwner(id));
}

/** Three compiles according to the currently bound target. The default canvas
 * uses display colour conversion, while the actual scene renders in HDR.
 * compileAsync submits synchronously and polls later, so restore immediately. */
export function compileSceneTarget(
  renderer: WebGLRenderer,
  scene: Scene,
  camera: Camera,
  target: WebGLRenderTarget,
) {
  const previous = renderer.getRenderTarget();
  try {
    renderer.setRenderTarget(target);
    return renderer.compileAsync(scene, camera);
  } finally {
    renderer.setRenderTarget(previous);
  }
}
