import {
  BufferAttribute,
  Color,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  MeshStandardMaterial,
  RedFormat,
  type BufferGeometry,
} from "three";
import type { GeoArea } from "../contracts";
import { footprintCentroid, type BuildingPaint } from "../world/buildings";
import { districtAt } from "../world/districts";

const surveyedColour = new Color();

/** Parse one OSM colour value (`#rrggbb`, `#rgb` or a CSS keyword) into linear RGB. */
export function parseOsmColour(value: string | undefined): [number, number, number] | undefined {
  const first = value?.split(";")[0]?.trim().toLowerCase();
  if (!first) return undefined;
  if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/.test(first)) surveyedColour.setStyle(first);
  else if (first in Color.NAMES) surveyedColour.setColorName(first);
  else return undefined;
  // Mappers often pick a saturated swatch for a painted plaster wall. Pull it
  // toward its own luminance and keep it inside a plausible plaster range.
  const { r, g, b } = surveyedColour;
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const softened = [r, g, b].map((channel) => channel + (luminance - channel) * 0.3);
  const target = Math.min(0.78, Math.max(0.12, luminance));
  const scale = luminance > 0.0001 ? target / luminance : 1;
  return softened.map((channel) => Math.min(1, Math.max(0, channel * scale))) as [
    number,
    number,
    number,
  ];
}

/** Surveyed facade and roof colours from `building:colour` and `roof:colour`. */
export function surveyedBuildingPaint(area: GeoArea): BuildingPaint | undefined {
  const wall = parseOsmColour(area.tags["building:colour"]);
  const roof = parseOsmColour(area.tags["roof:colour"]);
  return wall || roof ? { ...(wall ? { wall } : {}), ...(roof ? { roof } : {}) } : undefined;
}

export function buildingDistrictStyle(area: GeoArea) {
  const { tiles, whitewash } = districtAt(footprintCentroid(area.footprint));
  return [tiles, whitewash] as const;
}

const TILE_SIZE = 32;
const ATLAS_SLOT = 36;

