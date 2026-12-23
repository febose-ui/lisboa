import type { MeshStandardMaterial } from "three";
import type { TagusEnvironment } from "../world/env";

/** Reflect the same sky and sun used over the Tagus in wet paving. */
export function createWetStreets(environment: TagusEnvironment) {
  const { uSkyZenith, uSkyHorizon, uSunDirection, uSunColor, uSunIntensity, uTime, uDaylight } =
    environment.sky.uniforms;
  const amount = { value: 0 };
  const rain = { value: 0 };
  const night = { value: 0 };
  return {
    apply(material: MeshStandardMaterial, kind: "road" | "terrain") {
      const base = material.onBeforeCompile;
      const key = material.customProgramCacheKey();
      const paving =
        kind === "road" ? "1.0" : "min(1.0, terrainWeights.x + terrainWeights.y * 0.75)";
      material.customProgramCacheKey = () => `${key}:wet-streets:${kind}`;
      material.onBeforeCompile = function (shader, renderer) {
        base.call(this, shader, renderer);
        Object.assign(shader.uniforms, {
          wetAmount: amount,
          wetRain: rain,
          wetNight: night,
          wetZenith: uSkyZenith,
          wetHorizon: uSkyHorizon,
          wetSunDirection: uSunDirection,
          wetSunColour: uSunColor,
          wetSunIntensity: uSunIntensity,
          wetTime: uTime,
          wetDaylight: uDaylight,
        });
        shader.vertexShader = shader.vertexShader
          .replace("#include <common>", "#include <common>\nvarying vec3 vWetWorld;")
          .replace(
            "#include <begin_vertex>",
            "#include <begin_vertex>\nvWetWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;",
          );
        shader.fragmentShader = shader.fragmentShader
          .replace(
            "#include <common>",
            /* glsl */ `#include <common>
            varying vec3 vWetWorld;
            uniform vec3 wetZenith;
            uniform vec3 wetHorizon;
            uniform vec3 wetSunDirection;
            uniform vec3 wetSunColour;
            uniform float wetSunIntensity;
            uniform float wetAmount;
            uniform float wetRain;
            uniform float wetTime;
            uniform float wetDaylight;
            uniform float wetNight;
          `,
          )
          .replace(
            "#include <metalnessmap_fragment>",
            /* glsl */ `#include <metalnessmap_fragment>
            float wetPaving = 0.0;
            if (wetAmount > 0.005) {
              vec2 cracks = vWetWorld.xz;
              float pooling = sin(cracks.x * 0.57 + cos(cracks.y * 0.44) * 1.7)
                * cos(cracks.y * 0.81 + sin(cracks.x * 0.23) * 1.8);
              wetPaving = ${paving} * wetAmount
                * mix(0.39, 0.94, smoothstep(-0.2, 0.75, pooling));
              diffuseColor.rgb *= 1.0 - 0.25 * wetPaving;
              roughnessFactor = mix(roughnessFactor, 0.17, wetPaving);
            }
          `,
          )
          .replace(
            "#include <emissivemap_fragment>",
            /* glsl */ `#include <emissivemap_fragment>
            if (wetPaving > 0.008) {
              vec3 n = inverseTransformDirection(normal, viewMatrix);
              vec2 drop = vWetWorld.xz * vec2(3.2, 3.6);
              n.xz += vec2(sin(drop.x + wetTime * 10.1), cos(drop.y - wetTime * 8.7))
                * wetRain * 0.013;
              n = normalize(n);
              vec3 eye = normalize(cameraPosition - vWetWorld);
              vec3 glare = reflect(-eye, n);
              float angle = clamp(dot(eye, n), 0.0, 1.0);
              float fresnel = 0.06 + 0.8 * pow(1.0 - angle, 4.0);
              vec3 skyColour = mix(wetHorizon, wetZenith, smoothstep(0.0, 0.65, glare.y));
              float sunGlint = pow(max(0.0, dot(glare, wetSunDirection)), mix(24.0, 65.0, wetPaving));
              totalEmissiveRadiance += wetPaving * fresnel * max(glare.y + 0.28, 0.0)
                * (skyColour * (0.25 + 0.32 * wetDaylight)
                + wetSunColour * sunGlint * wetSunIntensity * 0.42);
              if (wetNight > 0.02) {
                // Reflected rays at the same azimuth from the eye form one streak, as lamp and
                // window light smears towards the viewer on wet stone.
                float azimuth = atan(glare.z, glare.x) * 38.0;
                float streak = 1.0 - smoothstep(0.08, 0.42, abs(fract(azimuth) - 0.5));
                float occupied = step(0.55, fract(sin(floor(azimuth) * 12.9898) * 43758.55));
                float floorBand = 0.55 + 0.45 * sin(glare.y * 40.0 + floor(azimuth) * 1.7);
                float lit = streak * occupied * floorBand;
                float low = smoothstep(0.9, 0.08, glare.y);
                totalEmissiveRadiance += vec3(1.0, 0.68, 0.36) * wetNight * wetPaving
                  * (0.05 + 0.32 * lit) * low * (0.4 + fresnel);
              }
            }
          `,
          );
      };
    },
    update(lampLevel = 0) {
      night.value = lampLevel;
      amount.value = environment.state.wetness;
      rain.value = environment.state.precipitation;
    },
  };
}
