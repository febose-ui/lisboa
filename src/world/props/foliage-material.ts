import * as THREE from "three";
import { ATLAS_HEIGHT, ATLAS_TILE, ATLAS_WIDTH } from "./tree-atlas";

/**
 * Shared tree material: alpha-cut Lambert with four foliage-specific patches.
 *
 * 1. Mip-aware coverage. Low mips average leaf alpha toward the background,
 *    so plain alpha testing thins distant crowns into specks. Alpha is scaled
 *    up with the sampled mip level to hold the silhouette.
 * 2. Crown normals on both faces. Foliage normals are authored outward from
 *    the crown volume, so the double-sided flip is undone.
 * 3. Translucency. Thin leaves seen against the sun glow with transmitted
 *    light, scaled by the baked crown occlusion already in the vertex colour.
 * 4. Wind. A trunk sway rising with height squared, plus leaf flutter on cards
 *    only, phase-shifted per instance from its world position. The same
 *    function runs at every LOD, so detail switches never change the pose.
 */
export const foliageWind = {
  time: { value: 0 },
  strength: { value: 1 },
};

/** Wind strength from weather: calm clear days sway gently, storms bend crowns. */
export function windStrength(precipitation: number, cloudCover: number) {
  const p = Math.min(1, Math.max(0, precipitation));
  const c = Math.min(1, Math.max(0, cloudCover));
  return 0.55 + 0.35 * c + 1.6 * p * p;
}

/**
 * CPU mirror of the vertex shader sway, in metres along +x, for tests and
 * any CPU-side attachment (e.g. birds on branches).
 */
export function swayOffset(height: number, time: number, phase: number, strength: number) {
  const h = Math.max(0, height);
  const t = time * 1.3 + phase;
  return (Math.sin(t) + 0.45 * Math.sin(t * 2.31 + 1.7)) * strength * 0.0035 * h * h;
}

export function setFoliageWind(seconds: number, strength: number) {
  foliageWind.time.value = seconds;
  // Ease strength changes so weather transitions never snap the crowns.
  foliageWind.strength.value += (strength - foliageWind.strength.value) * 0.02;
}

const LEAF_TEST = `(vMapUv.x >= ${(ATLAS_TILE / ATLAS_WIDTH).toFixed(4)} || vMapUv.y >= ${(ATLAS_TILE / ATLAS_HEIGHT).toFixed(4)} ? 1.0 : 0.0)`;

export function createFoliageMaterial(map: THREE.Texture) {
  const material = new THREE.MeshLambertMaterial({
    vertexColors: true,
    map,
    alphaTest: 0.5,
    side: THREE.DoubleSide,
  });
  material.name = "lisbon-tree-foliage";
  material.onBeforeCompile = (shader) => {
    shader.uniforms.treeWindTime = foliageWind.time;
    shader.uniforms.treeWindStrength = foliageWind.strength;
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nuniform float treeWindTime;\nuniform float treeWindStrength;",
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        {
          vec2 root = vec2(0.0);
          #ifdef USE_INSTANCING
            root = instanceMatrix[3].xz;
          #endif
          float phase = dot(root, vec2(0.131, 0.173));
          float t = treeWindTime * 1.3 + phase;
          float h = max(0.0, position.y);
          float sway = (sin(t) + 0.45 * sin(t * 2.31 + 1.7)) * treeWindStrength * 0.0035 * h * h;
          transformed.x += sway;
          transformed.z += sway * 0.55 * sin(t * 0.37 + 0.9);
          #ifdef USE_MAP
            float card = (uv.x >= ${(ATLAS_TILE / ATLAS_WIDTH).toFixed(4)} || uv.y >= ${(ATLAS_TILE / ATLAS_HEIGHT).toFixed(4)}) ? 1.0 : 0.0;
            float flutter = sin(treeWindTime * 6.3 + dot(position, vec3(3.1, 1.7, 2.3)) + phase * 9.0);
            transformed += objectNormal * flutter * 0.035 * card * treeWindStrength;
          #endif
        }`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <alphatest_fragment>",
        `#ifdef USE_MAP
          {
            vec2 texel = vMapUv * vec2(${ATLAS_WIDTH}.0, ${ATLAS_HEIGHT}.0);
            vec2 dx = dFdx(texel), dy = dFdy(texel);
            float mip = max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy))));
            diffuseColor.a *= 1.0 + mip * 0.26;
          }
        #endif
        #include <alphatest_fragment>`,
      )
      .replace(
        "#include <normal_fragment_begin>",
        `#include <normal_fragment_begin>
        #if defined( DOUBLE_SIDED ) && ! defined( FLAT_SHADED )
          normal *= faceDirection; // crown normals hold for both faces
        #endif`,
      )
      .replace(
        "#include <lights_fragment_end>",
        `#include <lights_fragment_end>
        #if NUM_DIR_LIGHTS > 0 && defined( USE_MAP )
          {
            float leaf = ${LEAF_TEST};
            float back = pow(saturate(dot(-geometryViewDir, directionalLights[0].direction)), 4.0);
            reflectedLight.directDiffuse += diffuseColor.rgb * directionalLights[0].color * back * 0.32 * leaf;
          }
        #endif`,
      );
  };
  material.customProgramCacheKey = () => "lisbon-tree-foliage-v2";
  return material;
}
