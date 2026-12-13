import { ESTUARY_GLSL, WATER_F0 } from "./estuary";
import { AERIAL_GLSL } from "./atmosphere";
import * as THREE from "three";
import { CLOUD_GLSL, SKY_GRADIENT_GLSL } from "./sky-glsl";
import { createWeatherDetailTexture } from "./weather-detail";

/**
 * Tagus water shader: wave-normal ripples, depth-tinted body colour, an
 * analytic sky reflection and a sun glint. The mesh is flat at one water level,
 * so all surface detail is derived per fragment and tile seams stay welded.
 */

export interface WaterPalette {
  /** Deep channel, blue-green. */
  readonly deep: THREE.ColorRepresentation;
  /** Shallow water over the shelf. */
  readonly shallow: THREE.ColorRepresentation;
  /** Silt-laden water close to the shore. */
  readonly turbid: THREE.ColorRepresentation;
  /** Wind-driven foam at the waterline. */
  readonly foam: THREE.ColorRepresentation;
}

/** Original palette sampled from a clear Tagus morning. */
export const DEFAULT_WATER_PALETTE: WaterPalette = {
  deep: "#233e3c",
  shallow: "#536e5d",
  turbid: "#6f7a5e",
  foam: "#d8ddd4",
};

export interface WaterMaterialOptions {
  readonly palette?: Partial<WaterPalette>;
  /** Metres over which shallow water blends into the channel. */
  readonly shoreFalloff?: number;
  /** Total ripple height in metres. */
  readonly waveStrength?: number;
  readonly detailTexture?: THREE.Texture;
}

export interface WaterUniforms {
  readonly [name: string]: THREE.IUniform;
  uRiverMap: { value: THREE.Texture | null };
  uRiverProjection: { value: THREE.Matrix4 };
  uRiverMix: { value: number };
  uWaterTime: { value: number };
  uSkyZenith: { value: THREE.Color };
  uSkyHorizon: { value: THREE.Color };
  uSkyTint: { value: THREE.Color };
  uSkyGlow: { value: number };
  uCloudCover: { value: number };
  uCloudColor: { value: THREE.Color };
  uWeatherDetail: { value: THREE.Texture };
  uSunDirection: { value: THREE.Vector3 };
  uSunColor: { value: THREE.Color };
  uSunIntensity: { value: number };
  uDeepColor: { value: THREE.Color };
  uShallowColor: { value: THREE.Color };
  uTurbidColor: { value: THREE.Color };
  uFoamColor: { value: THREE.Color };
  uFogColor: { value: THREE.Color };
  uFogDensity: { value: number };
  uShoreTexture: { value: THREE.Texture };
  uShoreOrigin: { value: THREE.Vector2 };
  uShoreSpan: { value: THREE.Vector2 };
  uShoreMax: { value: number };
  uShoreEnabled: { value: number };
  uShoreFalloff: { value: number };
  uFoamWidth: { value: number };
  uWaveStrength: { value: number };
  uChop: { value: number };
  uRain: { value: number };
  uDaylight: { value: number };
  uWindDirection: { value: THREE.Vector2 };
  uSpecularPower: { value: number };
  uAerialPerspective: { value: number };
}

export interface WaterMaterial {
  readonly material: THREE.ShaderMaterial;
  readonly uniforms: WaterUniforms;
  readonly ownsShoreFallback: boolean;
}

