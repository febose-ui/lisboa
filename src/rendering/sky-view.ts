import type { BufferGeometry, Material, WebGLProgramParametersWithUniforms } from "three";
import { BufferAttribute } from "three";

/** Name of the per-vertex attribute holding the share of the sky (and of the
 * bright ground bounce) a surface can see. 1 is open air; deep recesses such as
 * the Praça arcades sit near 0.3. */
export const SKY_VIEW_ATTRIBUTE = "skyView";

/** Share of open-air indirect light reaching a vertical surface inside a
 * covered recess (an arcade or a deep porch), `depth` metres behind an opening
 * `opening` metres tall and `height` above the floor. The recess is taken to
 * run on either side, as a gallery does. A vertical element sees the sky band
 * up to the lintel at elevation β and the bright ground beyond the opening
 * down to α below the horizon, so it keeps (sin β + sin α) / 2 of its
 * open-air irradiance. Piers along the front block up to `piers` of that. */
export function recessSkyView(depth: number, height: number, opening: number, piers = 0.15) {
  if (depth <= 0) return 1;
  const y = Math.min(Math.max(0, height), opening);
  const up = Math.atan2(opening - y, depth);
  const down = Math.atan2(y, depth);
  const blocked = 1 - piers * Math.min(1, depth);
  return Math.min(1, Math.max(0.12, ((Math.sin(up) + Math.sin(down)) / 2) * blocked));
}

/** A recess ceiling faces the shaded floor: only light bounced in through the
 * opening reaches it, fading from the front edge to the back wall. */
export function soffitSkyView(depth: number, recessDepth: number) {
  return 0.22 + 0.38 * (1 - Math.min(1, Math.max(0, depth) / Math.max(0.1, recessDepth)));
}

/** Store a sky-view value for each vertex. */
export function setSkyView(
  geometry: BufferGeometry,
  view: (x: number, y: number, z: number, normalY: number) => number,
) {
  const position = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");
  const values = new Float32Array(position.count);
  for (let index = 0; index < position.count; index++) {
    const value = view(
      position.getX(index),
      position.getY(index),
      position.getZ(index),
      normal ? normal.getY(index) : 0,
    );
    values[index] = Math.min(1, Math.max(0, Number.isFinite(value) ? value : 1));
  }
  geometry.setAttribute(SKY_VIEW_ATTRIBUTE, new BufferAttribute(values, 1));
  return values;
}

/** Scale indirect diffuse and specular light by the baked sky view. Direct
 * sunlight is left to the shadow map. The patch chains any earlier
 * onBeforeCompile so the shadow and fog factories still apply. */
export function applySkyView<T extends Material>(material: T): T {
  const previous = material.onBeforeCompile;
  const key = material.customProgramCacheKey;
  material.onBeforeCompile = function (shader: WebGLProgramParametersWithUniforms, renderer) {
    previous.call(this, shader, renderer);
    shader.vertexShader = patchSkyViewVertex(shader.vertexShader);
    shader.fragmentShader = patchSkyViewFragment(shader.fragmentShader);
  };
  material.customProgramCacheKey = function () {
    return key.call(this) + "-sky-view";
  };
  material.needsUpdate = true;
  return material;
}

export function patchSkyViewVertex(source: string) {
  return source
    .replace(
      "#include <common>",
      `#include <common>
attribute float ${SKY_VIEW_ATTRIBUTE};
varying float vLisboaSkyView;`,
    )
    .replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
vLisboaSkyView = ${SKY_VIEW_ATTRIBUTE};`,
    );
}

export function patchSkyViewFragment(source: string) {
  return source
    .replace(
      "#include <common>",
      `#include <common>
varying float vLisboaSkyView;`,
    )
    .replace(
      "#include <lights_fragment_end>",
      `irradiance *= vLisboaSkyView;
#if defined( RE_IndirectSpecular )
  iblIrradiance *= vLisboaSkyView;
  radiance *= vLisboaSkyView;
#endif
#include <lights_fragment_end>`,
    );
}
