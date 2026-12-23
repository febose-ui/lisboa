import * as THREE from "three";
import { NOISE_GLSL, SKY_GRADIENT_GLSL } from "./sky-glsl";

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
  { altitude: 12, color: "#3f74b4" },
  { altitude: 90, color: "#2f66a8" },
];

const HORIZON_STOPS: readonly GradientStop[] = [
  { altitude: -18, color: "#05080f" },
  { altitude: -8, color: "#0e1420" },
  { altitude: -2, color: "#3a3141" },
  { altitude: 3, color: "#9c6247" },
  { altitude: 8, color: "#dfa277" },
  { altitude: 18, color: "#c9d6df" },
  { altitude: 90, color: "#bed3e6" },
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
  const grey = new THREE.Color("#9aa7ad");
  zenith.lerp(grey, overcast * 0.55);
  horizon.lerp(grey, overcast * 0.45);
  const fogColor = horizon.clone().lerp(new THREE.Color("#b3bec4"), fog * 0.65);

  const daylight = smoothstep(-8, 2, sunAltitudeDeg);
  const night = 1 - smoothstep(-10, 1, sunAltitudeDeg);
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
    exposure: 1 + 0.42 * night + 0.34 * sunset * (1 - night) - 0.12 * daylight * overcast,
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
  }
