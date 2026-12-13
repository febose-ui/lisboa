import type { Material, WebGLRenderer, Scene } from "three";

/** Prepare existing receivers for compileAsync and catch late-bound material
 * replacements immediately before Three selects their program. */
export function receiverFactory(
  renderer: WebGLRenderer,
  scene: Scene,
  prepare: (material: Material) => () => void,
) {
  const originals = new Map<Material, () => void>();
  function release({ target }: { target: Material }) {
    target.removeEventListener("dispose", release);
    originals.get(target)?.();
    originals.delete(target);
  }
  function register(
    mat: Material & {
      isMeshStandardMaterial?: boolean;
      isMeshLambertMaterial?: boolean;
      isMeshPhongMaterial?: boolean;
    },
  ) {
    if (
      originals.has(mat) ||
      !(mat.isMeshStandardMaterial || mat.isMeshLambertMaterial || mat.isMeshPhongMaterial)
    )
      return;
    originals.set(mat, prepare(mat));
    mat.addEventListener("dispose", release);
  }
  scene.traverse((object) => {
    const mat = (object as { material?: Material | Material[] }).material;
    if (Array.isArray(mat)) mat.forEach(register);
    else if (mat) register(mat);
  });
  const original = renderer.renderBufferDirect;
  renderer.renderBufferDirect = (camera, scene, geometry, material, object, group) => {
    register(material);
    original.call(renderer, camera, scene, geometry, material, object, group);
  };
  return {
    get count() {
      return originals.size;
    },
    dispose() {
      renderer.renderBufferDirect = original;
      for (const target of originals.keys()) release({ target });
    },
  };
}
