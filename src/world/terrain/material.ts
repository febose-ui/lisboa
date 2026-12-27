import { ROSSIO_GLSL } from "./rossio";
import { makeDataTexture } from "../../rendering/texture-factory";
import * as THREE from "three";

export interface TerrainSplatPalette {
  readonly asphalt: THREE.ColorRepresentation;
  readonly calcada: THREE.ColorRepresentation;
  readonly grass: THREE.ColorRepresentation;
  readonly forest: THREE.ColorRepresentation;
  readonly dirt: THREE.ColorRepresentation;
}

/** Warm Lisbon-limestone palette. All colours are original authored values. */
export const DEFAULT_TERRAIN_PALETTE: TerrainSplatPalette = {
  asphalt: "#3b3c3b",
  calcada: "#938772",
  grass: "#6c7548",
  forest: "#47502f",
  dirt: "#8a7151",
};

export interface TerrainSplatMaterialOptions {
  /** Detail texture. A deterministic tileable one is generated when omitted. */
  readonly detailTexture?: THREE.Texture;
  readonly settParallax?: { value: boolean };
  readonly palette?: Partial<TerrainSplatPalette>;
}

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

function lattice(size: number, random: () => number): Float32Array {
  const values = new Float32Array(size * size);
  for (let i = 0; i < values.length; i++) values[i] = random();
  return values;
}

function sampleLattice(values: Float32Array, size: number, u: number, v: number): number {
  const x = u * size;
  const y = v * size;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const tx = x - x0;
  const ty = y - y0;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);
  const corner = (cx: number, cy: number) =>
    values[(((cy % size) + size) % size) * size + (((cx % size) + size) % size)] as number;
  const a = corner(x0, y0) * (1 - sx) + corner(x0 + 1, y0) * sx;
  const b = corner(x0, y0 + 1) * (1 - sx) + corner(x0 + 1, y0 + 1) * sx;
  return a * (1 - sy) + b * sy;
}

/**
 * Deterministic, tileable RGBA detail texture. R is broad noise, G a mid-scale
 * grain, B a fine speckle with sparse bright mineral grains and A the height of
 * hand-cut limestone setts. The sett height also encodes stone type: hard basalt
 * setts stand proud (alpha above ~0.8) once the softer limestone around them wears.
 */
export function createTerrainDetailTexture(size = 256, seed = 0x15b0a): THREE.DataTexture {
  const dimension = Math.max(32, Math.min(1024, Math.floor(size)));
  const random = mulberry32(seed);
  const broad = lattice(8, random);
  const mid = lattice(16, random);
  const fine = lattice(64, random);
  const settRows = 24;
  const shades = lattice(settRows, random);
  const offsets = Array.from({ length: settRows }, () => random());
  const data = new Uint8Array(dimension * dimension * 4);
  for (let y = 0; y < dimension; y++) {
    for (let x = 0; x < dimension; x++) {
      const u = x / dimension;
      const v = y / dimension;
      const r =
        sampleLattice(broad, 8, u, v) * 0.55 +
        sampleLattice(mid, 16, u, v) * 0.3 +
        sampleLattice(fine, 64, u, v) * 0.15;
      const g = sampleLattice(mid, 16, u, v) * 0.45 + sampleLattice(fine, 64, u, v) * 0.55;
      // Fine speckle with occasional bright grains: aggregate in asphalt and the
      // quartz veins in limestone both catch the sun as sparse bright points.
      const rawB = sampleLattice(fine, 64, u, v);
      const sparkleSeed = sampleLattice(fine, 64, u + 0.373, v + 0.619);
      const spike = Math.max(0, sparkleSeed - 0.7) / 0.3;
      const b = Math.min(1, Math.max(0, rawB * 0.74 + spike * spike * 0.42 + rawB * rawB * 0.1));
      const index = (y * dimension + x) * 4;
      data[index] = Math.round(r * 255);
      data[index + 1] = Math.round(g * 255);
      data[index + 2] = Math.round(b * 255);
      // Staggered courses with chipped, slightly rounded 8 cm setts.
      const course = v * settRows + (r - 0.5) * 0.38 + (b - 0.5) * 0.12;
      const row = (Math.floor(course) + settRows) % settRows;
      const column = u * settRows + offsets[row]! + (g - 0.5) * 0.38;
      const stone = shades[row * settRows + ((Math.floor(column) + settRows) % settRows)]!;
      const localX = column - Math.floor(column) - 0.5;
      const localY = course - Math.floor(course) - 0.5;
      const edge =
        Math.max(Math.abs(localX), Math.abs(localY)) +
        Math.min(Math.abs(localX), Math.abs(localY)) ** 4;
      // Joints a little wider than a perfect cut: real sett gaps are sand-filled.
      const bevel = Math.min(1, Math.max(0, (0.455 - edge) * 11));
      // Most setts are limestone with a spread of wear tones; about one in eleven
      // is basalt, which polishes smooth and stands proud of the worn limestone.
      const surface = stone < 0.025 ? 0.86 + stone * 0.6 : 0.4 + stone * 0.36;
      data[index + 3] = Math.round(
        (0.07 + (Math.min(1, surface + (b - 0.5) * 0.07) - 0.07) * bevel) * 255,
      );
    }
  }
  const texture = makeDataTexture(
    { name: "terrain-detail", role: "data", repeat: true },
    data,
    dimension,
    dimension,
    THREE.RGBAFormat,
  );
  return texture;
}

