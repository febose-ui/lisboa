import { sunTransmittance } from "./atmosphere";
import * as THREE from "three";
import { CLOUD_GLSL, NOISE_GLSL, SKY_GRADIENT_GLSL } from "./sky-glsl";
import { createWeatherDetailTexture } from "./weather-detail";

/**
 * Atmospheric sky dome for Lisbon.
 *
 * A single back-side sphere carries a gradient atmosphere, a Mie-ish glow
 * around the sun, a small sun disc, deterministic stars and a two-layer cloud
 * deck. No render targets or external images are involved, so the water shader
 * can call the same gradient function for its reflection.
 */

export interface SkyPalette {
  readonly zenith: THREE.Color;
  readonly horizon: THREE.Color;
  readonly ground: THREE.Color;
  readonly sunTint: THREE.Color;
  readonly cloud: THREE.Color;
  readonly cloudShadow: THREE.Color;
  readonly fog: THREE.Color;
  readonly daylight: number;
  readonly night: number;
  readonly sunset: number;
  readonly exposure: number;
}

interface GradientStop {
  readonly altitude: number;
  readonly color: string;
}

function sampleStops(stops: readonly GradientStop[], altitude: number, target: THREE.Color): void {
  const first = stops[0] as GradientStop;
  const last = stops[stops.length - 1] as GradientStop;
  if (altitude <= first.altitude) {
    target.set(first.color);
    return;
  }
  if (altitude >= last.altitude) {
    target.set(last.color);
    return;
  }
  for (let index = 0; index + 1 < stops.length; index++) {
    const a = stops[index] as GradientStop;
    const b = stops[index + 1] as GradientStop;
    if (altitude > b.altitude) continue;
    const t = (altitude - a.altitude) / (b.altitude - a.altitude);
    const eased = t * t * (3 - 2 * t);
    const from = new THREE.Color(a.color);
    const to = new THREE.Color(b.color);
    target.copy(from).lerp(to, eased);
    return;
  }
  target.set(last.color);
}

const ZENITH_STOPS: readonly GradientStop[] = [
  { altitude: -18, color: "#03050c" },
  { altitude: -8, color: "#071023" },
  { altitude: -2, color: "#152646" },
  { altitude: 4, color: "#2c4f7c" },
  { altitude: 12, color: "#3470ba" },
  { altitude: 90, color: "#235fa9" },
];

const HORIZON_STOPS: readonly GradientStop[] = [
  { altitude: -18, color: "#05080f" },
  { altitude: -8, color: "#0e1420" },
  { altitude: -2, color: "#3a3141" },
  { altitude: 3, color: "#9c6247" },
  { altitude: 8, color: "#dfa277" },
  { altitude: 18, color: "#c1d1dc" },
  { altitude: 90, color: "#b7cde0" },
];

const GROUND_STOPS: readonly GradientStop[] = [
  { altitude: -18, color: "#04060a" },
  { altitude: -8, color: "#0a1018" },
  { altitude: -2, color: "#2a2f34" },
  { altitude: 40, color: "#6d7a80" },
];

const TINT_STOPS: readonly GradientStop[] = [
  { altitude: -8, color: "#7d3a26" },
  { altitude: 0, color: "#ff8a4c" },
  { altitude: 6, color: "#ffc489" },
  { altitude: 18, color: "#ffe6c4" },
  { altitude: 60, color: "#fff8ee" },
];

const CLOUD_STOPS: readonly GradientStop[] = [
  { altitude: -12, color: "#080c14" },
  { altitude: -2, color: "#2a2c38" },
  { altitude: 4, color: "#b0795d" },
  { altitude: 14, color: "#e7edf1" },
  { altitude: 90, color: "#f7fafb" },
];

const CLOUD_SHADOW_STOPS: readonly GradientStop[] = [
  { altitude: -12, color: "#05080d" },
  { altitude: -2, color: "#171b25" },
  { altitude: 4, color: "#6b4c44" },
  { altitude: 14, color: "#9fb0ba" },
  { altitude: 90, color: "#c3d2da" },
];

