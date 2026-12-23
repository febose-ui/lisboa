import {
  Color,
  Material,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  type MeshBasicMaterialParameters,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  ShaderChunk,
  type Object3D,
} from "three";

let shadersInstalled = false;
interface SurfaceBase {
  readonly color: Color;
  readonly vertical: boolean;
}
const surfaceBases = new WeakMap<Material, SurfaceBase>();
const currentSurfaceLight = new Color(1, 1, 1);
const currentVerticalLight = new Color(1, 1, 1);

/** Flat surface irradiance, computed from the scene lights once per frame. */
export function setSoftwareSurfaceLight(light: Color): void {
  currentSurfaceLight.copy(light);
}

/** Average irradiance on upright surfaces (crowds), from the same lights. */
export function setSoftwareVerticalLight(light: Color): void {
  currentVerticalLight.copy(light);
}

export function createSoftwareSurfaceMaterial(
  options: MeshBasicMaterialParameters,
  base: Color,
  vertical = false,
): MeshBasicMaterial {
  const material = new MeshBasicMaterial(options);
  const entry = { color: base, vertical };
  surfaceBases.set(material, entry);
  material.color.copy(base).multiply(vertical ? currentVerticalLight : currentSurfaceLight);
  return material;
}

/** Software diffuse lighting, fast sRGB encoding and quadratic fog; hardware chunks stay stock. */
export function installSoftwareShaderChunks(): void {
  if (shadersInstalled) return;
  shadersInstalled = true;
  ShaderChunk.colorspace_pars_fragment = ShaderChunk.colorspace_pars_fragment.replace(
    "pow( value.rgb, vec3( 0.41666 ) ) * 1.055 - vec3( 0.055 )",
    "sqrt( max( value.rgb, vec3( 0.0 ) ) ) * 1.06",
  );
  const fogExpr =
    "float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );";
  const fogCheap =
    "float fogDepth = fogDensity * vFogDepth;\n\t\tfogDepth *= fogDepth;\n\t\tfloat fogFactor = clamp( fogDepth * ( 1.0 - 0.32 * fogDepth ), 0.0, 1.0 );";
  if (ShaderChunk.fog_fragment.includes(fogExpr)) {
    ShaderChunk.fog_fragment = ShaderChunk.fog_fragment.replace(fogExpr, fogCheap);
  }
  const lighting = ShaderChunk.lights_fragment_begin;
  const fallbackStart = lighting.indexOf("#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )");
  if (fallbackStart >= 0) {
    ShaderChunk.lights_fragment_begin = `
#if defined( USE_SOFTWARE_VERTEX_LIGHT )
  vec3 geometryPosition = vec3( 0.0 );
  vec3 geometryNormal = vec3( 0.0 );
  vec3 geometryViewDir = vec3( 0.0 );
  vec3 geometryClearcoatNormal = vec3( 0.0 );
  vec3 irradiance = vec3( 0.0 );
  vec3 iblIrradiance = vec3( 0.0 );
  vec3 radiance = vec3( 0.0 );
  vec3 clearcoatRadiance = vec3( 0.0 );
  reflectedLight.directDiffuse = vSoftwareLight * BRDF_Lambert( material.diffuseColor );
#elif defined( LAMBERT )
  vec3 geometryPosition = vec3( 0.0 );
  vec3 geometryNormal = vec3( 0.0 );
  vec3 geometryViewDir = vec3( 0.0 );
  vec3 geometryClearcoatNormal = vec3( 0.0 );
  vec3 irradiance = ambientLightColor;
  vec3 iblIrradiance = vec3( 0.0 );
  #if NUM_HEMI_LIGHTS > 0
    #pragma unroll_loop_start
    for ( int i = 0; i < NUM_HEMI_LIGHTS; i ++ ) {
      irradiance += getHemisphereLightIrradiance( hemisphereLights[ i ], normal );
    }
    #pragma unroll_loop_end
  #endif
  vec3 directIrradiance = vec3( 0.0 );
  #if NUM_DIR_LIGHTS > 0
    #pragma unroll_loop_start
    for ( int i = 0; i < NUM_DIR_LIGHTS; i ++ ) {
      directIrradiance += directionalLights[ i ].color * saturate( dot( normal, directionalLights[ i ].direction ) );
    }
    #pragma unroll_loop_end
  #endif
  reflectedLight.directDiffuse = directIrradiance * BRDF_Lambert( material.diffuseColor );
  vec3 radiance = vec3( 0.0 );
  vec3 clearcoatRadiance = vec3( 0.0 );
#else
${lighting}
#endif
`;
  }
}

const replacements = new WeakMap<Material, Material>();
const origins = new WeakMap<Material, Material>();
const defaultCompile = Material.prototype.onBeforeCompile;