const SPLAT_VERTEX_HEAD = `
attribute vec4 aSplat;
varying vec4 vTerrainSplat;
varying vec3 vTerrainWorld;
`;

const SPLAT_VERTEX_MAIN = `
  vTerrainSplat = aSplat;
  vTerrainWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
`;

const SPLAT_FRAGMENT_HEAD = `
varying vec4 vTerrainSplat;
varying vec3 vTerrainWorld;
uniform sampler2D uTerrainDetail;
uniform bool uSettParallax;
uniform vec3 uTerrainAsphalt;
uniform vec3 uTerrainCalcada;
uniform vec3 uTerrainGrass;
uniform vec3 uTerrainForest;
uniform vec3 uTerrainDirt;
`;

/** Apply filtered height relief in view space without needing a tangent attribute. */
export const SURFACE_RELIEF_GLSL = /* glsl */ `
vec3 surfaceRelief(vec3 surfaceNormal, vec3 viewPosition, float height) {
  vec3 dx = dFdx(viewPosition);
  vec3 dy = dFdy(viewPosition);
  vec3 tangentX = cross(dy, surfaceNormal);
  vec3 tangentY = cross(surfaceNormal, dx);
  float facing = dot(dx, tangentX);
  vec3 gradient = dFdx(height) * tangentX + dFdy(height) * tangentY;
  vec3 adjusted = max(abs(facing), 1e-8) * surfaceNormal - sign(facing) * gradient;
  return normalize(adjusted);
}
`;

