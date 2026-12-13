import {
  BufferAttribute,
  type BufferGeometry,
  Color,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  MeshLambertMaterial,
  MeshStandardMaterial,
  RedFormat,
  type Texture,
  Vector3,
} from "three";
import type { GeoArea } from "../contracts";
import { footprintCentroid, type BuildingPaint } from "../world/buildings";
import { districtAt } from "../world/districts";
import { SURFACE_RELIEF_GLSL } from "../world/terrain/material";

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
  const bare = geometry.getAttribute("buildingBare");
  const indices = geometry.getIndex();
  const facade = new Float32Array(positions.count * 4);
  let wallTriangles = 0;

  if (indices && normals) {
    for (let offset = 0; offset < indices.count; offset += 3) {
      const a = indices.getX(offset);
      const b = indices.getX(offset + 1);
      const c = indices.getX(offset + 2);
      if (gables?.getX(a) === 1 || bare?.getX(a) === 1) {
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

// Keep the stonework in register with the openings painted by the wall shader.
export const FACADE_LAYOUT = {
  bayWidth: 2.45,
  maxGroundHeight: 3.9,
  groundShare: 0.59,
  floorHeight: 3.15,
  sillHeight: 0.17,
  balcony: { minHeight: 6.2, maxHeight: 26.0, maxWidth: 56.0, minBay: 1.65, fade: 50.0 },
} as const;

const facadeHelpers = /* glsl */ `
  varying vec3 vMasonryPosition;
  varying vec2 vMasonryAlong;
  varying vec4 vLisbonFacade;
  varying float vLisbonPaint;
  varying vec2 vLisbonDistrict;
  varying vec2 vLisbonRoofSlope;
  uniform float lisbonWindowsAtNight;
  uniform vec3 lisbonSunDirection;
  uniform float lisbonGeometricBalconies;
  uniform sampler2D lisbonAzulejos;
  uniform sampler2D lisbonMasonry;

  vec3 lisbonLinear(vec3 c) { return pow(c, vec3(2.2)); }

  // Authored plaster swatches (sRGB), weighted toward lime white and Pombaline ochre.
  vec3 lisbonPlaster(float t) {
    if (t < 0.22) return lisbonLinear(vec3(0.93, 0.91, 0.86));
    if (t < 0.40) return lisbonLinear(vec3(0.88, 0.69, 0.43));
    if (t < 0.53) return lisbonLinear(vec3(0.85, 0.65, 0.59));
    if (t < 0.61) return lisbonLinear(vec3(0.61, 0.72, 0.78));
    if (t < 0.65) return lisbonLinear(vec3(0.64, 0.73, 0.65));
    if (t < 0.71) return lisbonLinear(vec3(0.80, 0.82, 0.80));
    if (t < 0.80) return lisbonLinear(vec3(0.73, 0.48, 0.38));
    if (t < 0.91) return lisbonLinear(vec3(0.91, 0.82, 0.64));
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
  float lisbonGloss = 0.0;
  float lisbonRelief = 0.0;
  float lisbonTint = fract(diffuseColor.r * 27.9);
  bool lisbonWallPainted = mod(vLisbonPaint + 0.5, 2.0) >= 1.0;
  bool lisbonRoofPainted = vLisbonPaint > 1.5;
  vec3 plaster = lisbonWallPainted
    ? diffuseColor.rgb
    : lisbonPlaster(lisbonTint) * (0.90 + 0.1 * fract(lisbonTint * 7.31));
  if (!lisbonWallPainted)
    plaster = mix(plaster, lisbonLinear(vec3(0.94, 0.93, 0.89)),
      vLisbonDistrict.y * step(fract(lisbonTint * 5.17), 0.75));

  vec3 masonry = vMasonryPosition;
  if (vLisbonFacade.z == 0.0) {
    float pitch = length(vLisbonRoofSlope);
    vec2 downhill = pitch > 0.001 ? vLisbonRoofSlope / pitch : vec2(0.0, 1.0);
    vec2 across = vec2(downhill.y, -downhill.x);
    vec2 roofUV = vec2(dot(masonry.xz, across), dot(masonry.xz, downhill));
    vec2 weather = texture2D(lisbonMasonry, roofUV * 0.34).rg;
    // Curved overlapping Portuguese barrel tiles follow the actual fall line.
    vec2 courses = roofUV * vec2(4.7, 3.2);
    float tileDetail = 1.0 - smoothstep(0.12, 0.62, max(fwidth(courses.x), fwidth(courses.y)));
    float roll = abs(fract(courses.x) - 0.5) * 2.0;
    float barrel = 1.0 - smoothstep(0.21, 0.99, roll);
    float overlap = smoothstep(0.01, 0.17, fract(courses.y));
    float height = barrel * (0.59 + 0.41 * overlap);
    float shade = lisbonHash(floor(courses));
    float tiles = smoothstep(0.01, 0.17, pitch);
    vec3 clay = mix(vec3(0.24, 0.066, 0.037), vec3(0.44, 0.147, 0.079), lisbonTint);
    float roofPatch = texture2D(lisbonMasonry, roofUV * 0.055).g;
    float gravel = texture2D(lisbonMasonry, roofUV * 5.4).b;
    vec2 slab = 0.5 - abs(fract(roofUV / vec2(3.6, 2.8)) - 0.5);
    float seam = (1.0 - smoothstep(0.010, 0.032, min(slab.x, slab.y))) * (1.0 - tiles);
    vec3 flatRoof = mix(vec3(0.135, 0.125, 0.108), vec3(0.29, 0.265, 0.225), lisbonTint);
    float membrane = texture2D(lisbonMasonry, roofUV * vec2(0.11, 0.083) + vec2(0.19, 0.41)).r;
    float bitumen = smoothstep(0.56, 0.80, membrane) * (1.0 - tiles);
    float roofStain = texture2D(lisbonMasonry, roofUV * vec2(0.047, 0.061) + vec2(0.53, 0.17)).g;
    flatRoof = mix(flatRoof, vec3(0.065, 0.061, 0.054), bitumen * 0.58);
    flatRoof *= (0.66 + 0.45 * roofPatch) * (0.76 + 0.48 * gravel) * (1.0 - seam * 0.30);
    flatRoof *= 1.0 - 0.24 * smoothstep(0.55, 0.86, roofStain) * (1.0 - tiles);
    vec3 roof = lisbonRoofPainted ? diffuseColor.rgb : mix(flatRoof, clay, tiles);
    float fired = 0.73 + 0.23 * height + 0.16 * shade;
    diffuseColor.rgb = roof * (0.70 + 0.52 * weather.x) * mix(1.0, fired, tiles * tileDetail);
    lisbonRelief = (weather.y - 0.5) * 0.010 + height * tiles * tileDetail * 0.026;
  } else {
    vec2 wall = vLisbonFacade.z < 0.0
      ? masonry.yx + vec2(masonry.z, 0.0) : vLisbonFacade.xy;
    vec3 grain = texture2D(lisbonMasonry, wall * vec2(0.32, 0.22)).rgb;
    float pores = texture2D(lisbonMasonry, wall * 3.8).b;
    float plasterPatch = texture2D(lisbonMasonry, wall * vec2(0.035, 0.025)).r;
    float damp = 1.0 - 0.16 * (1.0 - smoothstep(0.2, 2.7, wall.y)) * smoothstep(0.35, 0.75, grain.g);
    plaster *= (0.69 + 0.41 * grain.r + 0.20 * grain.g) * (0.91 + 0.18 * pores);
    plaster *= (0.86 + 0.24 * plasterPatch) * damp;
    lisbonRelief = 0.0025 * grain.b + 0.0011 * pores;
    diffuseColor.rgb = plaster;
    if (vLisbonFacade.z > 0.0) {
      vec2 dimensions = vLisbonFacade.zw;
      float bays = clamp(floor(dimensions.x / ${FACADE_LAYOUT.bayWidth.toFixed(2)} + 0.5), 1.0, 32.0);
      float groundHeight = min(${FACADE_LAYOUT.maxGroundHeight.toFixed(2)}, dimensions.y * ${FACADE_LAYOUT.groundShare.toFixed(2)});
      float upperHeight = dimensions.y - groundHeight;
      float upperFloors = max(1.0, floor(upperHeight / ${FACADE_LAYOUT.floorHeight.toFixed(2)} + 0.42));
      bool street = wall.y < groundHeight;
      float storey = street ? groundHeight : upperHeight / upperFloors;
      float row = street ? wall.y / groundHeight : (wall.y - groundHeight) / storey;
      vec2 grid = vec2(wall.x * bays / dimensions.x, row);
      vec2 feather = clamp(fwidth(grid), vec2(0.004), vec2(0.22));
      float detail = 1.0 - smoothstep(0.11, 0.33, max(feather.x, feather.y));
      float windowRoom = detail * smoothstep(0.95, 1.65, dimensions.x)
        * smoothstep(1.4, 3.0, dimensions.y);
      vec2 cell = fract(grid) - vec2(0.5, 0.53);
      vec2 bayCentre = masonry.xz - vMasonryAlong * (cell.x * dimensions.x / bays);
      vec2 rowId = vec2(floor(grid.x), floor(row) + (street ? 0.0 : 1.0));
      float household = lisbonHash(floor(bayCentre) * 0.23 + rowId * vec2(3.3, 5.1));
      float architecture = fract(lisbonTint * 17.9);
      bool door = street && (rowId.x == floor(bays * 0.5) || architecture > 0.75);
      bool arch = door && architecture > 0.44;
      bool tall = !street && floor(row) < 1.0;
      bool shuttered = !street && architecture > 0.53 && dimensions.x / bays > 1.78;
      // Upper floors alternate short sash windows and full-height doors. Keep
      // the lowest balcony row aligned with the actual ironwork.
      if (!street && !tall && architecture<0.44) cell.y+=0.041;
      cell.y += door ? 0.17 : 0.0;
      vec2 opening = vec2(door ? 0.24 : 0.20 + architecture * 0.045, door ? 0.31 : (tall ? 0.31 : 0.263));
      vec2 lintelCell = cell;
      if (arch) lintelCell.y += pow(abs(cell.x) / 0.31, 2.0) * max(0.0, cell.y) * 0.43;
      float trim = lisbonBox(lintelCell, opening + vec2(0.055, 0.048), feather) * windowRoom;
      float cavity = lisbonBox(lintelCell, opening, feather) * windowRoom;
      vec3 eye = normalize(cameraPosition - masonry);
      float facing = max(0.19, dot(eye.xz, vec2(vMasonryAlong.y, -vMasonryAlong.x)));
      vec2 skew = vec2(dot(eye.xz, vMasonryAlong) * bays / dimensions.x, eye.y / storey) / facing;
      vec2 joinery = cell - clamp(skew * (door ? 0.065 : 0.16), vec2(-0.15), vec2(0.15));
      float frame = lisbonBox(joinery, opening - vec2(0.020, 0.026), feather) * cavity;
      float infill = lisbonBox(joinery, opening - vec2(0.041, 0.046), feather) * frame;
      float rail = max(1.0 - smoothstep(0.009, 0.019 + feather.x, abs(joinery.x)),
        1.0 - smoothstep(0.009, 0.019 + feather.y, abs(joinery.y - 0.027)));
      if (!street && architecture<0.4) {
        float transom = abs(abs(joinery.y - 0.021) - 0.13);
        rail = max(rail,1.0-smoothstep(0.005,0.012+feather.y,transom));
      }
      float woodPaint = step(0.37, architecture);
      vec3 wood = mix(vec3(0.47, 0.435, 0.34),
        mix(vec3(0.085, 0.126, 0.097), vec3(0.15, 0.087, 0.063), step(0.76, architecture)), woodPaint);
      vec3 reveal = mix(vec3(0.096, 0.088, 0.077), vec3(0.30, 0.263, 0.214),
        smoothstep(-0.24, 0.27, cell.y - abs(cell.x) * 0.58));

      float bands = 1.0 - smoothstep(0.04, 0.078 + fwidth(wall.y), abs(wall.y - groundHeight));
      float sills = lisbonBox(cell + vec2(0.0, 0.53 - ${FACADE_LAYOUT.sillHeight.toFixed(2)}),
        vec2(0.29, 0.021), feather) * windowRoom * (door ? 0.0 : 1.0);
      float cornice = smoothstep(dimensions.y - 0.27, dimensions.y - 0.10, wall.y);
      float plinth = 1.0 - smoothstep(0.44, 0.60, wall.y);
      float streak = smoothstep(0.55, 0.86, grain.g + grain.r * 0.38);
      float sillRunoff = (1.0 - smoothstep(0.08, 0.23, abs(cell.x)))
        * (1.0 - smoothstep(0.12, 0.25, fract(row))) * streak;
      plaster *= (1.0 - 0.19 * max(streak * 0.68, sillRunoff)) * mix(0.67, 1.0, smoothstep(0.16, 2.8, wall.y));
      // Glazed 15 cm azulejos have pale grout and small variations in the firing.
      float tiledWall = lisbonWallPainted ? 0.0 : step(fract(lisbonTint * 41.3), vLisbonDistrict.x) * detail;
      vec2 tileScale = vec2(32.0 * 6.5) / vec2(144.0, 36.0);
      vec2 tileDx = dFdx(wall) * tileScale;
      vec2 tileDy = dFdy(wall) * tileScale;
      float glazeDetail = 1.0 - smoothstep(0.055, 0.20, max(fwidth(wall.x), fwidth(wall.y)));
      if (tiledWall > 0.0) {
        float slot = step(0.45, architecture) + step(0.70, architecture) + step(0.85, architecture);
        vec2 tileCell = fract(wall * 6.5);
        vec2 tileUV = (tileCell * 32.0 + vec2(2.0 + slot * 36.0, 2.0)) / vec2(144.0, 36.0);
        float motif = textureGrad(lisbonAzulejos, tileUV, tileDx, tileDy).r * glazeDetail;
        vec3 ink = architecture < 0.45 ? vec3(0.15, 0.29, 0.48)
          : architecture < 0.7 ? vec3(0.14, 0.35, 0.26)
          : architecture < 0.85 ? vec3(0.53, 0.39, 0.092) : vec3(0.086, 0.17, 0.41);
        float tileBody = lisbonBox(tileCell - 0.5, vec2(0.485), vec2(0.027));
        vec3 ceramic = mix(vec3(0.66, 0.66, 0.59), ink, motif) * (0.91 + 0.14 * grain.b);
        ceramic = mix(ceramic, vec3(0.43, 0.45, 0.39), (1.0 - tileBody) * glazeDetail * 0.55);
        plaster = mix(plaster, ceramic, tiledWall);
        lisbonRelief = mix(lisbonRelief, 0.00055 * grain.b + tileBody * glazeDetail * 0.0014, tiledWall);
      }

      vec3 stone = vec3(0.61, 0.548, 0.438) * (0.82 + 0.30 * grain.g + 0.11 * pores);
      float bevel = smoothstep(0.234, 0.305, abs(cell.x)) * smoothstep(-0.38, 0.24, cell.y);
      vec3 facade = mix(plaster, stone * (1.0 - 0.16 * bevel * trim), max(max(bands, sills), max(trim, cornice)));
      float blocks = 1.0 - smoothstep(0.013, 0.034 + fwidth(wall.x), abs(fract(wall.x * 0.63) - 0.5));
      facade = mix(facade, stone * (0.76 - 0.20 * blocks), plinth * (1.0 - cavity));
      facade = mix(facade, reveal, cavity);
      float sky = clamp(0.50 + joinery.y * 1.4 + eye.y * 0.36, 0.0, 1.0);
      vec3 interiorPane = mix(vec3(0.028, 0.038, 0.043), vec3(0.15, 0.13, 0.10), sky);
      interiorPane *= 0.78 + 0.34 * grain.r;
      vec3 glass = mix(interiorPane, vec3(0.22, 0.29, 0.32), sky * 0.38);
      float curtains = smoothstep(0.047, 0.11, abs(joinery.x + (household - 0.5) * 0.13))
        * smoothstep(0.58, 0.88, household);
      glass = mix(glass, vec3(0.31, 0.255, 0.19) * (0.68 + 0.32 * grain.r), curtains);
      if(!street && household<0.32){
        float blind = smoothstep(0.14-household,0.16-household,joinery.y);
        float slats = 0.83+0.12*cos(joinery.y*storey*62.0)*detail;
        glass = mix(glass,vec3(0.47,0.386,0.265)*slats,blind);
      }
      float closed = step(0.76, household) * step(0.50, architecture);
      float louvers = smoothstep(0.25, 0.69, fract(joinery.y * storey * 19.0))
        * (1.0 - smoothstep(0.021, 0.059, fwidth(joinery.y * storey)));
      float panels = lisbonBox(vec2(abs(joinery.x) - 0.102, fract(joinery.y * 3.4) - 0.5),
        vec2(0.063, 0.37), feather * vec2(1.0, 3.4));
      vec3 timber = wood * (0.55 + 0.21 * grain.g + 0.24 * (door ? panels : louvers));
      float glazing = infill * (1.0 - rail) * (door ? step(0.14, joinery.y) * step(0.42, architecture) : 1.0 - closed);
      vec3 facadeNormal = normalize(vec3(vMasonryAlong.y, 0.0, -vMasonryAlong.x));
      vec3 viewDirection = normalize(cameraPosition - masonry);
      float sunFacing = max(dot(facadeNormal, lisbonSunDirection), 0.0);
      vec3 reflected = reflect(-viewDirection, facadeNormal);
      float sunGlint = pow(max(dot(reflected, lisbonSunDirection), 0.0), 72.0);
      float reflectionDaylight = 1.0 - lisbonWindowsAtNight * 0.88;
      vec3 skyPane = mix(vec3(0.14, 0.19, 0.25), vec3(0.46, 0.57, 0.65), 0.25 + 0.75 * sunFacing);
      float fresnel = pow(1.0 - max(dot(viewDirection, facadeNormal), 0.0), 2.0);
      glass = mix(glass, skyPane, (0.07 + 0.22 * sunFacing + 0.34 * fresnel) * reflectionDaylight);
      glass += vec3(1.0, 0.82, 0.58) * sunGlint * (0.16 + 0.34 * sunFacing) * reflectionDaylight;
      facade = mix(facade, wood, frame);
      facade = mix(facade, timber, infill * (door ? 1.0 : closed));
      facade = mix(facade, glass, glazing);
      if (shuttered && closed < 0.5) {
        vec2 shutter = vec2(abs(cell.x) - (opening.x + 0.076), cell.y);
        float leaves = lisbonBox(shutter, vec2(0.076, opening.y - 0.012), feather) * windowRoom;
        facade = mix(facade, timber * (0.73 + 0.27 * smoothstep(0.015, 0.06, abs(shutter.x))), leaves);
      }
      if (tall || (!street && architecture > 0.42)) {
        // The iron stands in front of the glazing, so it shifts the other way at an oblique angle.
        vec2 ironCell = cell + clamp(skew * 0.12, vec2(-0.075), vec2(0.075));
        float surround = lisbonBox(ironCell + vec2(0.0, 0.257), vec2(0.277, 0.105), feather);
        float stems = 1.0 - smoothstep(0.046, 0.098 + feather.x * 8.0,
          abs(fract(ironCell.x * 9.0) - 0.5 + 0.055 * sin(ironCell.y * 87.0)));
        float bars = max(1.0 - smoothstep(0.007, 0.017 + feather.y, abs(ironCell.y + 0.156)),
          1.0 - smoothstep(0.007, 0.017 + feather.y, abs(ironCell.y + 0.351)));
        float hardwareRail = lisbonGeometricBalconies * float(tall &&
          dimensions.y >= ${FACADE_LAYOUT.balcony.minHeight.toFixed(2)} &&
          dimensions.y <= ${FACADE_LAYOUT.balcony.maxHeight.toFixed(2)} &&
          dimensions.x <= ${FACADE_LAYOUT.balcony.maxWidth.toFixed(2)} &&
          dimensions.x / bays >= ${FACADE_LAYOUT.balcony.minBay.toFixed(2)});
        float fade = smoothstep(14.0, ${FACADE_LAYOUT.balcony.fade.toFixed(2)}, distance(cameraPosition, masonry));
        float iron = surround * max(stems, bars) * windowRoom * mix(1.0, fade, hardwareRail);
        facade = mix(facade, vec3(0.028, 0.036, 0.031), iron);
        glazing *= 1.0 - iron;
      }
      diffuseColor.rgb = facade;
      lisbonGloss = max(tiledWall * 0.59 * (1.0 - trim), glazing * 0.79);
      lisbonRelief *= 1.0 - cavity;
      lisbonWarmWindow = glazing * step(0.60, household) * lisbonWindowsAtNight;
    }
  }
`;

// CPU rasterizers keep tiled façades, stone surrounds and lit windows using a
// diffuse lighting model and fewer texture reads and per-fragment operations.
const facadeSoftware = /* glsl */ `
  float lisbonWarmWindow = 0.0;
  float tint = fract(diffuseColor.r * 27.9);
  bool wallPainted = mod(vLisbonPaint + 0.5, 2.0) >= 1.0;
  if (vLisbonFacade.z == 0.0) {
    float slope = dot(vLisbonRoofSlope, vLisbonRoofSlope);
    vec3 clay = mix(vec3(0.26, 0.080, 0.045), vec3(0.44, 0.16, 0.086), tint);
    vec3 roof = slope > 0.002 ? clay : vec3(0.42, 0.37, 0.32);
    float grain = texture2D(lisbonMasonry, vMasonryPosition.xz * 0.33).r;
    diffuseColor.rgb = (vLisbonPaint > 1.5 ? diffuseColor.rgb : roof) * (0.82 + 0.33 * grain);
  } else {
    vec3 plaster = wallPainted ? diffuseColor.rgb
      : mix(lisbonPlaster(tint), vec3(0.85, 0.82, 0.77), vLisbonDistrict.y * step(tint, 0.64));
    diffuseColor.rgb = plaster;
    if (vLisbonFacade.z > 0.0) {
      vec2 wall = vLisbonFacade.xy;
      vec2 dims = vLisbonFacade.zw;
      float bays = clamp(floor(dims.x / ${FACADE_LAYOUT.bayWidth.toFixed(2)} + 0.5), 1.0, 32.0);
      float ground = min(${FACADE_LAYOUT.maxGroundHeight.toFixed(2)}, dims.y * ${FACADE_LAYOUT.groundShare.toFixed(2)});
      float floors = max(1.0, floor((dims.y - ground) / ${FACADE_LAYOUT.floorHeight.toFixed(2)} + 0.42));
      bool street = wall.y < ground;
      float row = street ? wall.y / ground : (wall.y - ground) * floors / (dims.y - ground);
      vec2 grid = vec2(wall.x * bays / dims.x, row);
      vec2 feather = clamp(fwidth(grid), vec2(0.006), vec2(0.22));
      float room = smoothstep(0.95, 1.65, dims.x) * smoothstep(1.4, 3.0, dims.y)
        * (1.0 - smoothstep(0.11, 0.33, max(feather.x, feather.y)));
      vec2 cell = fract(grid) - vec2(0.5, 0.53);
      float architecture = fract(tint * 17.9);
      bool door = street && (floor(grid.x) == floor(bays * 0.5) || architecture > 0.75);
      cell.y += door ? 0.16 : 0.0;
      vec2 extent = vec2(0.223, door ? 0.31 : 0.27);
      float surround = lisbonBox(cell, extent + 0.048, feather) * room;
      float opening = lisbonBox(cell, extent, feather) * room;
      vec2 tileScale = vec2(32.0 * 6.5) / vec2(144.0, 36.0);
      vec2 du = dFdx(wall) * tileScale;
      vec2 dv = dFdy(wall) * tileScale;
      if (!wallPainted && fract(tint * 41.3) < vLisbonDistrict.x) {
        float slot = step(0.45, architecture) + step(0.70, architecture) + step(0.85, architecture);
        vec2 uv = (fract(wall * 6.5) * 32.0 + vec2(2.0 + slot * 36.0, 2.0)) / vec2(144.0, 36.0);
        float motif = textureGrad(lisbonAzulejos, uv, du, dv).r;
        plaster = mix(vec3(0.66, 0.66, 0.59), vec3(0.14, 0.29, 0.47), motif * 0.91);
      }
      float cornice = smoothstep(dims.y - 0.25, dims.y - 0.1, wall.y);
      float sill = lisbonBox(cell + vec2(0.0, 0.31), vec2(0.28, 0.026), feather) * room;
      vec3 wallColour = mix(plaster, vec3(0.64, 0.58, 0.49), max(cornice, max(sill, surround)));
      float mullions = 1.0 - smoothstep(0.02, 0.02 + max(feather.x, feather.y), min(abs(cell.x), abs(cell.y - 0.03)));
      vec3 glass = mix(vec3(0.058, 0.078, 0.088), vec3(0.24, 0.31, 0.34), smoothstep(-0.2, 0.23, cell.y));
      vec3 joinery = door ? vec3(0.10, 0.075, 0.054) : mix(glass, vec3(0.35, 0.31, 0.25), mullions);
      diffuseColor.rgb = mix(wallColour, joinery, opening);
      lisbonWarmWindow = door ? 0.0
        : opening * (1.0 - mullions) * step(0.56, lisbonHash(floor(grid))) * lisbonWindowsAtNight;
    }
  }
`;

export function createLisbonBuildingMaterial(masonry: Texture, hardware: boolean) {
  const material = hardware
    ? new MeshStandardMaterial({ vertexColors: true, roughness: 0.87 })
    : new MeshLambertMaterial({ vertexColors: true });
  const azulejos = createAzulejoAtlas();
  const night = { value: 0 };
  const sun = { value: new Vector3(0, 1, 0) };
  material.name = "lisbon:painted-masonry";
  material.onBeforeCompile = (shader) => {
    shader.uniforms.lisbonWindowsAtNight = night;
    shader.uniforms.lisbonSunDirection = sun;
    shader.uniforms.lisbonGeometricBalconies = { value: 1 };
    shader.uniforms.lisbonAzulejos = { value: azulejos };
    shader.uniforms.lisbonMasonry = { value: masonry };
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
        varying vec2 vLisbonDistrict;
        varying vec2 vLisbonRoofSlope;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vMasonryPosition = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vMasonryAlong = vec2(-normal.z, normal.x);
        vLisbonRoofSlope = normal.xz;
        vLisbonFacade = lisbonFacade;
        vLisbonPaint = buildingPaint;
        vLisbonDistrict = lisbonDistrictStyle;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>\n${facadeHelpers}${hardware ? SURFACE_RELIEF_GLSL : ""}`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>\n${hardware ? facadeColor : facadeSoftware}`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        "#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1.10, 0.56, 0.21) * lisbonWarmWindow;",
      );
    if (hardware) {
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <roughnessmap_fragment>",
          "#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.21, lisbonGloss);",
        )
        .replace(
          "#include <normal_fragment_maps>",
          "#include <normal_fragment_maps>\nnormal = surfaceRelief(normal, -vViewPosition, lisbonRelief);",
        );
    }
  };
  material.customProgramCacheKey = () =>
    hardware ? "lisbon-masonry-v2" : "lisbon-masonry-software";
  material.addEventListener("dispose", () => azulejos.dispose());
  return { material, night, sun };
}
