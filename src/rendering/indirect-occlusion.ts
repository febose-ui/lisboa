import type { ShaderMaterial, Texture } from "three";

/** The scene is opaque. Reuse its resolved alpha channel to carry the
 * fraction protected from AO, without a second full-resolution G-buffer.
 * Unmodified opaque surfaces (sky, emissives) default to fully protected.
 * Transparent compositing naturally reduces the covered surface's AO. */
export function writeLightMask(source: string) {
  return source.replace(
    "#include <opaque_fragment>",
    `#include <opaque_fragment>
#if defined(OPAQUE) && !defined(USE_TRANSMISSION)
  const vec3 lisboaLuma = vec3(0.2126,0.7152,0.0722);
  float lisboaDirect = dot(reflectedLight.directDiffuse + reflectedLight.directSpecular, lisboaLuma);
  float lisboaIndirect = dot(reflectedLight.indirectDiffuse, lisboaLuma);
  float lisboaShare = clamp(lisboaIndirect / max(0.0001, dot(outgoingLight, lisboaLuma)), 0.0, 1.0);
  float lisboaVisibility = smoothstep(0.0, 0.04, lisboaDirect);
  gl_FragColor.a = 1.0 - min(lisboaShare, mix(0.84, 0.05, lisboaVisibility));
#endif`,
  );
}

export function weightOcclusion(material: ShaderMaterial, sceneColour: Texture) {
  material.uniforms.lisboaScene = { value: sceneColour };
  material.fragmentShader = `uniform sampler2D lisboaScene;
    uniform sampler2D tDiffuse;
    uniform float intensity;
    varying vec2 vUv;
    void main() {
      float indirect = clamp(1.0 - texture2D(lisboaScene, vUv).a, 0.0, 1.0);
      vec3 ao = clamp(texture2D(tDiffuse,vUv).rgb,0.0,1.0);
      gl_FragColor = vec4(mix(vec3(1.0), ao, indirect * intensity), 1.0);
    }`;
  material.needsUpdate = true;
}
