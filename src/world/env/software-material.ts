import * as THREE from "three";

/**
 * Software-rasterizer materials: lighting is evaluated per vertex and the
 * fragment shader only applies tone mapping, output colour space and fog.
 * On SwiftShader that removes the per-pixel light loop and texture samples
 * from terrain, buildings and roads while keeping the same sun, sky bounce
 * and ambient colours as the hardware Lambert materials.
 */

export interface SoftwareLighting {
  readonly uSunDirection: { value: THREE.Vector3 };
  readonly uSunColor: { value: THREE.Color };
  readonly uSkyColor: { value: THREE.Color };
  readonly uGroundColor: { value: THREE.Color };
  readonly uAmbientColor: { value: THREE.Color };
}

export interface SoftwareLightingSources {
  readonly sun: THREE.DirectionalLight;
  readonly hemisphere: THREE.HemisphereLight;
  readonly ambient: THREE.AmbientLight;
}

export interface SoftwareSplatPalette {
  readonly asphalt: THREE.ColorRepresentation;
  readonly calcada: THREE.ColorRepresentation;
  readonly grass: THREE.ColorRepresentation;
  readonly forest: THREE.ColorRepresentation;
  readonly dirt: THREE.ColorRepresentation;
}

export interface SoftwareLitMaterialOptions {
  readonly name: string;
  readonly lighting: SoftwareLighting;
  /** Multiply the vertex `color` attribute into the albedo. */
  readonly vertexColors?: boolean;
  /** Blend the five terrain surfaces from the `aSplat` attribute. */
  readonly splat?: SoftwareSplatPalette;
  readonly color?: THREE.ColorRepresentation;
  readonly side?: THREE.Side;
  readonly polygonOffset?: boolean;
  readonly polygonOffsetFactor?: number;
  readonly polygonOffsetUnits?: number;
}

const RECIPROCAL_PI = 1 / Math.PI;

export function createSoftwareLighting(): SoftwareLighting {
  return {
    uSunDirection: { value: new THREE.Vector3(0.3, 0.8, 0.5).normalize() },
    uSunColor: { value: new THREE.Color("#fff3e2").multiplyScalar(2.4 * RECIPROCAL_PI) },
    uSkyColor: { value: new THREE.Color("#c6d7e4").multiplyScalar(0.7 * RECIPROCAL_PI) },
    uGroundColor: { value: new THREE.Color("#5a5344").multiplyScalar(0.7 * RECIPROCAL_PI) },
    uAmbientColor: { value: new THREE.Color("#20304a").multiplyScalar(0.08 * RECIPROCAL_PI) },
  };
}

/** Copies the scene's live lights into the shared software material uniforms. */
export function syncSoftwareLighting(
  lighting: SoftwareLighting,
  { sun, hemisphere, ambient }: SoftwareLightingSources,
): void {
  lighting.uSunDirection.value.copy(sun.position).sub(sun.target.position).normalize();
  lighting.uSunColor.value.copy(sun.color).multiplyScalar(sun.intensity * RECIPROCAL_PI);
  lighting.uSkyColor.value
    .copy(hemisphere.color)
    .multiplyScalar(hemisphere.intensity * RECIPROCAL_PI);
  lighting.uGroundColor.value
    .copy(hemisphere.groundColor)
    .multiplyScalar(hemisphere.intensity * RECIPROCAL_PI);
  lighting.uAmbientColor.value
    .copy(ambient.color)
    .multiplyScalar(ambient.intensity * RECIPROCAL_PI);
}

