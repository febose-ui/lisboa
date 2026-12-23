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
  calcada: "#b3a58f",
  grass: "#6c7548",
  forest: "#47502f",
  dirt: "#8a7151",
};

export interface TerrainSplatMaterialOptions {
  /** Detail texture. A deterministic tileable one is generated when omitted. */
  readonly detailTexture?: THREE.Texture;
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
 * grain and B a fine speckle. No external artwork is used.
 */
export function createTerrainDetailTexture(size = 256, seed = 0x15b0a): THREE.DataTexture {
  const dimension = Math.max(32, Math.min(1024, Math.floor(size)));
  const random = mulberry32(seed);
  const broad = lattice(8, random);
  const mid = lattice(16, random);
  const fine = lattice(64, random);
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
      const b = sampleLattice(fine, 64, u, v);
      const index = (y * dimension + x) * 4;
      data[index] = Math.round(r * 255);
      data[index + 1] = Math.round(g * 255);
      data[index + 2] = Math.round(b * 255);
      data[index + 3] = 255;
    }
  }
  const texture = new THREE.DataTexture(data, dimension, dimension, THREE.RGBAFormat);
  texture.name = "terrain-detail";
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.colorSpace = THREE.NoColorSpace;
  texture.needsUpdate = true;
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
uniform vec3 uTerrainAsphalt;
uniform vec3 uTerrainCalcada;
uniform vec3 uTerrainGrass;
uniform vec3 uTerrainForest;
uniform vec3 uTerrainDirt;
uniform float uTerrainGrain;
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

  float terrainMacro = texture2D(uTerrainDetail, vTerrainWorld.xz * 0.021).r;
  float terrainMeso = texture2D(uTerrainDetail, vTerrainWorld.xz * 0.19).r;
  float terrainMicro = texture2D(uTerrainDetail, vTerrainWorld.xz * 1.7).r;
  float terrainSpeckle = texture2D(uTerrainDetail, vTerrainWorld.xz * 6.3).b;

  vec3 terrainAsphalt =
    uTerrainAsphalt * (0.76 + 0.48 * terrainMeso) * (0.94 + 0.12 * terrainMicro);
  vec3 terrainCalcada =
    uTerrainCalcada * (0.78 + 0.44 * terrainMeso) * (0.9 + 0.2 * terrainSpeckle);
  // Calcada portuguesa: hand-set ~12 cm limestone setts with dark grout joints.
  vec2 terrainSett = vTerrainWorld.xz * 8.0;
  terrainSett += 0.11 * (texture2D(uTerrainDetail,vTerrainWorld.xz*.053).rg-.5);
  terrainSett.x += .5 * mod(floor(terrainSett.y),2.);
  vec2 terrainSettCell = floor(terrainSett);
  float terrainSettShade = fract(sin(dot(terrainSettCell, vec2(127.1, 311.7))) * 43758.5453);
  vec2 terrainSettLocal = abs(fract(terrainSett) - 0.5);
  float terrainSettJoint = smoothstep(0.37, 0.5, max(terrainSettLocal.x, terrainSettLocal.y));
  float terrainSettDetail =
    1.0 - smoothstep(0.12, 0.42, max(fwidth(terrainSett.x), fwidth(terrainSett.y)));
  terrainCalcada *= mix(
    1.0,
    (0.9 + 0.17 * terrainSettShade) * (1.0 - 0.42 * terrainSettJoint),
    terrainSettDetail
  );
  vec3 terrainGrass =
    uTerrainGrass * (0.74 + 0.5 * terrainMeso) * (0.85 + 0.3 * terrainMicro);
  vec3 terrainForest =
    uTerrainForest * (0.7 + 0.56 * terrainMeso) * (0.86 + 0.28 * terrainSpeckle);
  vec3 terrainDirtColor =
    uTerrainDirt * (0.85 + 0.30 * terrainMeso) * (0.78 + 0.44 * terrainMicro);
  // Fine, mip-filtered aggregate on compacted saibro, with scattered pale chips.
  vec2 grit = texture2D(uTerrainDetail,vTerrainWorld.xz*.64).gb;
  terrainDirtColor *= (0.69 + .62 * grit.y) * (.8 + .4 * terrainSpeckle);
  terrainDirtColor += vec3(.16,.145,.12)*smoothstep(.72,.92,grit.x);

  vec3 terrainAlbedo =
    terrainAsphalt * terrainWeights.x +
    terrainCalcada * terrainWeights.y +
    terrainGrass * terrainWeights.z +
    terrainForest * terrainWeights.w +
    terrainDirtColor * terrainDirt;
  terrainAlbedo *= 0.9 + 0.2 * terrainMacro;
  diffuseColor.rgb = terrainAlbedo;
`;

const SPLAT_ROUGHNESS = `
  float terrainRoughness =
    0.82 * terrainWeights.x +
    0.72 * terrainWeights.y +
    0.94 * terrainWeights.z +
    0.97 * terrainWeights.w +
    0.9 * terrainDirt;
  float roughnessFactor = clamp(terrainRoughness + uTerrainGrain * 0.04, 0.0, 1.0);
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
    shader.uniforms.uTerrainDetail = { value: detailTexture };
    shader.uniforms.uTerrainAsphalt = { value: colors.asphalt };
    shader.uniforms.uTerrainCalcada = { value: colors.calcada };
    shader.uniforms.uTerrainGrass = { value: colors.grass };
    shader.uniforms.uTerrainForest = { value: colors.forest };
    shader.uniforms.uTerrainDirt = { value: colors.dirt };
    shader.uniforms.uTerrainGrain = { value: 1 };

    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>${SPLAT_VERTEX_HEAD}`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>${SPLAT_VERTEX_MAIN}`);

    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>${SPLAT_FRAGMENT_HEAD}`)
      .replace("#include <color_fragment>", `#include <color_fragment>${SPLAT_ALBEDO}`)
      .replace("#include <roughnessmap_fragment>", SPLAT_ROUGHNESS);
  };
  material.customProgramCacheKey = () => "lisboa-terrain-splat-v2";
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