const SPLAT_ALBEDO = `
  vec4 terrainWeights = max(vTerrainSplat, vec4(0.0));
  float terrainDirt = clamp(1.0 - dot(terrainWeights, vec4(1.0)), 0.0, 1.0);
  float terrainTotal = max(
    terrainWeights.x + terrainWeights.y + terrainWeights.z + terrainWeights.w + terrainDirt,
    0.0001
  );
  terrainWeights /= terrainTotal;
  terrainDirt /= terrainTotal;

  vec2 groundXZ = vTerrainWorld.xz;
  vec2 terrainMacro = texture2D(uTerrainDetail, groundXZ * 0.024).rg;
  vec2 terrainMeso = texture2D(uTerrainDetail, groundXZ * 0.20).rg;
  vec3 terrainGrain = texture2D(uTerrainDetail, groundXZ * vec2(2.2, 1.65)).rgb;
  float terrainMicro = terrainGrain.r;
  float terrainSpeckle = terrainGrain.b;
  // Rotated low-frequency wear field, decorrelated from the macro noise: resurfacing
  // patches, oxidation bands and crack ridges live here.
  vec2 terrainWearXZ = mat2(0.799, -0.601, 0.601, 0.799) * groundXZ * 0.043 + vec2(0.31, 0.73);
  vec3 terrainWear = texture2D(uTerrainDetail, terrainWearXZ).rgb;
  float terrainPixel = max(length(fwidth(groundXZ)), 1e-5);

  // Asphalt is bitumen binder with aggregate stones showing through. Fresh binder
  // sits near-black in the gaps, but the stone tops make up most of what the eye
  // sees on a weathered street, so the surface reads mid-grey rather than black.
  float oxidation = smoothstep(0.30, 0.72, terrainWear.g);
  float grainHi = smoothstep(0.52, 0.9, terrainSpeckle);
  vec3 binderTone =
    uTerrainAsphalt * (0.80 + 0.36 * terrainMeso.x) * (0.90 + 0.20 * terrainMicro);
  vec3 stoneTone = vec3(0.188, 0.179, 0.162) * (0.68 + 0.64 * terrainSpeckle)
    * (0.86 + 0.28 * terrainMeso.y);
  float exposure = clamp((0.55 + 0.38 * oxidation) * (0.60 + 0.40 * grainHi), 0.0, 0.9);
  vec3 terrainAsphalt = mix(binderTone, stoneTone, exposure);
  // Broad tonal bands: fading and resurfacing age the carriageway unevenly.
  terrainAsphalt *= 0.84 + 0.32 * smoothstep(0.2, 0.8, terrainMacro.x);
  // Resealed patches sit darker and closer to the raw binder.
  float reseal = smoothstep(0.68, 0.79, terrainWear.r);
  terrainAsphalt = mix(terrainAsphalt, binderTone * 0.72, reseal * 0.62);
  // Fatigue cracks: thin ridged veins in the wear field, broken into segments and
  // only where the surface is aged but not yet resealed, fading before subpixel.
  float crackRidge = 1.0 - abs(terrainWear.r * 2.0 - 1.0);
  float crackProne = smoothstep(0.50, 0.65, terrainMacro.y) * (1.0 - reseal);
  float crackSegments = 0.35 + 0.65 * smoothstep(0.32, 0.68, terrainMeso.x);
  float crackShow = smoothstep(0.978, 0.996, crackRidge) * crackProne * crackSegments
    * (1.0 - smoothstep(0.035, 0.10, terrainPixel));
  terrainAsphalt *= 1.0 - 0.36 * crackShow;

  // Limestone is laid fresh and swept: keep its broad variation low so open squares
  // do not read as sand or dirt from a few metres away.
  vec3 terrainCalcada = uTerrainCalcada * (0.90 + 0.20 * terrainMeso.x);
  vec2 stoneUV = mat2(0.956, 0.293, -0.293, 0.956) * groundXZ * 0.5;
  vec2 stoneDx = dFdx(stoneUV);
  vec2 stoneDy = dFdy(stoneUV);
  float sett = 0.40;
  float basalt = 0.0;
  if (terrainWeights.y > 0.01) {
    // March through a five millimetre relief volume. Explicit gradients keep
    // adjacent pixels on the same mip when they find different joint depths.
    vec3 eyeRay=cameraPosition-vTerrainWorld;
    float reliefFade=1.0-smoothstep(3.0,7.0,length(eyeRay));
    if(uSettParallax && reliefFade>0.0 && eyeRay.y>0.0){
      vec2 lateral=mat2(0.956,0.293,-0.293,0.956)*eyeRay.xz/max(eyeRay.y,0.27*length(eyeRay));
      vec2 rayStep=lateral*(0.0025/8.0)*reliefFade;
      float height=1.0;
      float prevGap=1.0;
      for(int layer=0;layer<=8;layer++){
        float gap=height-textureGrad(uTerrainDetail,stoneUV,stoneDx,stoneDy).a;
        if(gap<=0.0){
          stoneUV+=rayStep*(-gap/max(0.0001,prevGap-gap));
          break;
        }
        stoneUV-=rayStep;
        prevGap=gap;
        height-=0.125;
      }
    }
    sett = textureGrad(uTerrainDetail, stoneUV, stoneDx, stoneDy).a;
    float settsPerPixel = (abs(stoneDx.x) + abs(stoneDx.y) + abs(stoneDy.x) + abs(stoneDy.y)) * 24.0;
    float closeUp = 1.0 - smoothstep(0.3, 1.2, settsPerPixel);
    float joint = 1.0 - smoothstep(0.11, 0.34, sett);
    // Per-stone height carries the baked stone type: basalt setts stand proud,
    // limestone spreads between worn-low and fresh-high. Height and tone stay
    // correlated, the way real wear reads.
    float stoneTop = smoothstep(0.30, 0.72, sett);
    vec3 limestone = terrainCalcada * (0.53 + 0.64 * stoneTop + 0.12 * terrainSpeckle);
    // Stone batches drift warm or cool in clusters a few setts wide.
    limestone *= mix(vec3(1.0), vec3(1.05, 0.98, 0.88),
      smoothstep(0.35, 0.75, terrainMeso.y) * 0.5 * closeUp);
    basalt = smoothstep(0.78, 0.88, sett) * mix(0.35, 1.0, closeUp);
    vec3 basaltTone = terrainCalcada * vec3(0.30, 0.31, 0.34) * (0.8 + 0.4 * terrainSpeckle);
    limestone = mix(limestone, basaltTone, basalt * (1.0 - joint));
    // Sand-filled joints: dark, warm and grainy. They soften with distance instead
    // of beating against the pixel grid.
    vec3 jointTone = terrainCalcada * vec3(0.32, 0.295, 0.265) * (0.72 + 0.42 * terrainSpeckle);
    terrainCalcada = mix(limestone, jointTone, joint * mix(0.5, 0.88, closeUp));
    // Weathering stains: large smooth warm-grey blotches at low amplitude, never
    // high-frequency noise.
    float stain = smoothstep(0.55, 0.9, terrainWear.r) * 0.5
      + smoothstep(0.6, 0.92, terrainMacro.x) * 0.5;
    terrainCalcada *= mix(vec3(1.0), vec3(0.80, 0.77, 0.72), stain * 0.55);
    // Laying pattern: courses of setts follow segmental arches 1.6 m wide. Individual
    // setts blur out beyond ten metres or so; the course joints take over from there,
    // so paving still reads as laid stone instead of a flat colour.
    vec2 archP = mat2(0.956, 0.293, -0.293, 0.956) * groundXZ / vec2(1.6, 0.34);
    float archU = fract(archP.x) * 2.0 - 1.0;
    float course = archP.y - 1.3 * sqrt(max(0.0, 1.0 - archU * archU));
    float courseWidth = fwidth(course);
    float courseJoint = 1.0 - smoothstep(0.05, 0.05 + courseWidth * 1.2,
      abs(fract(course + 0.5) - 0.5));
    float courseShow = smoothstep(0.25, 0.8, settsPerPixel) * (1.0 - smoothstep(0.22, 0.55, courseWidth));
    terrainCalcada *= 1.0 - 0.26 * courseJoint * courseShow;
    ${ROSSIO_GLSL}
  }
  float dryGrass = smoothstep(0.43, 0.72, terrainMacro.x * 0.57 + terrainMeso.y * 0.43);
  float leaves = smoothstep(0.29, 0.73, terrainGrain.g);
  vec3 terrainGrass = mix(uTerrainGrass * (0.70 + 0.54 * terrainMeso.x),
    uTerrainGrass * vec3(1.46, 1.13, 0.66), dryGrass * 0.78);
  // Meadow patchiness: the hue drifts towards olive and straw in broad patches,
  // and worn ground shows through where the cover is thin.
  float meadow = smoothstep(0.3, 0.75, terrainWear.g);
  terrainGrass = mix(terrainGrass, terrainGrass * vec3(1.07, 1.0, 0.62), meadow * 0.45);
  terrainGrass *= 0.71 + 0.32 * leaves + 0.25 * terrainSpeckle;
  float bare = smoothstep(0.62, 0.82, terrainWear.r);
  terrainGrass = mix(terrainGrass,
    uTerrainDirt * (0.72 + 0.4 * terrainMeso.y) * (0.8 + 0.35 * terrainSpeckle), bare * 0.5);
  vec3 terrainForest = mix(uTerrainForest * (0.71 + 0.49 * terrainMeso.x),
    uTerrainDirt * vec3(0.47, 0.42, 0.36), dryGrass * 0.45)
    * (0.78 + 0.44 * terrainSpeckle);
  // Leaf litter drifts in broad patches on the woodland floor.
  terrainForest = mix(terrainForest, terrainForest * vec3(1.22, 1.02, 0.62),
    smoothstep(0.55, 0.85, terrainWear.g) * 0.4);
  // Compacted gravel: fine speckle, only gentle broad variation (no sand-dune blotches).
  vec3 terrainDirtColor =
    uTerrainDirt * (0.9 + 0.2 * terrainMeso.x) * (0.76 + 0.44 * terrainSpeckle);

  vec3 terrainAlbedo =
    terrainAsphalt * terrainWeights.x +
    terrainCalcada * terrainWeights.y +
    terrainGrass * terrainWeights.z +
    terrainForest * terrainWeights.w +
    terrainDirtColor * terrainDirt;
  terrainAlbedo *= mix(0.91 + 0.18 * terrainMacro.y, 0.94 + 0.12 * terrainMacro.y, terrainWeights.y);
  diffuseColor.rgb = terrainAlbedo;
  float terrainRelief = (sett - 0.40) * 0.005 * terrainWeights.y
    + (grainHi - 0.25) * 0.0011 * terrainWeights.x
    - crackShow * 0.0016 * terrainWeights.x
    + terrainSpeckle * (0.0007 + 0.0024 * (terrainWeights.z + terrainWeights.w + terrainDirt));
`;