const WATER_VERTEX = /* glsl */ `
  varying vec2 vWaterPlan;
  varying vec3 vWaterView;

  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWaterPlan = world.xz;
    vWaterView = cameraPosition - world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const WATER_FRAGMENT = /* glsl */ `
  ${AERIAL_GLSL}
  ${ESTUARY_GLSL}
  ${SKY_GRADIENT_GLSL}
  ${CLOUD_GLSL}

  uniform float uWaterTime;
  uniform sampler2D uRiverMap;
  uniform mat4 uRiverProjection;
  uniform float uRiverMix;
  uniform vec3 uSkyZenith;
  uniform vec3 uSkyHorizon;
  uniform vec3 uSkyTint;
  uniform float uSkyGlow;
  uniform float uCloudCover;
  uniform vec3 uCloudColor;
  uniform sampler2D uWeatherDetail;
  uniform vec3 uSunDirection;
  uniform vec3 uSunColor;
  uniform float uSunIntensity;
  uniform vec3 uDeepColor;
  uniform vec3 uShallowColor;
  uniform vec3 uTurbidColor;
  uniform vec3 uFoamColor;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  uniform sampler2D uShoreTexture;
  uniform vec2 uShoreOrigin;
  uniform vec2 uShoreSpan;
  uniform float uShoreMax;
  uniform float uShoreEnabled;
  uniform float uShoreFalloff;
  uniform float uFoamWidth;
  uniform float uWaveStrength;
  uniform float uChop;
  uniform float uRain;
  uniform float uDaylight;
  uniform vec2 uWindDirection;
  uniform float uSpecularPower;
  uniform float uAerialPerspective;

  varying vec2 vWaterPlan;
  varying vec3 vWaterView;

  // Crossed swells travel at different speeds. Mip filtering removes wave detail
  // below a pixel, and the distant surface blends toward its mean normal.
  vec3 waterNormal(vec2 plan, float time, float distanceToCamera, out float mottling) {
    vec2 wind = uWindDirection;
    vec2 crossWind = vec2(-wind.y, wind.x);
    vec2 across = vec2(dot(plan, wind), dot(plan, crossWind));
    vec2 angled = vec2(0.73 * across.x - 0.68 * across.y, 0.68 * across.x + 0.73 * across.y);
    vec4 swell = texture2D(uWeatherDetail, across * vec2(0.010, 0.018) - vec2(time * 0.009, 0.0));
    vec4 chop = texture2D(uWeatherDetail, angled * vec2(0.032, 0.052) + vec2(0.31, time * 0.025));
    vec4 ripples = texture2D(uWeatherDetail, across * vec2(0.13, 0.095) - vec2(time * 0.067, -time * 0.032));
    vec2 coarse = (swell.rg - 0.5) * vec2(0.43, 0.27);
    vec2 mid = (chop.rg - 0.5) * (0.25 + 0.16 * uChop);
    vec2 fine = (ripples.rg - 0.5) * (0.10 + 0.21 * uRain);
    vec2 slope = coarse + vec2(0.73 * mid.x + 0.68 * mid.y, -0.68 * mid.x + 0.73 * mid.y);
    // Gusts curve the local phase front. Suppress subpixel wave crests
    // using the projected footprint, especially at the grazing horizon.
    vec2 warped = across + (swell.ba-0.5)*3.2 + (chop.ba-0.5)*0.72;
    float resolved = 1.0-smoothstep(0.35,2.4,length(fwidth(across)));
    vec2 waves = estuarySlope(warped,time,distanceToCamera) * resolved;
    slope = (0.83*slope + fine + waves*(0.20+0.38*swell.b)) * uWaveStrength
          * mix(1.0, 0.10, smoothstep(35.0, 900.0, distanceToCamera));
    vec2 worldSlope = wind * slope.x + crossWind * slope.y;
    mottling = swell.b * 0.62 + chop.a * 0.38;
    return normalize(vec3(-worldSlope.x, 1.0, -worldSlope.y));
  }

  float waterShoreDistance(vec2 plan) {
    if (uShoreEnabled < 0.5) return uShoreMax;
    vec2 uv = (plan - uShoreOrigin) / uShoreSpan;
    vec2 clamped = clamp(uv, vec2(0.002), vec2(0.998));
    float inside =
      step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
    float stored = texture2D(uShoreTexture, clamped).r * uShoreMax;
    return mix(uShoreMax, stored, inside);
  }

  void main() {
    float distanceToCamera = length(vWaterView);
    float mottling;
    vec3 normal = waterNormal(vWaterPlan, uWaterTime, distanceToCamera, mottling);
    vec3 view = normalize(vWaterView);
    float shore = waterShoreDistance(vWaterPlan);
    float shoal = 1.0 - smoothstep(0.0, uShoreFalloff, shore);
    vec3 body = mix(uDeepColor, uShallowColor, shoal * 0.82 + 0.10);
    body = mix(body, uTurbidColor, shoal * 0.38);
    body *= mix(0.25, 1.0, uDaylight) * (0.94 + 0.12 * mottling);

    vec3 reflected = reflect(-view, normal);
    vec3 sky = lisboaSkyGradient(reflected, uSunDirection, uSkyZenith, uSkyHorizon, uSkyTint, uSkyGlow);
    if (uCloudCover > 0.08 && reflected.y > 0.012) {
      vec2 clouds = lisboaClouds(reflected, uWeatherDetail, uWaterTime, uCloudCover);
      sky = mix(sky, uCloudColor, clouds.y * 0.52);
    }
    float reflectedCoverage = 0.0;
    if (uRiverMix > 0.0) {
      vec4 projected = uRiverProjection * vec4(cameraPosition-vWaterView, 1.0);
      vec2 uv = projected.xy/max(0.001,projected.w)*0.5+0.5;
      uv += normal.xz * vec2(0.034,0.072);
      vec2 border = min(uv, 1.0-uv);
      reflectedCoverage = smoothstep(0.0,0.008,min(border.x,border.y));
      sky = mix(sky, texture2D(uRiverMap,uv).rgb,reflectedCoverage);
    }
    float facing = clamp(dot(normal, view), 0.0, 1.0);
    const float waterF0 = ${WATER_F0.toFixed(8)};
    float fresnel = waterF0 + (1.0-waterF0) * pow(1.0 - facing, 5.0);
    vec3 colour = mix(body, sky, fresnel);

    // Wind and rain widen the glint. Its soft shoulder remains visible as a
    // continuous sun path when individual wave highlights are subpixel.
    vec3 halfVector = normalize(view + uSunDirection);
    float alignment = max(dot(normal, halfVector), 0.0);
    float rough = clamp(uChop * 0.32 + uRain * 0.45, 0.0, 0.83);
    float alpha2 = mix(2.0/uSpecularPower,0.035,rough);
    float denominator = alignment*alignment*(alpha2-1.0)+1.0;
    float glint = alpha2 * alpha2 / (denominator*denominator);
    float shoulder = pow(alignment, mix(28.0, 13.0, rough)) * (0.11 + 0.11 * mottling);
    // Glitter is a close-range phenomenon. At city and ferry distances the
    // subpixel sparkle averages into a broad sun path instead of white noise.
    float sparkleRange = mix(1.0, 0.16, smoothstep(70.0, 620.0, distanceToCamera));
    colour += uSunColor * (glint * (1.85 - rough) * sparkleRange + shoulder * (0.45 + 0.55 * sparkleRange)) * uSunIntensity * uDaylight;

    // Reflected waterfront mass and lamp windows break into vertical, drifting
    // streaks near the quays. This is a cheap analytic reflection: it darkens
    // the sky reflection instead of rendering the scene twice.
    if(reflectedCoverage<0.999){
    float streaks = texture2D(uWeatherDetail, vec2(vWaterPlan.x * 0.041 + uWaterTime * 0.006, vWaterPlan.y * 0.006)).b;
    float shoreReflection = (1.0 - smoothstep(10.0, 95.0, shore)) * smoothstep(0.025, 0.22, fresnel);
    vec3 cityReflection = mix(vec3(0.055, 0.067, 0.065), vec3(0.34, 0.285, 0.205), streaks);
    cityReflection += vec3(0.32, 0.19, 0.065) * (1.0 - uDaylight) * smoothstep(0.55, 0.9, mottling);
    colour = mix(colour, cityReflection, (1.0-reflectedCoverage)*shoreReflection * (0.16 + 0.18 * streaks));

    // The 25 de Abril crossing throws a long red-steel shadow and, at night,
    // broken chains of deck lights onto the channel. Approximate its diagonal
    // centreline in plan space and let the wave field chop the reflection.
    float bridgeLine = abs(vWaterPlan.x + 3605.0 - 0.0799 * (vWaterPlan.y + 90.0));
    float bridgeStreak = texture2D(uWeatherDetail, vec2(vWaterPlan.y * 0.028, bridgeLine * 0.11 - uWaterTime * 0.012)).a;
    float bridgeReflection = (1.0 - smoothstep(18.0, 115.0, bridgeLine)) * smoothstep(0.2, 0.72, bridgeStreak);
    vec3 bridgeColour = mix(vec3(0.18, 0.052, 0.032), vec3(0.56, 0.18, 0.075), bridgeStreak);
    bridgeColour += vec3(0.55, 0.34, 0.12) * (1.0 - uDaylight) * smoothstep(0.62, 0.95, mottling);
    colour = mix(colour, bridgeColour, (1.0-reflectedCoverage)*bridgeReflection * (0.12 + 0.23 * (1.0 - uDaylight)));

    }
    if (shore < uFoamWidth) {
      float froth = smoothstep(0.43, 0.78, mottling);
      float lace = texture2D(uWeatherDetail, vWaterPlan * vec2(0.115, 0.087) + vec2(uWaterTime * 0.018, -uWaterTime * 0.011)).a;
      float band = 1.0 - smoothstep(0.0, uFoamWidth, shore);
      float edge = 1.0 - smoothstep(0.0, max(1.2, uFoamWidth * 0.38), shore);
      float foam = band * (0.12 + 0.38 * froth) + edge * smoothstep(0.48, 0.83, lace) * 0.42;
      colour = mix(colour, uFoamColor * (0.52 + 0.48 * uDaylight), clamp(foam, 0.0, 0.68));
    }
    colour = lisboaAir(colour,-vWaterView,cameraPosition.y,uFogDensity*uAerialPerspective,uFogColor,uSunDirection);

    gl_FragColor = vec4(colour, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/** 1x1 deep-water fallback so the shader always has a valid sampler. */
function createShoreFallback(): THREE.DataTexture {
  const texture = new THREE.DataTexture(
    new Uint8Array([255]),
    1,
    1,
    THREE.RedFormat,
    THREE.UnsignedByteType,
  );
  texture.name = "tagus-shore-fallback";
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Create the shared Tagus material. Disposing it releases its private textures.
 */
export function createWaterMaterial(options: WaterMaterialOptions = {}): WaterMaterial {
  const palette = { ...DEFAULT_WATER_PALETTE, ...options.palette };
  const fallback = createShoreFallback();
  const detail = options.detailTexture ?? createWeatherDetailTexture();
  const uniforms: WaterUniforms = {
    uRiverMap: { value: null },
    uRiverProjection: { value: new THREE.Matrix4() },
    uRiverMix: { value: 0 },
    uWaterTime: { value: 0 },
    uSkyZenith: { value: new THREE.Color("#3f74b4") },
    uSkyHorizon: { value: new THREE.Color("#c6d7e4") },
    uSkyTint: { value: new THREE.Color("#ffd9a8") },
    uSkyGlow: { value: 1 },
    uCloudCover: { value: 0 },
    uCloudColor: { value: new THREE.Color("#cbd7dc") },
    uWeatherDetail: { value: detail },
    uSunDirection: { value: new THREE.Vector3(0.3, 0.8, 0.5).normalize() },
    uSunColor: { value: new THREE.Color("#fff3e2") },
    uSunIntensity: { value: 2.4 },
    uDeepColor: { value: new THREE.Color(palette.deep) },
    uShallowColor: { value: new THREE.Color(palette.shallow) },
    uTurbidColor: { value: new THREE.Color(palette.turbid) },
    uFoamColor: { value: new THREE.Color(palette.foam) },
    uFogColor: { value: new THREE.Color("#c6d2da") },
    uFogDensity: { value: 0.00018 },
    uShoreTexture: { value: fallback },
    uShoreOrigin: { value: new THREE.Vector2(0, 0) },
    uShoreSpan: { value: new THREE.Vector2(1, 1) },
    uShoreMax: { value: 140 },
    uShoreEnabled: { value: 0 },
    uShoreFalloff: { value: Math.max(8, options.shoreFalloff ?? 55) },
    uFoamWidth: { value: 5.5 },
    uWaveStrength: { value: Math.max(0.05, options.waveStrength ?? 0.8) },
    uChop: { value: 0.45 },
    uRain: { value: 0 },
    uDaylight: { value: 1 },
    uWindDirection: { value: new THREE.Vector2(0.82, 0.57).normalize() },
    uSpecularPower: { value: 460 },
    uAerialPerspective: { value: 1 },
  };

  const material = new THREE.ShaderMaterial({
    name: "tagus-water",
    uniforms,
    vertexShader: WATER_VERTEX,
    fragmentShader: WATER_FRAGMENT,
    transparent: false,
    depthWrite: true,
    depthTest: true,
    side: THREE.FrontSide,
    fog: false,
  });

  material.addEventListener("dispose", () => {
    fallback.dispose();
    if (!options.detailTexture) detail.dispose();
  });
  return { material, uniforms, ownsShoreFallback: true };
}

export function disposeWaterMaterial(material: THREE.Material): void {
  material.dispose();
}