export interface SkyWeather {
  readonly cloudCover?: number;
  readonly fog?: number;
  readonly precipitation?: number;
}

/**
 * Palette for the current solar altitude and weather. Colours are linear RGB.
 */
export function skyPalette(sunAltitudeDeg: number, weather: SkyWeather = {}): SkyPalette {
  const cloudCover = Math.min(1, Math.max(0, weather.cloudCover ?? 0));
  const fog = Math.min(1, Math.max(0, weather.fog ?? 0));
  const precipitation = Math.min(1, Math.max(0, weather.precipitation ?? 0));

  const zenith = new THREE.Color();
  const horizon = new THREE.Color();
  const ground = new THREE.Color();
  const sunTint = new THREE.Color();
  const cloud = new THREE.Color();
  const cloudShadow = new THREE.Color();
  sampleStops(ZENITH_STOPS, sunAltitudeDeg, zenith);
  sampleStops(HORIZON_STOPS, sunAltitudeDeg, horizon);
  sampleStops(GROUND_STOPS, sunAltitudeDeg, ground);
  sampleStops(TINT_STOPS, sunAltitudeDeg, sunTint);
  sampleStops(CLOUD_STOPS, sunAltitudeDeg, cloud);
  sampleStops(CLOUD_SHADOW_STOPS, sunAltitudeDeg, cloudShadow);

  // Overcast light is dominated by the cloud deck: desaturate the dome.
  const overcast = Math.min(1, cloudCover * 0.85 + precipitation * 0.35);
  const daylight = smoothstep(-8, 2, sunAltitudeDeg);
  const transmission = new THREE.Color().fromArray(sunTransmittance(sunAltitudeDeg, fog));
  sunTint.lerp(transmission, daylight * 0.3);
  zenith.multiplyScalar(0.84 + 0.16 * transmission.g);
  const grey = new THREE.Color("#9aa7ad").multiplyScalar(0.025 + 0.975 * daylight);
  zenith.lerp(grey, overcast * 0.55);
  horizon.lerp(grey, overcast * 0.45);
  // Sodium and cool white city light scattered by the lower atmosphere.
  // Keep the upper sky cooler, with a stronger halo under low cloud.
  const night = 1 - smoothstep(-10, 1, sunAltitudeDeg);
  horizon.add(new THREE.Color("#283449").multiplyScalar(night * (0.85 + overcast * 0.45)));
  zenith.add(new THREE.Color("#11213b").multiplyScalar(night * 0.68));
  const fogColor = horizon
    .clone()
    .lerp(new THREE.Color("#b3bec4").multiplyScalar(0.025 + 0.975 * daylight), fog * 0.65);

  // A raining deck is thick: it dims the whole dome, and a storm deck reads
  // slate blue with near-black bases. Fog colour, sky fill and the dynamic
  // environment all follow these colours, so the scene darkens with them.
  const storm = smoothstep(0.55, 1, precipitation) * smoothstep(0.85, 1, cloudCover);
  const deck = 1 - 0.3 * smoothstep(0.2, 1, precipitation) - 0.28 * storm;
  zenith.multiplyScalar(deck);
  horizon.multiplyScalar(deck);
  fogColor.multiplyScalar(deck);
  cloud
    .lerp(new THREE.Color("#66707a").multiplyScalar(0.03 + 0.97 * daylight), storm * 0.55)
    .multiplyScalar(deck);
  cloudShadow
    .lerp(new THREE.Color("#2c3238").multiplyScalar(0.03 + 0.97 * daylight), storm * 0.7)
    .multiplyScalar(deck);

  const urbanNight = night * Math.min(1, overcast * 1.25);
  cloud.lerp(new THREE.Color("#2b242c"), urbanNight * 0.28);
  cloudShadow.lerp(new THREE.Color("#2b242c"), urbanNight * 0.46);
  // Sunset glow is a band around the horizon: it must vanish both at midday
  // and well after the sun has set.
  const sunset = smoothstep(-10, -2, sunAltitudeDeg) * (1 - smoothstep(4, 16, sunAltitudeDeg));

  return {
    zenith,
    horizon,
    ground,
    sunTint,
    cloud,
    cloudShadow,
    fog: fogColor,
    daylight,
    night,
    sunset,
    exposure: 1 + 0.24 * night - 0.12 * daylight * overcast,
  };
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  if (edge0 === edge1) return value < edge0 ? 0 : 1;
  const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

const SKY_VERTEX = /* glsl */ `
  varying vec3 vSkyDirection;
  void main() {
    vSkyDirection = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position.z = gl_Position.w; // Shade at the far plane, behind the opaque pass.
  }
`;

const SKY_FRAGMENT = /* glsl */ `
  ${SKY_GRADIENT_GLSL}
  ${NOISE_GLSL}
  ${CLOUD_GLSL}

  uniform vec3 uSkyZenith;
  uniform vec3 uSkyHorizon;
  uniform vec3 uSkyGround;
  uniform vec3 uSunDirection;
  uniform vec3 uSunTint;
  uniform vec3 uSunColor;
  uniform float uSunIntensity;
  uniform float uCloudCover;
  uniform sampler2D uWeatherDetail;
  uniform vec3 uCloudColor;
  uniform vec3 uCloudShadow;
  uniform float uDaylight;
  uniform float uMoonPhase;
  uniform float uNight;
  uniform float uSunset;
  uniform float uTime;
  uniform float uFogAmount;
  uniform float uFlash;

  varying vec3 vSkyDirection;

  vec3 skyStars(vec3 direction, float time) {
    vec2 spherical = vec2(
      atan(direction.z, direction.x) * 0.15915494 + 0.5,
      asin(clamp(direction.y, -1.0, 1.0)) * 0.31830989 + 0.5
    );
    vec2 grid = spherical * vec2(430.0, 215.0);
    vec2 cell = floor(grid);
    vec2 local = fract(grid);
    float seed = lisboaHash12(cell);
    float present = step(0.9955, seed);
    vec2 jitter = vec2(lisboaHash12(cell + 11.1), lisboaHash12(cell + 27.7)) * 0.7 + 0.15;
    float distanceToStar = length(local - jitter);
    float radius = mix(0.06, 0.16, lisboaHash12(cell + 2.3));
    float twinkle = 0.7 + 0.3 * sin(time * 1.7 + seed * 61.0);
    float star = present * smoothstep(radius, 0.0, distanceToStar) * twinkle;
    star *= smoothstep(0.02, 0.14, direction.y);
    return vec3(0.82, 0.89, 1.0) * star;
  }

  void main() {
    vec3 direction = normalize(vSkyDirection);
    float mu = max(dot(direction, uSunDirection), 0.0);

    vec3 colour = lisboaSkyGradient(
      direction,
      uSunDirection,
      uSkyZenith,
      uSkyHorizon,
      uSunTint,
      uSunset
    );

    // Below the horizon the dome becomes a hazy ground band, which sits behind
    // the river and hides the geometry horizon.
    colour = mix(colour, uSkyGround, smoothstep(-0.01, -0.13, direction.y));

    // Sun disc (about half a degree) plus a soft bloom shoulder.
    float radius = length(direction-uSunDirection)/0.00465;
    float disc = (1.0-smoothstep(0.88,1.12,radius)) *
                 (0.44+0.56*sqrt(max(0.0,1.0-radius*radius)));
    float bloom = pow(mu, 900.0) * 0.35 + pow(mu, 90.0) * 0.08;
    colour += uSunColor * (disc + bloom) * uSunIntensity * 1.15;

    float starFade = uNight * (1.0 - uCloudCover * 0.85) *
        (1.0-smoothstep(0.004,0.08,dot(colour,vec3(0.2126,0.7152,0.0722))));
    if (starFade > 0.002 && direction.y > 0.02) colour += skyStars(direction, uTime) * starFade;

    if (uNight>0.01) {
      vec3 moon = normalize(-uSunDirection + vec3(0.12,0.04,0.05));
      vec3 right = normalize(cross(moon,vec3(0.0,1.0,0.0)));
      vec3 delta = (direction-moon)/0.0052;
      vec2 uv=vec2(dot(delta,right),dot(delta,cross(right,moon)));
      float r=length(delta);
      float lit=dot(vec3(uv,sqrt(max(0.0,1.0-r*r))),vec3(sin(uMoonPhase),0.0,cos(uMoonPhase)));
      colour += vec3(0.68,0.8,1.0)*uNight*((1.0-smoothstep(0.87,1.13,r))*
          (0.04+1.4*smoothstep(-0.15,0.15,lit))+0.065*exp(-0.28*r));
    }
    if (direction.y > 0.012) {
      vec2 clouds = lisboaClouds(direction, uWeatherDetail, uTime, uCloudCover);
      float thickness = smoothstep(0.22, 0.84, clouds.x);
      vec3 cloudColour = mix(uCloudColor, uCloudShadow, thickness * 0.78);
      vec3 stepSun = normalize(direction+uSunDirection*0.045);
      float neighbour = lisboaClouds(stepSun,uWeatherDetail,uTime,uCloudCover).x;
      float edge = clamp(0.45+(clouds.x-neighbour)*5.5,0.0,1.0);
      cloudColour *= 0.66 + 0.46*edge;
      float silverLining = pow(mu, 9.0) * (1.0 - thickness)*edge*2.0;
      cloudColour += uSunTint * (silverLining * 0.32 + pow(mu, 4.0) * 0.06) * uDaylight;
      // Lightning lights the cloud deck from inside: thin cloud glows most.
      cloudColour += vec3(0.62, 0.68, 0.86) * uFlash * (0.16 + 0.22 * (1.0 - thickness));
      colour = mix(colour, cloudColour, clouds.y);
    }

    // Even a officially clear Lisbon afternoon usually carries a few ribbons of
    // cirrus. Stretch an independent noise channel horizontally so the wisps
    // read as ice cloud rather than another layer of cumulus.
    if (direction.y > 0.09) {
      vec2 projected = direction.xz / max(direction.y + 0.16, 0.18);
      // Domain-warp the streaks and gate them into separate patches. Real Lisbon
      // cirrus is wind-combed, but it is never a set of parallel global bands.
      vec2 warpField = texture2D(uWeatherDetail, projected * 0.026 + vec2(0.17, 0.43)).rg - 0.5;
      vec2 cirrusUV = projected * vec2(0.105, 0.36) + warpField * vec2(0.19, 0.11)
        + vec2(uTime * 0.00038, uTime * 0.00005);
      float veil = texture2D(uWeatherDetail, cirrusUV).b;
      float filaments = texture2D(uWeatherDetail,
        cirrusUV * vec2(1.35, 4.2) + warpField * 0.23 + 0.31).a;
      float patches = texture2D(uWeatherDetail, projected * 0.018 + vec2(0.61, 0.09)).b;
      float cirrus = smoothstep(0.62, 0.88, veil * 0.54 + filaments * 0.46)
        * smoothstep(0.38, 0.72, patches);
      cirrus *= smoothstep(0.09, 0.28, direction.y) * (1.0 - smoothstep(0.74, 1.0, uCloudCover));
      vec3 ice = mix(uSkyHorizon, vec3(0.91, 0.95, 1.0), 0.72) + uSunTint * pow(mu, 6.0) * 0.10;
      colour = mix(colour, ice, cirrus * 0.075 * uDaylight);
    }

    // Horizon haze from fog or river mist.
    float haze = exp(-max(direction.y, 0.0) * 11.0);
    colour = mix(colour, uSkyHorizon, haze * (0.2 + uFogAmount * 0.55));

    gl_FragColor = vec4(colour, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export interface SkyUniforms {
  readonly [name: string]: THREE.IUniform;
  uSkyZenith: { value: THREE.Color };
  uSkyHorizon: { value: THREE.Color };
  uSkyGround: { value: THREE.Color };
  uSunDirection: { value: THREE.Vector3 };
  uSunTint: { value: THREE.Color };
  uSunColor: { value: THREE.Color };
  uSunIntensity: { value: number };
  uCloudCover: { value: number };
  uFlash: { value: number };
  uWeatherDetail: { value: THREE.Texture };
  uCloudColor: { value: THREE.Color };
  uCloudShadow: { value: THREE.Color };
  uDaylight: { value: number };
  uMoonPhase: { value: number };
  uNight: { value: number };
  uSunset: { value: number };
  uTime: { value: number };
  uFogAmount: { value: number };
}

export interface SkyDomeOptions {
  readonly radius?: number;
  readonly widthSegments?: number;
  readonly heightSegments?: number;
  readonly detailTexture?: THREE.Texture;
}

export interface SkyDome {
  readonly mesh: THREE.Mesh;
  readonly uniforms: SkyUniforms;
  readonly geometry: THREE.BufferGeometry;
  readonly material: THREE.ShaderMaterial;
  dispose(): void;
}

export function createSkyDome(options: SkyDomeOptions = {}): SkyDome {
  const radius = Math.max(100, options.radius ?? 4500);
  const geometry = new THREE.SphereGeometry(
    radius,
    options.widthSegments ?? 32,
    options.heightSegments ?? 16,
  );
  const detail = options.detailTexture ?? createWeatherDetailTexture();
  const uniforms: SkyUniforms = {
    uSkyZenith: { value: new THREE.Color("#3f74b4") },
    uSkyHorizon: { value: new THREE.Color("#c6d7e4") },
    uSkyGround: { value: new THREE.Color("#6d7a80") },
    uSunDirection: { value: new THREE.Vector3(0.3, 0.8, 0.5).normalize() },
    uSunTint: { value: new THREE.Color("#ffe0b8") },
    uSunColor: { value: new THREE.Color("#fff6ea") },
    uSunIntensity: { value: 2.4 },
    uCloudCover: { value: 0.1 },
    uFlash: { value: 0 },
    uWeatherDetail: { value: detail },
    uCloudColor: { value: new THREE.Color("#eef2f4") },
    uCloudShadow: { value: new THREE.Color("#9fb0ba") },
    uDaylight: { value: 1 },
    uMoonPhase: { value: 0 },
    uNight: { value: 0 },
    uSunset: { value: 0 },
    uTime: { value: 0 },
    uFogAmount: { value: 0 },
  };
  const material = new THREE.ShaderMaterial({
    name: "lisboa-sky",
    uniforms,
    vertexShader: SKY_VERTEX,
    fragmentShader: SKY_FRAGMENT,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: true,
    fog: false,
    toneMapped: true,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "lisboa-sky";
  mesh.frustumCulled = false;
  mesh.renderOrder = 1000;
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrix();
  mesh.userData.sky = true;

  return {
    mesh,
    uniforms,
    geometry,
    material,
    dispose() {
      geometry.dispose();
      material.dispose();
      if (!options.detailTexture) detail.dispose();
    },
  };
}

/** Push a palette into the dome uniforms. */
export function applySkyPalette(sky: SkyDome, palette: SkyPalette): void {
  sky.uniforms.uSkyZenith.value.copy(palette.zenith);
  sky.uniforms.uSkyHorizon.value.copy(palette.horizon);
  sky.uniforms.uSkyGround.value.copy(palette.ground);
  sky.uniforms.uSunTint.value.copy(palette.sunTint);
  sky.uniforms.uCloudColor.value.copy(palette.cloud);
  sky.uniforms.uCloudShadow.value.copy(palette.cloudShadow);
  sky.uniforms.uDaylight.value = palette.daylight;
  sky.uniforms.uNight.value = palette.night;
  sky.uniforms.uSunset.value = palette.sunset;
}
