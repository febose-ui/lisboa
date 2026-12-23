import * as THREE from "three";
import { NOISE_GLSL, SKY_GRADIENT_GLSL } from "./sky-glsl";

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
  deep: "#173f4a",
  shallow: "#3f7770",
  turbid: "#6f7a5e",
  foam: "#d8ddd4",
};

export interface WaterMaterialOptions {
  readonly palette?: Partial<WaterPalette>;
  /** Metres over which shallow water blends into the channel. */
  readonly shoreFalloff?: number;
  /** Total ripple height in metres. */
  readonly waveStrength?: number;
  /** Software renderers keep the flat fresnel reflection and skip wave noise. */
  readonly software?: boolean;
}

export interface WaterUniforms {
  readonly [name: string]: THREE.IUniform;
  uWaterTime: { value: number };
  uSkyZenith: { value: THREE.Color };
  uSkyHorizon: { value: THREE.Color };
  uSkyTint: { value: THREE.Color };
  uSkyGlow: { value: number };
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
  /** View distances where the haze at the streaming limit starts and closes. */
  uStreamHaze: { value: THREE.Vector2 };
}

export interface WaterMaterial {
  readonly material: THREE.ShaderMaterial;
  readonly uniforms: WaterUniforms;
  readonly ownsShoreFallback: boolean;
}