const SPLAT_ROUGHNESS = `
  // Weathered asphalt is matte, but exposed aggregate and resealed tar polish
  // smoother, cracks stay rough; calçada stone tops polish with wear while the
  // sanded joints stay gritty.
  float asphaltRoughness = clamp(
    0.92 - 0.13 * grainHi - 0.18 * reseal + 0.05 * crackShow,
    0.4,
    1.0
  );
  float calcadaRoughness = clamp(
    mix(0.9, 0.6, smoothstep(0.20, 0.72, sett)) - 0.14 * basalt - 0.105 * smoothstep(0.4,0.7,terrainWear.g)*smoothstep(0.25,0.48,sett),
    0.3,
    1.0
  );
  float terrainRoughness =
    asphaltRoughness * terrainWeights.x +
    calcadaRoughness * terrainWeights.y +
    0.94 * terrainWeights.z +
    0.97 * terrainWeights.w +
    0.9 * terrainDirt;
  float roughnessFactor = clamp(terrainRoughness + (terrainMicro - 0.5) * 0.07, 0.0, 1.0);
`;

/**
 * MeshStandardMaterial variant that blends the five terrain surfaces from the
 * per-vertex `aSplat` attribute and a world-space procedural detail texture.
 */
export function createTerrainSplatMaterial(
  options: TerrainSplatMaterialOptions = {},
): THREE.MeshStandardMaterial {
  const palette = { ...DEFAULT_TERRAIN_PALETTE, ...options.palette };
  const ownsTexture = !options.detailTexture;
  const detailTexture = options.detailTexture ?? createTerrainDetailTexture();

  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.9,
    metalness: 0,
    vertexColors: false,
    side: THREE.FrontSide,
  });
  material.name = "terrain-splat";

  const colors = {
    asphalt: new THREE.Color(palette.asphalt),
    calcada: new THREE.Color(palette.calcada),
    grass: new THREE.Color(palette.grass),
    forest: new THREE.Color(palette.forest),
    dirt: new THREE.Color(palette.dirt),
  };

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSettParallax = options.settParallax ?? { value: false };
    shader.uniforms.uTerrainDetail = { value: detailTexture };
    shader.uniforms.uTerrainAsphalt = { value: colors.asphalt };
    shader.uniforms.uTerrainCalcada = { value: colors.calcada };
    shader.uniforms.uTerrainGrass = { value: colors.grass };
    shader.uniforms.uTerrainForest = { value: colors.forest };
    shader.uniforms.uTerrainDirt = { value: colors.dirt };

    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>${SPLAT_VERTEX_HEAD}`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>${SPLAT_VERTEX_MAIN}`);

    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>${SPLAT_FRAGMENT_HEAD}${SURFACE_RELIEF_GLSL}`)
      .replace("#include <color_fragment>", `#include <color_fragment>${SPLAT_ALBEDO}`)
      .replace("#include <roughnessmap_fragment>", SPLAT_ROUGHNESS)
      .replace(
        "#include <normal_fragment_maps>",
        "#include <normal_fragment_maps>\nnormal = surfaceRelief(normal, -vViewPosition, terrainRelief);",
      );
  };
  material.customProgramCacheKey = () => "lisboa-terrain-splat-v6";
  material.userData.terrainSplat = { detailTexture, ownsTexture };
  return material;
}