function fastMaterial(source: Material): Material | undefined {
  if (!(source instanceof MeshStandardMaterial) && !(source instanceof MeshPhysicalMaterial)) {
    return undefined;
  }
  const transmission = source instanceof MeshPhysicalMaterial ? source.transmission : 0;
  const glass = transmission > 0.05;
  const fast = new MeshLambertMaterial({
    name: source.name,
    color: source.color,
    map: source.map,
    emissive: source.emissive,
    emissiveMap: source.emissiveMap,
    emissiveIntensity: source.emissiveIntensity,
    alphaMap: source.alphaMap,
    vertexColors: source.vertexColors,
    transparent: source.transparent || glass,
    opacity: glass ? source.opacity * (1 - 0.55 * transmission) : source.opacity,
    alphaTest: source.alphaTest,
    side: source.side,
    depthTest: source.depthTest,
    depthWrite: source.depthWrite,
    blending: source.blending,
    premultipliedAlpha: source.premultipliedAlpha,
    fog: source.fog,
    toneMapped: source.toneMapped,
    wireframe: source.wireframe,
    polygonOffset: source.polygonOffset,
    polygonOffsetFactor: source.polygonOffsetFactor,
    polygonOffsetUnits: source.polygonOffsetUnits,
  });
  fast.color = source.color;
  fast.emissive = source.emissive;
  fast.userData = { ...source.userData };
  if (source.defines) fast.defines = { ...source.defines };
  if (source.onBeforeCompile !== defaultCompile) {
    const hook = source.onBeforeCompile;
    fast.onBeforeCompile = (shader, renderer) => hook.call(fast, shader, renderer);
    fast.customProgramCacheKey = () =>
      `${hook.toString()}|${source.customProgramCacheKey.call(source)}`;
  }
  origins.set(fast, source);
  return fast;
}

function flatCrowdMaterial(source: Material): MeshBasicMaterial | undefined {
  if (!(source instanceof MeshLambertMaterial) || source.name !== "pedestrians:batch") {
    return undefined;
  }
  const fast = new MeshBasicMaterial({
    name: "pedestrians:batch-software",
    color: 0xffffff,
    map: source.map,
    alphaMap: source.alphaMap,
    vertexColors: source.vertexColors,
    transparent: source.transparent,
    opacity: source.opacity,
    alphaTest: source.alphaTest,
    side: source.side,
    depthTest: source.depthTest,
    depthWrite: source.depthWrite,
    fog: source.fog,
    toneMapped: source.toneMapped,
  });
  fast.color.set(0xffffff);
  surfaceBases.set(fast, { color: new Color(0xffffff), vertical: true });
  fast.userData = { ...source.userData };
  const hook = source.onBeforeCompile;
  fast.onBeforeCompile = (shader, renderer) => {
    hook.call(fast, shader, renderer);
    shader.vertexShader = shader.vertexShader.replace(
      "float c=cos(angle),s=sin(angle);",
      "float a2=angle*angle;\n      float c=1.0-a2*(0.5-a2*(1.0/24.0));\n      float s=angle*(1.0-a2*(1.0/6.0));",
    );
  };
  fast.customProgramCacheKey = () => `${hook.toString()}|software-crowd`;
  fast.color.copy(currentVerticalLight);
  return fast;
}

function convert(source: Material): Material {
  const cached = replacements.get(source);
  if (cached) return cached;
  const fast = fastMaterial(source) ?? flatCrowdMaterial(source);
  if (!fast) return source;
  replacements.set(source, fast);
  return fast;
}

/** Hardware PBR objects keep their authored materials; software uses diffuse Lambert. */
export function softenSoftwareMaterials(root: Object3D): void {
  root.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    const material = object.material;
    if (Array.isArray(material)) {
      let changed = false;
      const next = material.map((part) => {
        syncSurface(part);
        const source = origins.get(part);
        if (source) {
          sync(part, source);
          return part;
        }
        const fast = convert(part);
        if (fast !== part) changed = true;
        return fast;
      });
      if (changed) object.material = next;
      return;
    }
    syncSurface(material);
    const source = origins.get(material);
    if (source) {
      sync(material, source);
      return;
    }
    const fast = convert(material);
    if (fast !== material) object.material = fast;
  });
}

function syncSurface(material: Material) {
  const entry = surfaceBases.get(material);
  if (entry && material instanceof MeshBasicMaterial) {
    material.color
      .copy(entry.color)
      .multiply(entry.vertical ? currentVerticalLight : currentSurfaceLight);
  }
}

function sync(fast: Material, source: Material) {
  if (!(source instanceof MeshStandardMaterial) || !(fast instanceof MeshLambertMaterial)) return;
  fast.opacity = source.opacity;
  fast.emissiveIntensity = source.emissiveIntensity;
  fast.transparent = source.transparent;
  fast.visible = source.visible;
  const glass = source instanceof MeshPhysicalMaterial && source.transmission > 0.05;
  if (glass) {
    fast.transparent = true;
    fast.opacity = source.opacity * (1 - 0.55 * source.transmission);
  }
}