const SOFTWARE_VERTEX = /* glsl */ `
  #include <common>
  #include <fog_pars_vertex>
  #ifdef USE_VERTEX_COLOR
  attribute vec3 color;
  #endif
  #ifdef USE_SPLAT
  attribute vec4 aSplat;
  uniform vec3 uAsphalt;
  uniform vec3 uCalcada;
  uniform vec3 uGrass;
  uniform vec3 uForest;
  uniform vec3 uDirt;
  #endif
  uniform vec3 uSunDirection;
  uniform vec3 uSunColor;
  uniform vec3 uSkyColor;
  uniform vec3 uGroundColor;
  uniform vec3 uAmbientColor;
  uniform vec3 uBaseColor;
  varying vec3 vLitColor;

  void main() {
    vec3 normal = normalize(normalMatrix * normal);
    vec3 albedo = uBaseColor;
    #ifdef USE_VERTEX_COLOR
    albedo *= color;
    #endif
    #ifdef USE_SPLAT
    vec4 weights = max(aSplat, vec4(0.0));
    float dirt = clamp(1.0 - dot(weights, vec4(1.0)), 0.0, 1.0);
    float total = max(weights.x + weights.y + weights.z + weights.w + dirt, 0.0001);
    weights /= total;
    dirt /= total;
    albedo = uAsphalt * weights.x + uCalcada * weights.y + uGrass * weights.z +
      uForest * weights.w + uDirt * dirt;
    #endif
    vec3 irradiance =
      uSunColor * max(dot(normal, uSunDirection), 0.0) +
      mix(uGroundColor, uSkyColor, 0.5 + 0.5 * normal.y) +
      uAmbientColor;
    vLitColor = albedo * irradiance;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

const SOFTWARE_FRAGMENT = /* glsl */ `
  #include <fog_pars_fragment>
  varying vec3 vLitColor;

  void main() {
    gl_FragColor = vec4(vLitColor, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

export function createSoftwareLitMaterial(
  options: SoftwareLitMaterialOptions,
): THREE.ShaderMaterial {
  const defines: Record<string, string> = {};
  if (options.vertexColors) defines.USE_VERTEX_COLOR = "";
  if (options.splat) defines.USE_SPLAT = "";
  const uniforms: Record<string, THREE.IUniform> = {
    ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
    uSunDirection: options.lighting.uSunDirection,
    uSunColor: options.lighting.uSunColor,
    uSkyColor: options.lighting.uSkyColor,
    uGroundColor: options.lighting.uGroundColor,
    uAmbientColor: options.lighting.uAmbientColor,
    uBaseColor: { value: new THREE.Color(options.color ?? 0xffffff) },
  };
  if (options.splat) {
    uniforms.uAsphalt = { value: new THREE.Color(options.splat.asphalt) };
    uniforms.uCalcada = { value: new THREE.Color(options.splat.calcada) };
    uniforms.uGrass = { value: new THREE.Color(options.splat.grass) };
    uniforms.uForest = { value: new THREE.Color(options.splat.forest) };
    uniforms.uDirt = { value: new THREE.Color(options.splat.dirt) };
  }
  const material = new THREE.ShaderMaterial({
    name: options.name,
    defines,
    uniforms,
    vertexShader: SOFTWARE_VERTEX,
    fragmentShader: SOFTWARE_FRAGMENT,
    side: options.side ?? THREE.FrontSide,
    fog: true,
    polygonOffset: options.polygonOffset ?? false,
    polygonOffsetFactor: options.polygonOffsetFactor ?? 0,
    polygonOffsetUnits: options.polygonOffsetUnits ?? 0,
  });
  material.userData.softwareLit = true;
  return material;
}

const CUSTOM_TONE_MAPPING = /* glsl */ `vec3 CustomToneMapping( vec3 color ) {
	color *= toneMappingExposure;
	color = max( color, vec3( 0.0 ) );
	return saturate( ( color * ( 2.51 * color + 0.03 ) ) / ( color * ( 2.43 * color + 0.59 ) + 0.14 ) );
}`;

/**
 * Replaces three's identity CustomToneMapping with a cheap ACES filmic fit.
 * Software renderers select `THREE.CustomToneMapping`, so every built-in and
 * custom material gets the same curve without the ACES matrices and division
 * per fragment. Hardware keeps `ACESFilmicToneMapping`.
 */
export function installSoftwareToneMapping(): void {
  const chunk = THREE.ShaderChunk.tonemapping_pars_fragment;
  if (chunk.includes("2.51 * color + 0.03")) return;
  THREE.ShaderChunk.tonemapping_pars_fragment = chunk.replace(
    "vec3 CustomToneMapping( vec3 color ) { return color; }",
    CUSTOM_TONE_MAPPING,
  );
}

const FAST_SRGB_OETF = /* glsl */ `vec4 sRGBTransferOETF( in vec4 value ) {
	vec3 linear = max( value.rgb, vec3( 0.0 ) );
	vec3 encoded = sqrt( linear ) * ( 1.0 + 0.04 * ( 1.0 - linear ) );
	return vec4( clamp( encoded, 0.0, 1.0 ), value.a );
}`;

/**
 * Replaces the three-channel `pow` in the sRGB output transfer with a square
 * root and a small lift (within ~0.02 of exact sRGB). Software renderers run
 * it for every fragment of every material.
 */
export function installSoftwareColorSpace(): void {
  const chunk = THREE.ShaderChunk.colorspace_pars_fragment;
  if (chunk.includes("sqrt( linear )")) return;
  THREE.ShaderChunk.colorspace_pars_fragment = chunk.replace(
    `vec4 sRGBTransferOETF( in vec4 value ) {
	return vec4( mix( pow( value.rgb, vec3( 0.41666 ) ) * 1.055 - vec3( 0.055 ), value.rgb * 12.92, vec3( lessThanEqual( value.rgb, vec3( 0.0031308 ) ) ) ), value.a );
}`,
    FAST_SRGB_OETF,
  );
}

const FAST_FOG = /* glsl */ `float fogX = fogDensity * vFogDepth;
		float fogY = fogX * fogX;
		float fogFactor = 1.0 - 1.0 / ( 1.0 + fogY + 0.5 * fogY * fogY );`;

/** Replaces the exponential fog factor with a Padé approximation of exp(-y). */
export function installSoftwareFog(): void {
  const chunk = THREE.ShaderChunk.fog_fragment;
  if (chunk.includes("fogY")) return;
  THREE.ShaderChunk.fog_fragment = chunk.replace(
    "float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );",
    FAST_FOG,
  );
}