const WATER_VERTEX = /* glsl */ `
  varying vec3 vWaterWorld;
  varying vec2 vWaterPlan;
  varying vec3 vWaterView;

  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWaterWorld = world.xyz;
    vWaterPlan = world.xz;
    vWaterView = cameraPosition - world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const WATER_FRAGMENT = /* glsl */ `
  ${SKY_GRADIENT_GLSL}
  ${NOISE_GLSL}

  uniform float uWaterTime;
  uniform vec3 uSkyZenith;
  uniform vec3 uSkyHorizon;
  uniform vec3 uSkyTint;
  uniform float uSkyGlow;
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
  uniform vec2 uStreamHaze;

  varying vec3 vWaterWorld;
  varying vec2 vWaterPlan;
  varying vec3 vWaterView;

  // Sum of directional wave trains, phase-warped by low-frequency noise. The
  // analytic slope is more stable than sampling a normal map and needs no
  // texture assets. Crossed directions and isotropic grain stop the surface
  // from reading as parallel ribbons.
  vec3 waterNormal(vec2 plan, float time) {
    vec2 wind = normalize(uWindDirection);
    vec2 crossWind = vec2(-wind.y, wind.x);

    float warpA = lisboaValueNoise(plan * 0.028 + vec2(time * 0.008, -time * 0.006));
    float warpB = lisboaValueNoise(plan * 0.11 - vec2(time * 0.014, time * 0.02));

    vec2 d1 = normalize(wind * 0.9 + crossWind * 0.55);
    vec2 d2 = normalize(crossWind * 0.9 - wind * 0.35);
    vec2 d3 = normalize(wind * 0.35 + crossWind * 0.9);
    vec2 d4 = normalize(crossWind - wind * 0.65);
    vec2 d5 = normalize(wind * 1.4 + crossWind * 0.8);

    vec2 slope = vec2(0.0);
    slope += d1 * 0.21 * cos(dot(plan, d1) * 0.21 + time * 0.9 + warpA * 6.0) * 0.30;
    slope += d2 * 0.44 * cos(dot(plan, d2) * 0.37 - time * 1.2 + warpB * 4.0) * 0.24;
    slope += d3 * 0.72 * cos(dot(plan, d3) * 0.74 + time * 1.9 + warpA * 3.0) * 0.18;
    slope += d4 * 1.2 * cos(dot(plan, d4) * 1.25 - time * 2.7 + warpB * 2.0) * 0.11;
    slope += d5 * 2.0 * cos(dot(plan, d5) * 2.1 + time * 3.6) * 0.07 * uChop;

    // Isotropic grain below the wave scale, faded with distance so the fine
    // chop does not alias into a repeating screen-space weave.
    float grainFade = 1.0 - smoothstep(70.0, 900.0, length(vWaterView));
    float n1 = lisboaValueNoise(plan * 0.55 + vec2(time * 0.25, time * 0.1));
    float n2 = lisboaValueNoise(plan * 0.55 + vec2(13.4, -7.7) - vec2(time * 0.12, time * 0.3));
    float n3 = lisboaValueNoise(plan * 1.9 + vec2(time * 0.4, -time * 0.2));
    float n4 = lisboaValueNoise(plan * 1.9 + vec2(31.7, 4.3) - vec2(time * 0.5, 0.0));
    slope += (vec2(n1, n2) - 0.5) * 0.5;
    slope += (vec2(n3, n4) - 0.5) * 0.22 * (0.25 + 0.75 * grainFade);

    // Rain adds a fine isotropic chop; a slow noise field breaks repetition.
    if (uRain > 0.001) {
      vec2 rainPlan = plan * 1.9 + vec2(time * 0.35, -time * 0.28);
      float grain = lisboaValueNoise(rainPlan) - 0.5;
      slope += vec2(grain, lisboaValueNoise(rainPlan.yx + 7.3) - 0.5) * 0.5 * uRain;
    }

    return normalize(vec3(-slope.x * uWaveStrength, 1.0, -slope.y * uWaveStrength));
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
    vec3 normal = waterNormal(vWaterPlan, uWaterTime);
    float waveDetail=1.-smoothstep(.22,2.1,length(fwidth(vWaterPlan)));
    normal=normalize(mix(vec3(0.,1.,0.),normal,.08+.92*waveDetail));
    vec3 view = normalize(vWaterView);
    float shore = waterShoreDistance(vWaterPlan);
    float shoal = 1.0 - smoothstep(0.0, uShoreFalloff, shore);

    // Body colour: deep channel, shelf, and silt close to the banks. Night
    // water keeps only a fraction of its daytime body colour.
    vec3 body = mix(uDeepColor, uShallowColor, clamp(shoal * 0.9 + 0.1, 0.0, 1.0));
    body = mix(body, uTurbidColor, shoal * 0.3);
    body *= mix(0.22, 1.0, uDaylight);
    float broadStain = lisboaFbm(vWaterPlan * 0.012 + vec2(uWaterTime * 0.002), 2);
    body *= 0.9 + 0.2 * broadStain;

    // Sky reflection approximation: the same gradient as the visible dome.
    vec3 reflected = reflect(-view, normal);
    vec3 sky = lisboaSkyGradient(
      reflected,
      uSunDirection,
      uSkyZenith,
      uSkyHorizon,
      uSkyTint,
      uSkyGlow
    );
    float fresnel = 0.02 + 0.98 * pow(1.0 - max(dot(normal, view), 0.0), 5.0);
    vec3 colour = mix(body, sky, clamp(fresnel, 0.0, .66));

    // Sun glint and a broken glitter path.
    vec3 halfVector = normalize(view + uSunDirection);
    float alignment = max(dot(normal, halfVector), 0.0);
    float glint = pow(alignment, uSpecularPower);
    float sparkleNoise = lisboaValueNoise(vWaterPlan * 2.7 + uWaterTime * 0.6);
    float sparkle = pow(alignment, uSpecularPower * 0.16) * (0.35 + 0.9 * sparkleNoise);
    colour += uSunColor * (glint * 2.1 + sparkle * 0.1) * uSunIntensity * max(uDaylight, 0.0);

    // Waterline foam: a quiet, broken line where the field meets land.
    float foamBand = 1.0 - smoothstep(0.0, uFoamWidth, shore);
    float foamNoise = lisboaFbm(vWaterPlan * 0.35 + vec2(uWaterTime * 0.05, 0.0), 2);
    float foam =
      foamBand * smoothstep(0.35, 0.72, foamNoise) * (0.6 + 0.4 * uDaylight) * (0.25 + 0.75 * uDaylight);
    colour = mix(colour, uFoamColor * (0.55 + 0.45 * uDaylight), foam * 0.62);

    // Aerial haze over the river. Matches the scene fog colour.
    float distanceToCamera = length(vWaterView);
    float fog = 1.0 - exp(-uFogDensity * uFogDensity * distanceToCamera * distanceToCamera);
    fog = clamp(fog * uAerialPerspective, 0.0, 1.0);
    fog = max(fog, smoothstep(uStreamHaze.x, uStreamHaze.y, distanceToCamera));
    colour = mix(colour, uFogColor, fog);

    gl_FragColor = vec4(colour, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const WATER_FRAGMENT_SOFTWARE = /* glsl */ `
  uniform vec3 uSkyZenith;
  uniform vec3 uSkyHorizon;
  uniform vec3 uSkyTint;
  uniform float uSkyGlow;
  uniform vec3 uSunDirection;
  uniform vec3 uSunColor;
  uniform float uSunIntensity;
  uniform vec3 uDeepColor;
  uniform vec3 uShallowColor;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  uniform float uDaylight;
  uniform float uAerialPerspective;
  uniform vec2 uStreamHaze;

  varying vec3 vWaterWorld;
  varying vec2 vWaterPlan;
  varying vec3 vWaterView;

  void main() {
    vec3 view = normalize(vWaterView);
    vec3 normal = vec3(0.0, 1.0, 0.0);
    vec3 body = mix(uDeepColor, uShallowColor, 0.35) * mix(0.22, 1.0, uDaylight);
    vec3 reflected = reflect(-view, normal);
    float height = clamp(reflected.y, 0.0, 1.0);
    vec3 sky = mix(uSkyHorizon, uSkyZenith, sqrt(height));
    sky = mix(sky, uSkyHorizon, exp(-height * 9.0) * 0.38);
    float mu = max(dot(reflected, uSunDirection), 0.0);
    float mu2 = mu * mu;
    float mu4 = mu2 * mu2;
    float mu8 = mu4 * mu4;
    float mu16 = mu8 * mu8;
    float mu32 = mu16 * mu16;
    sky += uSkyTint * (mu4 * mu * 0.2 + mu32 * mu8 * mu2 * 0.42) * uSkyGlow;
    float x = 1.0 - max(dot(normal, view), 0.0);
    float x2 = x * x;
    float fresnel = 0.02 + 0.98 * x2 * x2 * x;
    vec3 colour = mix(body, sky, clamp(fresnel, 0.0, 0.66));
    vec3 halfVector = normalize(view + uSunDirection);
    float alignment = max(dot(normal, halfVector), 0.0);
    float g2 = alignment * alignment;
    float g4 = g2 * g2;
    float g8 = g4 * g4;
    float g16 = g8 * g8;
    float g32 = g16 * g16;
    float g64 = g32 * g32;
    float g128 = g64 * g64;
    float glint = g128 * g128;
    colour += uSunColor * glint * 2.1 * uSunIntensity * max(uDaylight, 0.0);
    float distanceToCamera = length(vWaterView);
    float fog = 1.0 - exp(-uFogDensity * uFogDensity * distanceToCamera * distanceToCamera);
    fog = clamp(fog * uAerialPerspective, 0.0, 1.0);
    fog = max(fog, smoothstep(uStreamHaze.x, uStreamHaze.y, distanceToCamera));
    colour = mix(colour, uFogColor, fog);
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
 * Create the shared Tagus material. The caller owns the returned fallback
 * texture through `ownsShoreFallback`; disposing the material is handled by
 * `disposeWaterMaterial`.
 */
export function createWaterMaterial(options: WaterMaterialOptions = {}): WaterMaterial {
  const palette = { ...DEFAULT_WATER_PALETTE, ...options.palette };
  const fallback = createShoreFallback();
  const uniforms: WaterUniforms = {
    uWaterTime: { value: 0 },
    uSkyZenith: { value: new THREE.Color("#3f74b4") },
    uSkyHorizon: { value: new THREE.Color("#c6d7e4") },
    uSkyTint: { value: new THREE.Color("#ffd9a8") },
    uSkyGlow: { value: 1 },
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
    uStreamHaze: { value: new THREE.Vector2(1e6, 2e6) },
  };

  const software = options.software === true;
  const material = new THREE.ShaderMaterial({
    name: "tagus-water",
    uniforms,
    vertexShader: WATER_VERTEX,
    fragmentShader: software ? WATER_FRAGMENT_SOFTWARE : WATER_FRAGMENT,
    transparent: false,
    depthWrite: true,
    depthTest: true,
    side: THREE.FrontSide,
    fog: false,
  });
  material.userData.software = software;

  return { material, uniforms, ownsShoreFallback: true };
}

export function disposeWaterMaterial(material: THREE.Material): void {
  const uniforms = (material as THREE.ShaderMaterial).uniforms as
    Record<string, THREE.IUniform> | undefined;
  const fallback = material.userData.shoreFallback as THREE.Texture | undefined;
  if (fallback && uniforms?.uShoreTexture?.value === fallback) fallback.dispose();
  material.dispose();
}
