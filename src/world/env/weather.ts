import * as THREE from "three";
import type { Vec3, WeatherState } from "../../contracts";

/**
 * Weather response shared by the sky, water and demo.
 *
 * `ClockState.weather` is authoritative; the published kind selects a preset and
 * the normalised channels can raise it. Wetness is the only piece of state the
 * environment integrates over time, which gives the road system a value to read
 * after rain starts and stops.
 */

export interface ResolvedWeather {
  readonly kind: WeatherState["kind"];
  readonly cloudCover: number;
  readonly precipitation: number;
  readonly fog: number;
  readonly wetness: number;
  readonly rainIntensity: number;
  readonly fogDensity: number;
  readonly mist: number;
}

const PRESETS: Record<WeatherState["kind"], { cloud: number; rain: number; fog: number }> = {
  clear: { cloud: 0.06, rain: 0, fog: 0.02 },
  cloudy: { cloud: 0.72, rain: 0, fog: 0.14 },
  rain: { cloud: 0.93, rain: 0.78, fog: 0.3 },
  fog: { cloud: 0.6, rain: 0.04, fog: 0.88 },
};

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

/** Exponential approach that is stable for large or irregular frame deltas. */
export function damp(current: number, target: number, deltaSeconds: number, tau: number): number {
  if (tau <= 0) return target;
  const alpha = 1 - Math.exp(-Math.max(0, deltaSeconds) / tau);
  return current + (target - current) * alpha;
}

export const WETNESS_GAIN_SECONDS = 16;
export const WETNESS_DRY_SECONDS = 260;

/**
 * Resolve the clock's weather channels and integrate wetness.
 * `previousWetness` is expected to be 0 on the first update.
 */
export function resolveWeather(
  weather: WeatherState,
  previousWetness: number,
  deltaSeconds: number,
): ResolvedWeather {
  const preset = PRESETS[weather.kind] ?? PRESETS.clear;
  const cloudCover = Math.max(preset.cloud, clamp01(weather.cloudCover));
  const precipitation = Math.max(preset.rain, clamp01(weather.precipitation));
  const fog = Math.max(preset.fog, clamp01(weather.fog));

  const targetWetness = clamp01(precipitation * 1.2);
  const wetness = damp(
    clamp01(previousWetness),
    targetWetness,
    deltaSeconds,
    targetWetness > previousWetness ? WETNESS_GAIN_SECONDS : WETNESS_DRY_SECONDS,
  );

  return {
    kind: weather.kind,
    cloudCover,
    precipitation,
    fog,
    wetness,
    rainIntensity: clamp01(precipitation * 1.15),
    // The last term only bites in real fog, which should swallow a street.
    fogDensity:
      0.00016 + 0.0031 * Math.pow(fog, 1.6) + 0.0006 * precipitation + 0.0105 * Math.pow(fog, 6),
    mist: clamp01(fog * 0.9 + precipitation * 0.35),
  };
}

export interface RainFieldOptions {
  readonly drops?: number;
  readonly radius?: number;
  readonly height?: number;
  readonly seed?: number;
}

const DEFAULT_RAIN_DROPS = 5200;
const DEFAULT_RAIN_RADIUS = 75;
const DEFAULT_RAIN_HEIGHT = 42;

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const RAIN_VERTEX = /* glsl */ `
  attribute vec3 aSeed;
  attribute float aTip;
  uniform float uRainTime;
  uniform float uRainHeight;
  uniform float uRainIntensity;
  uniform vec2 uRainWind;
  varying float vRainAlpha;

  void main() {
    float speed = 1.4 + aSeed.x * 1.1;
    float fall = fract(aSeed.y + uRainTime * speed);
    vec3 local = position;
    local.y = (1.0 - fall) * uRainHeight + 0.5;
    local.xz += uRainWind * (1.0 - fall) * 5.0;
    local.y -= aTip * (0.7 + aSeed.z * 1.5);
    local.xz += aTip * uRainWind * 0.05;

    vec4 view = modelViewMatrix * vec4(local, 1.0);
    gl_Position = projectionMatrix * view;
    float depth = -view.z;
    vRainAlpha = uRainIntensity * smoothstep(uRainHeight * 1.9, uRainHeight * 0.25, depth);
  }
`;