`;

const SKY_FRAGMENT = /* glsl */ `
  ${SKY_GRADIENT_GLSL}
  ${NOISE_GLSL}

  uniform vec3 uSkyZenith;
  uniform vec3 uSkyHorizon;
  uniform vec3 uSkyGround;
  uniform vec3 uSunDirection;
  uniform vec3 uSunTint;
  uniform vec3 uSunColor;
  uniform float uSunIntensity;
  uniform float uCloudCover;
  uniform vec3 uCloudColor;
  uniform vec3 uCloudShadow;
  uniform float uDaylight;
  uniform float uNight;
  uniform float uSunset;
  uniform float uTime;
  uniform float uFogAmount;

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
    colour=mix(colour,uSkyGround,1.-smoothstep(-.13,-.01,direction.y));
    colour*=mix(vec3(1.),vec3(.56,.85,1.14),uDaylight*smoothstep(.0,.29,direction.y)*(1.-uFogAmount));

    // Sun disc (about half a degree) plus a soft bloom shoulder.
    float disc = smoothstep(0.99986, 0.99994, mu);
    float bloom = pow(mu, 900.0) * 0.35 + pow(mu, 90.0) * 0.08;
    colour += uSunColor * (disc + bloom) * uSunIntensity * 1.15;

    // Stars fade with the sun and with cloud.
    float starFade = uNight * (1.0 - uCloudCover * 0.85);
    colour += skyStars(direction, uTime) * starFade;

    // Two cloud layers. The projected plane stretches towards the horizon,
    // matching how a low deck converges.
    if (uCloudCover > 0.002 || uDaylight > .01) {
      float dome = smoothstep(0.012, 0.11, direction.y);
      vec2 base = direction.xz / max(direction.y + 0.16, 0.12);
      float layerA = lisboaFbm(base * 0.9 + vec2(uTime * 0.004, uTime * 0.0016), 4);
      float layerB = lisboaFbm(base * 2.3 - vec2(uTime * 0.007, uTime * 0.0023), 3);
      float density = layerA * 0.65 + layerB * 0.35;
      float threshold = mix(0.55, 0.2, uCloudCover);
      float alpha = smoothstep(threshold, threshold + 0.2, density) * dome;
      alpha *= mix(0.68, 1.0, uCloudCover);
      vec3 cloudColour = mix(uCloudShadow, uCloudColor, smoothstep(0.2, 0.9, density));
      cloudColour += uSunTint * pow(mu, 6.0) * 0.16 * uDaylight;
      colour = mix(colour, cloudColour, alpha);
    }

    // Horizon haze from fog or river mist.
    float haze = exp(-max(direction.y, 0.0) * 11.0);
    colour = mix(colour, uSkyHorizon, haze * (0.2 + uFogAmount * 0.55));

    gl_FragColor = vec4(colour, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const SKY_VERTEX_SOFTWARE = /* glsl */ `
  ${SKY_GRADIENT_GLSL}

  uniform vec3 uSkyZenith;
  uniform vec3 uSkyHorizon;
  uniform vec3 uSkyGround;
  uniform vec3 uSunDirection;
  uniform vec3 uSunTint;
  uniform float uDaylight;
  uniform float uSunset;
  uniform float uFogAmount;

  varying vec3 vSkyDirection;
  varying vec3 vSkyColour;

  void main() {
    vec3 direction = normalize(position);
    vSkyDirection = position;
    vec3 colour = lisboaSkyGradient(
      direction,
      uSunDirection,
      uSkyZenith,
      uSkyHorizon,
      uSunTint,
      uSunset
    );
    colour = mix(colour, uSkyGround, 1.0 - smoothstep(-0.13, -0.01, direction.y));
    colour *= mix(vec3(1.0), vec3(0.56, 0.85, 1.14), uDaylight * smoothstep(0.0, 0.29, direction.y) * (1.0 - uFogAmount));
    float haze = exp(-max(direction.y, 0.0) * 11.0);
    colour = mix(colour, uSkyHorizon, haze * (0.2 + uFogAmount * 0.55));
    vSkyColour = colour;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_FRAGMENT_SOFTWARE = /* glsl */ `
  uniform vec3 uSunDirection;
  uniform vec3 uSunColor;
  uniform float uSunIntensity;

  varying vec3 vSkyDirection;
  varying vec3 vSkyColour;

  void main() {
    vec3 direction = normalize(vSkyDirection);
    float mu = max(dot(direction, uSunDirection), 0.0);
    float disc = smoothstep(0.99986, 0.99994, mu);
    float mu2 = mu * mu;
    float mu4 = mu2 * mu2;
    float mu8 = mu4 * mu4;
    float mu16 = mu8 * mu8;
    float mu32 = mu16 * mu16;
    float mu64 = mu32 * mu32;
    float bloom = smoothstep(0.9985, 1.0, mu) * 0.35 + mu64 * mu16 * mu8 * mu2 * 0.08;
    vec3 colour = vSkyColour + uSunColor * (disc + bloom) * uSunIntensity * 1.15;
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
  uCloudColor: { value: THREE.Color };
  uCloudShadow: { value: THREE.Color };
  uDaylight: { value: number };
  uNight: { value: number };
  uSunset: { value: number };
  uTime: { value: number };
  uFogAmount: { value: number };
}

export interface SkyDomeOptions {
  readonly radius?: number;
  readonly widthSegments?: number;
  readonly heightSegments?: number;
  /** Software renderers keep the gradient, sun and haze without cloud noise. */
  readonly software?: boolean;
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
  const uniforms: SkyUniforms = {
    uSkyZenith: { value: new THREE.Color("#3f74b4") },
    uSkyHorizon: { value: new THREE.Color("#c6d7e4") },
    uSkyGround: { value: new THREE.Color("#6d7a80") },
    uSunDirection: { value: new THREE.Vector3(0.3, 0.8, 0.5).normalize() },
    uSunTint: { value: new THREE.Color("#ffe0b8") },
    uSunColor: { value: new THREE.Color("#fff6ea") },
    uSunIntensity: { value: 2.4 },
    uCloudCover: { value: 0.1 },
    uCloudColor: { value: new THREE.Color("#eef2f4") },
    uCloudShadow: { value: new THREE.Color("#9fb0ba") },
    uDaylight: { value: 1 },
    uNight: { value: 0 },
    uSunset: { value: 0 },
    uTime: { value: 0 },
    uFogAmount: { value: 0 },
  };
  const software = options.software === true;
  const material = new THREE.ShaderMaterial({
    name: "lisboa-sky",
    uniforms,
    vertexShader: software ? SKY_VERTEX_SOFTWARE : SKY_VERTEX,
    fragmentShader: software ? SKY_FRAGMENT_SOFTWARE : SKY_FRAGMENT,
    side: THREE.BackSide,
    depthWrite: false,
    // Drawn after opaque geometry so only visible sky pixels shade. The dome
    // radius must stay inside the camera far plane and beyond every landmark.
    depthTest: true,
    fog: false,
    toneMapped: true,
  });
  material.userData.software = software;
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
    },
  };
}

/** Push a palette into the dome uniforms. */
export function applySkyPalette(sky: SkyDome, palette: SkyPalette): void {
  sky.uniforms.uSkyZenith.value.copy(palette.zenith);
  sky.uniforms.uSkyHorizon.value.copy(palette.horizon);
  // Distant tiles fade to the fog colour, so the band behind them must match it.
  sky.uniforms.uSkyGround.value.copy(palette.fog);
  sky.uniforms.uSunTint.value.copy(palette.sunTint);
  sky.uniforms.uCloudColor.value.copy(palette.cloud);
  sky.uniforms.uCloudShadow.value.copy(palette.cloudShadow);
  sky.uniforms.uDaylight.value = palette.daylight;
  sky.uniforms.uNight.value = palette.night;
  sky.uniforms.uSunset.value = palette.sunset;
}