/** Four original azulejo motifs with repeated edge texels for filtered sampling. */
function createAzulejoAtlas() {
  const width = ATLAS_SLOT * 4;
  const data = new Uint8Array(width * ATLAS_SLOT);
  const smooth = (lo: number, hi: number, position: number) => {
    const t = Math.min(1, Math.max(0, (position - lo) / (hi - lo)));
    return t * t * (3 - 2 * t);
  };
  for (let row = 0; row < ATLAS_SLOT; row++) {
    const v = Math.abs((((row + TILE_SIZE - 2) % TILE_SIZE) + 0.5) / TILE_SIZE - 0.5);
    for (let column = 0; column < ATLAS_SLOT; column++) {
      const u = Math.abs((((column + TILE_SIZE - 2) % TILE_SIZE) + 0.5) / TILE_SIZE - 0.5);
      const diamond = 1 - smooth(0.2, 0.44, u + v);
      const ring = 1 - smooth(0.03, 0.09, Math.abs(Math.hypot(u, v) - 0.3));
      const crossing = 1 - smooth(0.05, 0.12, Math.min(u, v));
      const index = row * width + column;
      data[index] = Math.round(diamond * 255);
      data[index + ATLAS_SLOT] = Math.round(ring * 255);
      data[index + ATLAS_SLOT * 2] = Math.round(crossing * 255);
      data[index + ATLAS_SLOT * 3] = Math.round(Math.max(diamond, crossing * 0.6) * 255);
    }
  }
  const texture = new DataTexture(data, width, ATLAS_SLOT, RedFormat);
  texture.name = "lisbon-azulejo-atlas";
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

/** Derive facade coordinates from each extruded wall face instead of world elevation. */
export function addLisbonFacadeCoordinates(geometry: BufferGeometry) {
  const positions = geometry.getAttribute("position");
  const normals = geometry.getAttribute("normal");
  const gables = geometry.getAttribute("buildingGable");
  const indices = geometry.getIndex();
  const facade = new Float32Array(positions.count * 4);
  let wallTriangles = 0;

  if (indices && normals) {
    for (let offset = 0; offset < indices.count; offset += 3) {
      const a = indices.getX(offset);
      const b = indices.getX(offset + 1);
      const c = indices.getX(offset + 2);
      if (gables?.getX(a) === 1) {
        facade[a * 4 + 2] = facade[b * 4 + 2] = facade[c * 4 + 2] = -1;
        continue;
      }
      if (normals.getY(a) !== 0 || normals.getY(b) !== 0 || normals.getY(c) !== 0) continue;
      const ax = positions.getX(a);
      const az = positions.getZ(a);
      const dx = -normals.getZ(a);
      const dz = normals.getX(a);
      const ub = (positions.getX(b) - ax) * dx + (positions.getZ(b) - az) * dz;
      const uc = (positions.getX(c) - ax) * dx + (positions.getZ(c) - az) * dz;
      const ay = positions.getY(a);
      const by = positions.getY(b);
      const cy = positions.getY(c);
      const start = Math.min(0, ub, uc);
      const base = Math.min(ay, by, cy);
      const width = Math.max(0, ub, uc) - start;
      const height = Math.max(ay, by, cy) - base;
      if (width <= 0.0001 || height <= 0.0001) continue;
      facade.set([0 - start, ay - base, width, height], a * 4);
      facade.set([ub - start, by - base, width, height], b * 4);
      facade.set([uc - start, cy - base, width, height], c * 4);
      wallTriangles++;
    }
  }
  geometry.setAttribute("lisbonFacade", new BufferAttribute(facade, 4));
  if (!geometry.getAttribute("buildingPaint")) {
    geometry.setAttribute("buildingPaint", new BufferAttribute(new Uint8Array(positions.count), 1));
  }
  if (!geometry.getAttribute("lisbonDistrictStyle")) {
    geometry.setAttribute(
      "lisbonDistrictStyle",
      new BufferAttribute(new Uint8Array(positions.count * 2), 2, true),
    );
  }
  return wallTriangles;
}

const facadeHelpers = /* glsl */ `
  varying vec3 vMasonryPosition;
  varying vec2 vMasonryAlong;
  varying vec4 vLisbonFacade;
  varying float vLisbonPaint;
  varying vec2 vLisbonDistrict;
  uniform float lisbonWindowsAtNight;
  uniform sampler2D lisbonAzulejos;

  vec3 lisbonLinear(vec3 c) { return pow(c, vec3(2.2)); }

  // Authored plaster swatches (sRGB), weighted toward lime white and Pombaline ochre.
  vec3 lisbonPlaster(float t) {
    if (t < 0.22) return lisbonLinear(vec3(0.93, 0.91, 0.86));
    if (t < 0.40) return lisbonLinear(vec3(0.91, 0.74, 0.40));
    if (t < 0.53) return lisbonLinear(vec3(0.89, 0.64, 0.57));
    if (t < 0.61) return lisbonLinear(vec3(0.67, 0.78, 0.85));
    if (t < 0.65) return lisbonLinear(vec3(0.70, 0.81, 0.71));
    if (t < 0.71) return lisbonLinear(vec3(0.80, 0.82, 0.80));
    if (t < 0.80) return lisbonLinear(vec3(0.80, 0.50, 0.36));
    if (t < 0.91) return lisbonLinear(vec3(0.95, 0.87, 0.68));
    return lisbonLinear(vec3(0.83, 0.81, 0.77));
  }

  float lisbonHash(vec2 p) {
    vec3 hash = fract(vec3(p.xyx) * 0.1031);
    hash += dot(hash, hash.yzx + 33.33);
    return fract((hash.x + hash.y) * hash.z);
  }

  float lisbonBox(vec2 p, vec2 extent, vec2 feather) {
    vec2 mask = 1.0 - smoothstep(extent - feather, extent + feather, abs(p));
    return mask.x * mask.y;
  }
`;

const facadeColor = /* glsl */ `
  float lisbonWarmWindow = 0.0;
  float lisbonTint = fract(diffuseColor.r * 27.9);
  bool lisbonWallPainted = mod(vLisbonPaint + 0.5, 2.0) >= 1.0;
  bool lisbonRoofPainted = vLisbonPaint > 1.5;
  vec3 plaster = lisbonWallPainted
    ? diffuseColor.rgb
    : lisbonPlaster(lisbonTint) * (0.93 + 0.09 * fract(lisbonTint * 7.31));
  // District character: whitewash in Alfama and Belém, Pombaline colour in the Baixa.
  if (!lisbonWallPainted)
    plaster = mix(plaster, lisbonLinear(vec3(0.94, 0.93, 0.89)),
      vLisbonDistrict.y * step(fract(lisbonTint * 5.17), 0.75));
  vec3 masonry = vMasonryPosition;
  if (vLisbonFacade.z < 0.0) {
    diffuseColor.rgb = plaster;
  } else if (vLisbonFacade.z == 0.0) {
    vec2 tile = masonry.xz * vec2(3.2, 2.4);
    tile.x += mod(floor(tile.y), 2.0) * 0.5;
    float tileDetail = 1.0 - smoothstep(0.20, 0.65, max(fwidth(tile.x), fwidth(tile.y)));
    float grooves = smoothstep(0.00, 0.19, abs(fract(tile.x) - 0.5));
    float edges = smoothstep(0.02, 0.14, fract(tile.y));
    vec3 clay = lisbonRoofPainted
      ? diffuseColor.rgb
      : mix(vec3(0.29, 0.079, 0.035), vec3(0.50, 0.185, 0.081), lisbonTint);
    diffuseColor.rgb = clay * mix(1.0, 0.80 + 0.20 * grooves * edges, tileDetail);
  } else {
    vec2 wall = vLisbonFacade.xy;
    vec2 dimensions = vLisbonFacade.zw;
    float bays = clamp(floor(dimensions.x / 2.45 + 0.5), 1.0, 32.0);
    float groundHeight = min(3.9, dimensions.y * 0.59);
    float upperHeight = dimensions.y - groundHeight;
    float upperFloors = max(1.0, floor(upperHeight / 3.15 + 0.42));
    bool street = wall.y < groundHeight;
    float row = street ? wall.y / groundHeight : (wall.y - groundHeight) * upperFloors / upperHeight;
    vec2 grid = vec2(wall.x * bays / dimensions.x, row);
    vec2 feather = clamp(fwidth(grid), vec2(0.006), vec2(0.22));
    vec2 cell = fract(grid) - vec2(0.5, 0.53);
    float detail = 1.0 - smoothstep(0.12, 0.36, max(feather.x, feather.y));
    float windowRoom = smoothstep(0.95, 1.55, dimensions.x) * smoothstep(1.4, 2.55, dimensions.y);
    float trim = lisbonBox(cell, vec2(0.290, 0.333), feather) * detail * windowRoom;
    float glass = lisbonBox(cell, vec2(0.218, 0.271), feather) * detail * windowRoom;
    float bars = max(1.0 - smoothstep(0.014, 0.025 + feather.x, abs(cell.x)),
      1.0 - smoothstep(0.013, 0.025 + feather.y, abs(cell.y + 0.04)));
    float bands = 1.0 - smoothstep(0.045, 0.09 + fwidth(wall.y), abs(wall.y - groundHeight));
    float sill = lisbonBox(cell + vec2(0., 0.342), vec2(0.313, 0.036), feather) * detail * windowRoom;
    float cornice = smoothstep(dimensions.y - 0.40, dimensions.y - 0.13, wall.y);
    float plinth = 1.0 - smoothstep(0.32, 0.56, wall.y);
    // Azulejo cladding, more common in the old hill bairros (see districts.ts).
    float tiledWall = lisbonWallPainted ? 0.0 : step(fract(lisbonTint * 41.3), vLisbonDistrict.x) * detail;
    // Rain staining under cornices and sills, and grime near the pavement.
    float streak = lisbonHash(vec2(floor(wall.x * 1.7), floor(lisbonTint * 97.0)));
    float stain = smoothstep(0.55, 1.0, streak) * smoothstep(dimensions.y * 0.35, dimensions.y, wall.y);
    plaster *= (1.0 - 0.10 * stain) * mix(0.84, 1.0, smoothstep(0.2, 2.6, wall.y));
    float glazeDetail = 1.0 - smoothstep(0.07, 0.24, max(fwidth(wall.x), fwidth(wall.y)));
    vec2 tileScale = vec2(32.0 * 6.5) / vec2(144.0, 36.0);
    vec2 tileDx = dFdx(wall) * tileScale;
    vec2 tileDy = dFdy(wall) * tileScale;
    if (tiledWall > 0.0) {
      float pattern = fract(lisbonTint * 17.9);
      float slot = step(0.45, pattern) + step(0.70, pattern) + step(0.85, pattern);
      vec2 tileUV = (fract(wall * 6.5) * 32.0 + vec2(2.0 + slot * 36.0, 2.0)) / vec2(144.0, 36.0);
      float motif = textureGrad(lisbonAzulejos, tileUV, tileDx, tileDy).r * glazeDetail;
      vec3 ink = pattern < 0.45 ? vec3(0.18, 0.38, 0.63)
        : pattern < 0.7 ? vec3(0.16, 0.40, 0.29)
        : pattern < 0.85 ? vec3(0.64, 0.46, 0.12)
        : vec3(0.12, 0.25, 0.52);
      plaster = mix(plaster, mix(vec3(0.80, 0.82, 0.80), ink, motif), tiledWall);
    }
    vec3 stone = vec3(0.85, 0.80, 0.68);
    vec3 facade = mix(plaster, stone, max(max(bands, sill), max(trim, cornice)));
    facade = mix(facade, vec3(0.41, 0.43, 0.39), plinth);
    if (street) {
      float lintel = lisbonBox(cell - vec2(0.0, 0.30), vec2(0.38, 0.045), feather);
      facade = mix(facade, vec3(0.19, 0.33, 0.27), lintel * detail * windowRoom * step(0.35, lisbonTint));
    } else {
      float rail = lisbonBox(cell + vec2(0., 0.220), vec2(0.285, 0.093), feather);
      float iron = 1.0 - smoothstep(0.06, 0.14 + feather.x * 4.0, abs(fract(cell.x * 11.0) - 0.5));
      float trimRail = 1.0 - smoothstep(0.01, 0.025 + feather.y, abs(cell.y + 0.137));
      facade = mix(facade, vec3(0.062, 0.079, 0.069), rail * max(iron, trimRail) * detail * windowRoom);
      glass *= 1.0 - rail * max(iron, trimRail);
    }
    float glazing = glass * (1.0 - bars * 0.88);
    vec2 bayCentre = masonry.xz - vMasonryAlong * (cell.x * dimensions.x / bays);
    float household = lisbonHash(floor(bayCentre * 0.13) + floor(grid) * vec2(3.3, 5.1));
    vec3 reflection = mix(vec3(0.055, 0.074, 0.082), vec3(0.18, 0.23, 0.25), smoothstep(-0.27, 0.27, cell.y));
    float curtain = step(0.73, household) * smoothstep(0.03, 0.20, abs(cell.x)) * detail;
    reflection = mix(reflection, vec3(0.42, 0.36, 0.29), curtain * 0.74);
    float glassReveal = trim * (1.0 - glass) * smoothstep(-0.24, 0.26, cell.y) * 0.27;
    diffuseColor.rgb = mix(facade * (1.0 - glassReveal), reflection, glazing);
    lisbonWarmWindow = glazing * step(0.56, household) * lisbonWindowsAtNight;
  }
`;

export function createLisbonBuildingMaterial() {
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.87 });
  const azulejos = createAzulejoAtlas();
  const night = { value: 0 };
  material.name = "lisbon:painted-masonry";
  material.onBeforeCompile = (shader) => {
    shader.uniforms.lisbonWindowsAtNight = night;
    shader.uniforms.lisbonAzulejos = { value: azulejos };
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        attribute vec4 lisbonFacade;
        attribute float buildingPaint;
        attribute vec2 lisbonDistrictStyle;
        varying float vLisbonPaint;
        varying vec3 vMasonryPosition;
        varying vec2 vMasonryAlong;
        varying vec4 vLisbonFacade;
        varying vec2 vLisbonDistrict;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vMasonryPosition = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vMasonryAlong = vec2(-normal.z, normal.x);
        vLisbonFacade = lisbonFacade;
        vLisbonPaint = buildingPaint;
        vLisbonDistrict = lisbonDistrictStyle;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${facadeHelpers}`)
      .replace("#include <color_fragment>", `#include <color_fragment>\n${facadeColor}`)
      .replace(
        "#include <emissivemap_fragment>",
        "#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1.10, 0.56, 0.21) * lisbonWarmWindow;",
      );
  };
  material.addEventListener("dispose", () => azulejos.dispose());
  return { material, night };
}
