/** Beer–Lambert optical depth through a vertical exponential density profile.
 * The first term is a background aerosol layer, the second is valley haze. */
export function opticalDepth(distance: number, eyeY: number, endY: number, density: number) {
  const fall = (Math.max(0, endY) - Math.max(0, eyeY)) / 70;
  const mean = Math.abs(fall) < 0.001 ? 1 - fall * 0.5 : -Math.expm1(-fall) / fall;
  return (
    Math.max(distance, 0) *
    Math.max(density, 0) *
    (0.42 + 0.78 * Math.exp(-Math.max(0, eyeY) / 70) * mean)
  );
}

/** Relative spectral transmittance in three broad visible bands. */
export function sunTransmittance(altitude: number, haze: number) {
  const s = Math.sin((Math.max(0, altitude) * Math.PI) / 180);
  const air = 1 / Math.sqrt(s * s + 0.0016);
  const aerosol = 0.035 + 0.085 * Math.min(1, Math.max(0, haze));
  return [0.047, 0.109, 0.236].map((depth) => Math.exp(-air * (depth + aerosol)));
}

export const AERIAL_GLSL = /* glsl */ `
vec3 lisboaAir(vec3 surface, vec3 ray, float height, float density, vec3 horizon, vec3 sun) {
  float d=max(length(ray),0.001);
  float h0=max(height,0.0);
  float dh=(max(0.0,height+ray.y)-h0)/70.0;
  float mean=abs(dh)<0.001 ? 1.0-dh*0.5 : (1.0-exp(-dh))/dh;
  float depth=density*d*(0.42+0.78*exp(-h0/70.0)*mean);
  vec3 transmittance=exp(-depth*vec3(0.90,1.0,1.17));
  float forward=pow(max(0.0,dot(ray/d,sun)),6.0);
  vec3 scatter=horizon*mix(vec3(0.77,0.89,1.06),vec3(1.18,1.01,0.86),forward);
  return mix(scatter,surface,transmittance);
}
`;

/** PBR, Lambert and Phong share vViewPosition. Transform its direction
 * without translation so instances and skinned vertices use the same path. */
export function applyCityAir(source: string) {
  return source
    .replace(
      "#include <fog_pars_fragment>",
      `#include <fog_pars_fragment>
    uniform vec3 lisboaLightDirection;
    ${AERIAL_GLSL}`,
    )
    .replace(
      "#include <fog_fragment>",
      `
    #if defined(USE_FOG) && defined(FOG_EXP2)
      vec3 lisboaRay = (-vViewPosition) * mat3(viewMatrix);
      gl_FragColor.rgb = lisboaAir(gl_FragColor.rgb,lisboaRay,cameraPosition.y,fogDensity,fogColor,-lisboaLightDirection);
    #else
      #include <fog_fragment>
    #endif`,
    );
}
