import { streetUniforms, STREET_SURFACES } from "../street-surfaces";
import { enableSoftwareVertexLighting } from "../env/software-lighting";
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
  readonly pracaPaving?: boolean;
  /** Software renderers blend the palette with one detail sample instead of the street shader. */
  readonly software?: boolean;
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

export const AUGUSTA_INLAY = `
float augustaInlay(vec2 point) {
  // Basalt diamonds and twin edging along Rua Augusta. Quantise the
  // motif to the limestone setts to preserve the hand-laid edge.
  vec2 rua=mat2(.957,-.29,-.29,-.957)*(point+vec2(28.125,91.699));
  float promenade=step(9.,rua.y)*(1.-step(138.,rua.y))*(1.-smoothstep(5.5,6.15,abs(rua.x)));
  vec2 laid=floor(rua*9.+.5)/9.;
  float diamond=abs(laid.x)+abs(mod(laid.y+2.6,5.2)-2.6);
  float inset=min(abs(diamond-1.42),min(abs(abs(laid.x)-2.24),abs(abs(laid.x)-2.67)));
  float mosaic=1.-smoothstep(.10,.16+fwidth(rua.x),inset);
  mosaic=max(mosaic,1.-smoothstep(.43,.50,diamond));
  return .84*promenade*mosaic*(1.-smoothstep(.12,.45,fwidth(rua.y)));
}
`;

const SPLAT_FRAGMENT_HEAD = `
${AUGUSTA_INLAY}
${STREET_SURFACES}
varying vec4 vTerrainSplat;
varying vec3 vTerrainWorld;
uniform sampler2D uTerrainDetail;
uniform vec3 uTerrainAsphalt;
uniform vec3 uTerrainCalcada;
uniform vec3 uTerrainGrass;
uniform vec3 uTerrainForest;
uniform vec3 uTerrainDirt;
uniform float uTerrainGrain;
uniform float uPraca;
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
  // Staggered limestone, with paired basalt borders in the central square.
  vec2 pavement = mat2(.991,-.134,.134,.991)*vTerrainWorld.xz;
  vec2 terrainSett=pavement*vec2(6.6,7.8);
  float footprint=max(fwidth(terrainSett.x),fwidth(terrainSett.y));
  terrainSett.x+=mod(floor(terrainSett.y),2.)*.5;
  terrainSett+=.12*vec2(terrainMeso,terrainMicro);
  float nearSquare=uPraca*(1.-smoothstep(67.,79.,max(abs(pavement.x),abs(pavement.y-10.))));
  vec2 border=abs(fract(pavement/12.)-.5)*12.;
  // Area coverage per axis: a line thinner than a pixel fades to its average
  // instead of breaking into dark specks across the square.
  vec2 span=max(fwidth(pavement),vec2(.025));
  vec2 lines=clamp(.5+(.11-abs(border-.24))/span,0.,1.)*min(vec2(1.),.22/span);
  float basalt=max(lines.x,lines.y);
  terrainCalcada=mix(terrainCalcada,vec3(.078,.087,.089),basalt*nearSquare*.87);
  vec2 terrainSettCell = floor(terrainSett);
  float terrainSettShade = fract(sin(dot(terrainSettCell, vec2(127.1, 311.7))) * 43758.5453);
  vec2 terrainSettLocal = abs(fract(terrainSett) - 0.5);
  float terrainSettJoint = smoothstep(0.37, 0.5, max(terrainSettLocal.x, terrainSettLocal.y));
  float terrainSettDetail =
    1.0 - smoothstep(0.24, 0.8, footprint);
  terrainCalcada *= mix(
    1.0,
    (0.78 + 0.28 * terrainSettShade) * (1.0 - 0.44 * terrainSettJoint),
    terrainSettDetail*(1.-stoneReady)
  );
  terrainCalcada *= stoneTone(vTerrainWorld.xz);
  terrainAsphalt *= roadTone(vTerrainWorld.xz);
  // Lawn: dry and lush drifts, clumps, then blades that fade before they alias.
  float lawnDrift = texture2D(uTerrainDetail, vTerrainWorld.zx * 0.0083 + 0.37).r;
  float lawnClump = texture2D(uTerrainDetail, vTerrainWorld.xz * 0.61).g;
  vec2 bladePoint = vTerrainWorld.xz * vec2(2.9, 2.3);
  float bladeFade = 1.0 - smoothstep(0.04, 0.22, max(fwidth(bladePoint.x), fwidth(bladePoint.y)));
  float blades = mix(0.5, texture2D(uTerrainDetail, bladePoint).b, bladeFade);
  float lawnDry = smoothstep(0.42, 0.68, 0.62 * lawnDrift + 0.38 * terrainMeso);
  vec3 terrainGrass =
    mix(uTerrainGrass * vec3(0.72, 0.86, 0.74), uTerrainGrass * vec3(1.32, 1.05, 0.86), lawnDry) *
    (0.66 + 0.62 * lawnClump) * (0.58 + 0.84 * blades);
  vec3 terrainForest =
    uTerrainForest * (0.7 + 0.56 * terrainMeso) * (0.86 + 0.28 * terrainSpeckle);
  vec3 terrainDirtColor =
    uTerrainDirt * (0.76 + 0.46 * terrainMeso) * (0.9 + 0.2 * terrainMicro);

  vec3 terrainAlbedo =
    terrainAsphalt * terrainWeights.x +
    terrainCalcada * terrainWeights.y +
    terrainGrass * terrainWeights.z +
    terrainForest * terrainWeights.w +
    terrainDirtColor * terrainDirt;
  // Small gravel polygons inside the mapped square otherwise wipe out
  // the continuous limestone and basalt treatment at tile boundaries.
  terrainAlbedo=mix(terrainAlbedo,terrainCalcada,nearSquare);
  terrainAlbedo*=1.-uPraca*augustaInlay(vTerrainWorld.xz);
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

const SOFTWARE_SPLAT_VERTEX_HEAD = `
attribute vec4 aSplat;
uniform vec3 uTerrainAsphalt;
uniform vec3 uTerrainCalcada;
uniform vec3 uTerrainGrass;
uniform vec3 uTerrainForest;
uniform vec3 uTerrainDirt;
varying vec3 terrainAlbedo;
varying vec3 vTerrainWorld;
`;

const SOFTWARE_SPLAT_VERTEX_MAIN = `
  vec4 terrainWeights = max(aSplat, vec4(0.0));
  float terrainDirt = clamp(1.0 - dot(terrainWeights, vec4(1.0)), 0.0, 1.0);
  float terrainTotal = max(
    terrainWeights.x + terrainWeights.y + terrainWeights.z + terrainWeights.w + terrainDirt,
    0.0001
  );
  terrainWeights /= terrainTotal;
  terrainDirt /= terrainTotal;
  terrainAlbedo =
    uTerrainAsphalt * terrainWeights.x +
    uTerrainCalcada * terrainWeights.y +
    uTerrainGrass * terrainWeights.z +
    uTerrainForest * terrainWeights.w +
    uTerrainDirt * terrainDirt;
  vTerrainWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