/** Dispose a material created by `createTerrainSplatMaterial` and its texture. */
export function disposeTerrainSplatMaterial(material: THREE.Material): void {
  const info = material.userData.terrainSplat as
    { detailTexture: THREE.Texture; ownsTexture: boolean } | undefined;
  if (info?.ownsTexture) info.detailTexture.dispose();
  material.dispose();
}

let calcadaOverlay: THREE.MeshStandardMaterial | undefined;

/**
 * Street calçada for authored surfaces laid over the ground (miradouro terraces, the
 * Praça's stone strips). It is the terrain shader, which samples world X/Z, drawn
 * slightly in front of the terrain. Shared and never disposed.
 */
export function calcadaOverlayMaterial(): THREE.MeshStandardMaterial {
  if (!calcadaOverlay) {
    calcadaOverlay = createTerrainSplatMaterial({ palette: { calcada: "#9d927d" } });
    calcadaOverlay.name = "calcada-overlay";
    calcadaOverlay.polygonOffset = true;
    calcadaOverlay.polygonOffsetFactor = -1;
    calcadaOverlay.polygonOffsetUnits = -4;
  }
  return calcadaOverlay;
}

/** Marks every vertex of a geometry as pure calçada for the splat shader. */
export function markCalcada(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const count = geometry.getAttribute("position").count;
  const splat = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) splat[i * 4 + 1] = 1;
  geometry.setAttribute("aSplat", new THREE.BufferAttribute(splat, 4));
  return geometry;
}
