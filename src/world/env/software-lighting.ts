import { MeshLambertMaterial, type Material } from "three";

const enabled = new WeakSet<Material>();

/**
 * Evaluates the ambient, hemisphere and directional light once per vertex for
 * software rasterizers. Diffuse walls and roads then cost no light loop per pixel.
 */
export function enableSoftwareVertexLighting<T extends Material>(material: T): T {
  if (!(material instanceof MeshLambertMaterial) || enabled.has(material)) return material;
  enabled.add(material);
  material.defines = { ...(material.defines ?? {}), USE_SOFTWARE_VERTEX_LIGHT: "" };
  const previousCompile = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    previousCompile.call(material, shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
#include <lights_pars_begin>
varying vec3 vSoftwareLight;`,
      )
      .replace(
        "#include <normal_vertex>",
        `#include <normal_vertex>
#ifdef USE_SOFTWARE_VERTEX_LIGHT
  vec3 softwareNormal = normalize( transformedNormal );
  vec3 softwareLight = ambientLightColor;
  #if NUM_HEMI_LIGHTS > 0
    #pragma unroll_loop_start
    for ( int i = 0; i < NUM_HEMI_LIGHTS; i ++ ) {
      softwareLight += getHemisphereLightIrradiance( hemisphereLights[ i ], softwareNormal );
    }
    #pragma unroll_loop_end
  #endif
  #if NUM_DIR_LIGHTS > 0
    #pragma unroll_loop_start
    for ( int i = 0; i < NUM_DIR_LIGHTS; i ++ ) {
      softwareLight += directionalLights[ i ].color * saturate( dot( softwareNormal, directionalLights[ i ].direction ) );
    }
    #pragma unroll_loop_end
  #endif
  vSoftwareLight = softwareLight;
#endif`,
      );
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <common>",
      "#include <common>\nvarying vec3 vSoftwareLight;",
    );
  };
  material.needsUpdate = true;
  return material;
}