const RAIN_FRAGMENT = /* glsl */ `
  uniform vec3 uRainColor;
  uniform float uRainOpacity;
  varying float vRainAlpha;

  void main() {
    float alpha = vRainAlpha * uRainOpacity;
    if (alpha < 0.003) discard;
    gl_FragColor = vec4(uRainColor, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export interface RainField {
  readonly object: THREE.LineSegments;
  readonly material: THREE.ShaderMaterial;
  setIntensity(intensity: number): void;
  setColor(fogColor: THREE.Color, cloudColor: THREE.Color): void;
  update(seconds: number, cameraPosition: Vec3): void;
  dispose(): void;
}

/**
 * Deterministic camera-centred rain. One line segment per drop, one draw call,
 * all motion in the vertex shader.
 */
export function createRainField(options: RainFieldOptions = {}): RainField {
  const drops = Math.max(0, Math.floor(options.drops ?? DEFAULT_RAIN_DROPS));
  const radius = Math.max(5, options.radius ?? DEFAULT_RAIN_RADIUS);
  const height = Math.max(4, options.height ?? DEFAULT_RAIN_HEIGHT);
  const random = mulberry32(options.seed ?? 0x5a17);

  const positions = new Float32Array(drops * 6);
  const seeds = new Float32Array(drops * 6);
  const tips = new Float32Array(drops * 2);
  for (let drop = 0; drop < drops; drop++) {
    const angle = random() * Math.PI * 2;
    const distance = Math.sqrt(random()) * radius;
    const x = Math.cos(angle) * distance;
    const z = Math.sin(angle) * distance;
    const speed = random();
    const phase = random();
    const streak = random();
    for (let tip = 0; tip < 2; tip++) {
      const vertex = drop * 2 + tip;
      const index = vertex * 3;
      positions[index] = x;
      positions[index + 1] = 0;
      positions[index + 2] = z;
      seeds[index] = speed;
      seeds[index + 1] = phase;
      seeds[index + 2] = streak;
      tips[vertex] = tip;
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 3));
  geometry.setAttribute("aTip", new THREE.BufferAttribute(tips, 1));
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), radius + height);

  const uniforms = {
    uRainTime: { value: 0 },
    uRainHeight: { value: height },
    uRainIntensity: { value: 0 },
    uRainWind: { value: new THREE.Vector2(0.16, 0.08) },
    uRainColor: { value: new THREE.Color("#c7d2d8") },
    uRainOpacity: { value: 0.55 },
  };
  const material = new THREE.ShaderMaterial({
    name: "tagus-rain",
    uniforms,
    vertexShader: RAIN_VERTEX,
    fragmentShader: RAIN_FRAGMENT,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    fog: false,
  });
  const object = new THREE.LineSegments(geometry, material);
  object.name = "tagus-rain";
  object.frustumCulled = false;
  object.renderOrder = 10;
  object.visible = false;

  return {
    object,
    material,
    setIntensity(intensity: number) {
      const clamped = clamp01(intensity);
      uniforms.uRainIntensity.value = clamped;
      object.visible = clamped > 0.01;
    },
    setColor(fogColor: THREE.Color, cloudColor: THREE.Color) {
      uniforms.uRainColor.value.copy(fogColor).lerp(cloudColor, 0.5);
    },
    update(seconds: number, cameraPosition: Vec3) {
      uniforms.uRainTime.value = seconds;
      object.position.set(cameraPosition.x, cameraPosition.y - 6, cameraPosition.z);
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}

const MIST_VERTEX = /* glsl */ `
  varying vec3 vMistWorld;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vMistWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const MIST_FRAGMENT = /* glsl */ `
  uniform float uMist;
  uniform float uMistTime;
  uniform vec3 uMistColor;
  uniform vec3 uMistSunTint;
  uniform float uMistSunGlow;
  uniform vec3 uMistSunDirection;
  varying vec3 vMistWorld;

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  float noise(vec2 p) {
    vec2 cell = floor(p);
    vec2 local = fract(p);
    vec2 blend = local * local * (3.0 - 2.0 * local);
    return mix(
      mix(hash12(cell), hash12(cell + vec2(1.0, 0.0)), blend.x),
      mix(hash12(cell + vec2(0.0, 1.0)), hash12(cell + vec2(1.0, 1.0)), blend.x),
      blend.y
    );
  }

  float fbm(vec2 p) {
    float value = 0.0;
    float amplitude = 0.55;
    for (int i = 0; i < 4; i++) {
      value += noise(p) * amplitude;
      p = p * 2.1 + vec2(7.3, 3.1);
      amplitude *= 0.5;
    }
    return value;
  }

  void main() {
    vec2 plan = vMistWorld.xz;
    float billow = fbm(plan * 0.017 + vec2(uMistTime * 0.012, uMistTime * 0.004));
    float detail = fbm(plan * 0.061 - vec2(uMistTime * 0.02, 0.0));
    float density = smoothstep(0.34, 0.78, billow * 0.7 + detail * 0.3);
    float distanceToCamera = length(cameraPosition - vMistWorld);
    float reach = 1.0 - smoothstep(180.0, 1400.0, distanceToCamera);
    float alpha = density * uMist * reach * 0.5;
    if (alpha < 0.004) discard;
    vec3 colour = mix(uMistColor, uMistSunTint, uMistSunGlow);
    gl_FragColor = vec4(colour, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export interface MistBand {
  readonly object: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  setState(mist: number, color: THREE.Color, sunTint: THREE.Color, sunGlow: number): void;
  update(seconds: number, cameraPosition: Vec3): void;
  dispose(): void;
}

/** Low river mist: one horizontal plane with a drifting noise sheet. */
export function createMistBand(size = 4200): MistBand {
  const geometry = new THREE.PlaneGeometry(size, size, 1, 1);
  const uniforms = {
    uMist: { value: 0 },
    uMistTime: { value: 0 },
    uMistColor: { value: new THREE.Color("#c3ccd0") },
    uMistSunTint: { value: new THREE.Color("#ffe4c8") },
    uMistSunGlow: { value: 0.25 },
    uMistSunDirection: { value: new THREE.Vector3(0, 1, 0) },
  };
  const material = new THREE.ShaderMaterial({
    name: "tagus-mist",
    uniforms,
    vertexShader: MIST_VERTEX,
    fragmentShader: MIST_FRAGMENT,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
    // One flat sheet has no back to sort behind its front.
    forceSinglePass: true,
    fog: false,
  });
  const object = new THREE.Mesh(geometry, material);
  object.name = "tagus-mist";
  object.rotation.x = -Math.PI / 2;
  object.renderOrder = 5;
  object.frustumCulled = false;
  object.visible = false;

  return {
    object,
    material,
    setState(mist, color, sunTint, sunGlow) {
      uniforms.uMist.value = clamp01(mist);
      uniforms.uMistColor.value.copy(color);
      uniforms.uMistSunTint.value.copy(sunTint);
      uniforms.uMistSunGlow.value = clamp01(sunGlow);
      object.visible = mist > 0.06;
    },
    update(seconds, cameraPosition) {
      uniforms.uMistTime.value = seconds;
      object.position.set(cameraPosition.x, 1.8, cameraPosition.z);
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