`;

const SOFTWARE_SPLAT_FRAGMENT_HEAD = `
varying vec3 terrainAlbedo;
varying vec3 vTerrainWorld;
uniform sampler2D uTerrainDetail;
`;

const SOFTWARE_SPLAT_ALBEDO = `
  float terrainDetail = texture2D(uTerrainDetail, vTerrainWorld.xz * 0.19).r;
  diffuseColor.rgb = terrainAlbedo * (0.82 + 0.36 * terrainDetail);
`;

/**
 * MeshStandardMaterial variant that blends the five terrain surfaces from the
 * per-vertex `aSplat` attribute and a world-space procedural detail texture.
 */
export function createTerrainSplatMaterial(
  options: TerrainSplatMaterialOptions = {},
): THREE.MeshLambertMaterial | THREE.MeshStandardMaterial {
  const palette = { ...DEFAULT_TERRAIN_PALETTE, ...options.palette };
  const ownsTexture = !options.detailTexture;
  const detailTexture = options.detailTexture ?? createTerrainDetailTexture();
  const software = options.software === true;

  const material = software
    ? new THREE.MeshLambertMaterial({
        color: 0xffffff,
        vertexColors: false,
        side: THREE.FrontSide,
        // Roads lie centimetres above the ground. Seen at a shallow angle that gap
        // is smaller than one pixel's change in depth, and the ground breaks through.
        polygonOffset: true,
        polygonOffsetFactor: 2,
        polygonOffsetUnits: 2,
      })
    : new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.9,
        metalness: 0,
        vertexColors: false,
        side: THREE.FrontSide,
        // Roads lie centimetres above the ground. Seen at a shallow angle that gap
        // is smaller than one pixel's change in depth, and the ground breaks through.
        polygonOffset: true,
        polygonOffsetFactor: 2,
        polygonOffsetUnits: 2,
      });
  material.name = software ? "terrain-splat-software" : "terrain-splat";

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

    if (software) {
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", `#include <common>${SOFTWARE_SPLAT_VERTEX_HEAD}`)
        .replace("#include <begin_vertex>", `#include <begin_vertex>${SOFTWARE_SPLAT_VERTEX_MAIN}`);
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", `#include <common>${SOFTWARE_SPLAT_FRAGMENT_HEAD}`)
        .replace("#include <color_fragment>", `#include <color_fragment>${SOFTWARE_SPLAT_ALBEDO}`);
      return;
    }

    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>${SPLAT_VERTEX_HEAD}`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>${SPLAT_VERTEX_MAIN}`);

    Object.assign(shader.uniforms, streetUniforms());
    shader.uniforms.uPraca = { value: options.pracaPaving ? 1 : 0 };
    shader.uniforms.uTerrainGrain = { value: 1 };

    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>${SPLAT_FRAGMENT_HEAD}`)
      .replace("#include <color_fragment>", `#include <color_fragment>${SPLAT_ALBEDO}`)
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
      normal=streetNormal(normal,vTerrainWorld.xz,mix(terrainWeights.y,1.,nearSquare),terrainWeights.x*(1.-nearSquare));`,
      )
      .replace("#include <roughnessmap_fragment>", SPLAT_ROUGHNESS);
  };
  material.customProgramCacheKey = () =>
    software ? "lisboa-terrain-splat-software-v1" : "lisboa-terrain-splat-v4";
  material.userData.terrainSplat = { detailTexture, ownsTexture };
  if (software) enableSoftwareVertexLighting(material);
  return material;
}

/** Dispose a material created by `createTerrainSplatMaterial` and its texture. */
export function disposeTerrainSplatMaterial(material: THREE.Material): void {
  const info = material.userData.terrainSplat as
    { detailTexture: THREE.Texture; ownsTexture: boolean } | undefined;
  if (info?.ownsTexture) info.detailTexture.dispose();
  material.dispose();
}
