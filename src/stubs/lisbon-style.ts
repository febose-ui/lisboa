import { surfaceScan } from "../world/street-surfaces";
import { BufferAttribute, Color, MeshStandardMaterial, type BufferGeometry } from "three";
import type { GeoArea } from "../contracts";
import {
  FACADE_CELL_GLSL,
  FLAG_DECK,
  FLAG_SHEET,
  FLAG_TILES,
  JOINERY,
  classifyBuilding,
  type BuildingPaint,
  type BuildingPainter,
} from "../world/buildings";
import { loadFacadeAtlas } from "./lisbon-facade-atlas";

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
  const softened = [r, g, b].map((channel) => channel + (luminance - channel) * 0.4);
  const target = Math.min(0.78, Math.max(0.12, luminance));
  const scale = luminance > 0.0001 ? target / luminance : 1;
  return softened.map((channel) => Math.min(1, Math.max(0, channel * scale))) as [
    number,
    number,
    number,
  ];
}

/** Malls, warehouses and other huge spans have sheet or gravel roofs, not clay tile. */
function shedRoof({ id, tags, footprint }: GeoArea): [number, number, number] | undefined {
  const { kind, size } = classifyBuilding(tags, footprint, id);
  return kind === "hall" && size > 900 ? [0.37, 0.365, 0.35] : undefined;
}

/** Surveyed facade and roof colours from `building:colour` and `roof:colour`. */
export const surveyedBuildingPaint: BuildingPainter = Object.assign(
  (area: GeoArea): BuildingPaint | undefined => {
    const wall = parseOsmColour(area.tags["building:colour"]);
    const shed = shedRoof(area);
    const roof = parseOsmColour(area.tags["roof:colour"]) ?? shed;
    const flatRoof = shed !== undefined && !area.tags["roof:shape"];
    return wall || roof
      ? { ...(wall ? { wall } : {}), ...(roof ? { roof } : {}), ...(flatRoof ? { flatRoof } : {}) }
      : undefined;
  },
  { styled: true },
);

/** Derive facade coordinates from each extruded wall face instead of world elevation. */
export function addLisbonFacadeCoordinates(geometry: BufferGeometry) {
  // Styled tiles are built with them.
  if (geometry.getAttribute("lisbonFacade")) return 0;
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
  return wallTriangles;
}

const joinery = JOINERY.map((hex) => {
  const { r, g, b } = new Color(hex);
  return `vec3(${[r, g, b].map((channel) => channel.toFixed(4)).join(",")})`;
}).join(",");

const facadeHelpers = /* glsl */ `
  varying vec3 vMasonryPosition;
  varying vec3 vMasonryNormal;
  varying vec4 vLisbonFacade;
  varying vec2 vLisbonSlope;
  varying vec4 vLisbonStyle;
  uniform float lisbonWindowsAtNight;
  uniform sampler2D plasterScan;
  uniform float plasterReady;
  uniform highp sampler2DArray facadeColour;
  uniform highp sampler2DArray facadeRelief;
  const vec3 joinery[${JOINERY.length}] = vec3[${JOINERY.length}](${joinery});
  /** World-space tilt the relief adds to the surface normal, and how glossy it is. */
  vec3 lisbonTilt = vec3(0.);
  float lisbonGloss = 0.;

  float lisbonHash(vec2 p) {
    vec3 hash = fract(vec3(p.xyx) * 0.1031);
    hash += dot(hash, hash.yzx + 33.33);
    return fract((hash.x + hash.y) * hash.z);
  }
  bool lisbonFlag(float flags, float bit) { return mod(floor(flags / bit), 2.) > .5; }
  ${FACADE_CELL_GLSL}
`;

const facadeColor = /* glsl */ `
  float lisbonWarmWindow = 0.0;
  // Tints are stored as square roots.
  vec3 paint = diffuseColor.rgb * diffuseColor.rgb;
  vec4 style = floor(vLisbonStyle + .5);
  int kind = int(style.x);
  float seed = style.z, flags = style.w;
  vec3 masonry = vMasonryPosition;
  vec3 outward = normalize(vMasonryNormal);
  vec3 rightward = vec3(outward.z, 0., -outward.x);
  // Taken outside every branch, where derivatives are defined.
  vec2 wallDx = dFdx(vLisbonFacade.xy), wallDy = dFdy(vLisbonFacade.xy);
  float slopeLength = length(outward.xz);
  vec2 across = slopeLength > .05 ? rightward.xz / slopeLength : vec2(.957, -.29);
  vec2 roofPlan = vec2(dot(masonry.xz, across),
    dot(masonry.xz, vec2(across.y, -across.x)) / max(.35, outward.y));
  vec2 roofDx = dFdx(roofPlan), roofDy = dFdy(roofPlan);

  if (vLisbonFacade.z < 0.) {
    // Gables, soffits and the inner face of parapets.
    float wear = texture2D(plasterScan, vec2(dot(masonry.xz, across), masonry.y) / 4.1).g - .45;
    diffuseColor.rgb = paint * clamp(1. + plasterReady * .9 * wear, .7, 1.2) * .94;
  } else if (vLisbonFacade.z == 0.) {
    float weather = plasterReady * (texture2D(plasterScan, roofPlan / 31.).g - .45);
    float stain = plasterReady * (texture2D(plasterScan, roofPlan.yx / vec2(7.3, 11.9)).g - .45);
    float blur = max(length(roofDx), length(roofDy));
    vec3 cover = paint;
    if (lisbonFlag(flags, ${FLAG_SHEET}.)) {
      // Trapezoidal sheet, lapped every eight metres, with rows of rooflights.
      float rib = smoothstep(.1, .2, abs(fract(roofPlan.x * 1.6) - .5));
      float lap = 1. - smoothstep(.02, .06 + blur, abs(fract(roofPlan.y / 8.) - .5) * 8.);
      vec2 light = abs(fract(roofPlan / vec2(12., 8.)) - .5) * vec2(12., 8.);
      float glazed = (1. - smoothstep(.45, .5 + blur, light.x)) * (1. - smoothstep(2.4, 2.5 + blur, light.y));
      cover *= mix(1., .84 + .2 * rib, 1. - smoothstep(.1, .4, blur)) * (1. - .22 * lap);
      cover = mix(cover, vec3(.46, .5, .5), glazed * .75 * step(.35, lisbonHash(vec2(seed, 3.))));
      cover *= clamp(1. + .9 * weather + .5 * stain, .68, 1.2);
    } else if (lisbonFlag(flags, ${FLAG_DECK}.) || outward.y > .9995) {
      // Membrane in one-metre strips, patched and ponded.
      float seam = 1. - smoothstep(.012, .03 + blur, abs(fract(roofPlan.x) - .5));
      float patched = lisbonHash(floor(roofPlan / vec2(1., 7.)) + seed);
      cover *= (1. - .16 * seam * (1. - smoothstep(.05, .3, blur))) * (.93 + .12 * patched);
      cover *= clamp(1. + 1.5 * weather + 1.1 * stain, .58, 1.25);
    } else {
      vec2 uv = roofPlan / 2.;
      vec4 tile = textureGrad(facadeColour, vec3(uv, 31.), roofDx / 2., roofDy / 2.);
      vec4 relief = textureGrad(facadeRelief, vec3(uv, 31.), roofDx / 2., roofDy / 2.);
      // From above, single tiles blur away and whole courses take over.
      vec4 broad = textureGrad(facadeColour, vec3(uv / 3., 31.), roofDx / 6., roofDy / 6.);
      float far = smoothstep(.05, .24, blur);
      float shade = mix(tile.r * 1.5, .93 + broad.r * .27, far);
      vec3 clay = mix(paint, vec3(dot(paint, vec3(.35, .5, .15))) * vec3(1.05, 1., .9),
        clamp(.22 + 1.5 * stain, 0., .45));
      cover = clay * shade * clamp(1. + 1.5 * weather + .9 * stain, .6, 1.35);
      vec3 upslope = normalize(cross(outward, vec3(across.x, 0., across.y)) + vec3(1e-5));
      upslope *= sign(upslope.y + 1e-5);
      lisbonTilt = (vec3(across.x, 0., across.y) * (relief.x * 2. - 1.) + upslope * (relief.y * 2. - 1.))
        * .55 * (1. - far) * step(.05, slopeLength);
    }
    diffuseColor.rgb = cover;
  } else {
    vec2 wall = vLisbonFacade.xy, size = vLisbonFacade.zw;
    // Freestanding walls carry their finish in the storey byte.
    bool storeysAreStone = style.y > 1.5;
    FacadeCell cell = facadeCell(kind, style.y, seed, flags, wall, size, vLisbonSlope);
    vec2 wallUv = vec2(dot(masonry.xz, rightward.xz), masonry.y);
    float blur = max(length(wallDx), length(wallDy));
    float close = 1. - smoothstep(.05, .3, blur);

    // Plaster, or azulejos on the upper floors.
    vec3 plaster = paint;
    float tiles = mod(floor(flags / ${FLAG_TILES}.), 4.);
    bool upstairs = wall.y > cell.ground + cell.rise * cell.street;
    if (tiles > .5 && upstairs)
      plaster = paint * textureGrad(facadeColour, vec3(wall / .56, 27. + tiles), wallDx / .56, wallDy / .56).rgb * 1.12;
    float wear = texture2D(plasterScan, wallUv / 4.1).g - .45;
    float grime = texture2D(plasterScan, wallUv / vec2(1.7, 8.9)).g - .45;
    bool old = kind < 3 || kind == 8;
    float dirt = old ? 1. : .45;
    plaster *= clamp(1. + plasterReady * dirt * (1.15 * wear + .6 * grime), .6, 1.25);
    float above = wall.y - max(0., cell.pavement);
    // Rain under the cornice, splashes and hands near the pavement.
    float streak = lisbonHash(vec2(floor(wall.x * 1.7), seed));
    plaster *= 1. - dirt * .1 * smoothstep(.55, 1., streak) * smoothstep(size.y * .35, size.y, wall.y);
    plaster *= mix(1. - .16 * dirt, 1., smoothstep(.1, 2.2, above));

    vec3 stone = vec3(.78, .72, .61) * clamp(1. + plasterReady * (.8 * wear + .4 * grime), .7, 1.2);
    vec3 facade = plaster;
    float edge = min(wall.x, size.x - wall.x);
    float floorLine = cell.ground + cell.rise * cell.street;
    float fuzz = blur * .7;
    if (kind == 0 || kind == 2 || kind == 8) {
      float band = 1. - smoothstep(.09, .1 + fuzz, abs(wall.y - floorLine));
      float quoin = (1. - smoothstep(.34, .36 + fuzz, edge)) * step(3., size.x);
      float course = 1. - .22 * close * (1. - smoothstep(.02, .035 + fuzz, abs(fract(wall.y * 2.2) - .5) / 2.2));
      facade = mix(facade, stone * course, max(quoin, band));
      facade = mix(facade, stone, 1. - smoothstep(.55, .56 + fuzz, above));
      facade = mix(facade, stone, smoothstep(size.y - .46 - fuzz, size.y - .44, wall.y));
    } else if (kind == 1) {
      facade = mix(facade, stone * .82, 1. - smoothstep(.42, .44 + fuzz, above));
      facade = mix(facade, stone, smoothstep(size.y - .2 - fuzz, size.y - .18, wall.y));
    } else if (kind == 3) {
      // Floor slabs show as painted concrete lines.
      float slab = 1. - smoothstep(.1, .12 + fuzz, abs(fract((wall.y - cell.ground) / cell.rise + .5) - .5) * cell.rise);
      facade = mix(facade, vec3(.5, .48, .44), slab * .55 * step(.35, lisbonHash(vec2(seed, 9.))));
      facade = mix(facade, vec3(.36, .34, .31), 1. - smoothstep(.5, .52 + fuzz, above));
    } else if (kind == 6 || (kind == 11 && storeysAreStone)) {
      float bedding = abs(fract(wall.y / .46) - .5) * .46;
      float block = lisbonHash(floor(vec2(wall.x / .95 + .5 * mod(floor(wall.y / .46), 2.), wall.y / .46)));
      facade *= (.92 + .13 * block) * (1. - .2 * close * smoothstep(.2, .23, bedding));
    } else if (kind == 5) {
      facade = mix(facade, vec3(.33, .33, .32), 1. - smoothstep(.6, .62 + fuzz, above));
    }
    facade *= .8 + .2 * smoothstep(0., .6, size.y - wall.y);

    float glass = 0.;
    vec2 at = vec2(cell.uv.x - .5, cell.uv.y - .5);
    if (cell.layer >= 0.) {
      vec3 uv = vec3(cell.uv, cell.layer);
      vec4 tex = textureGrad(facadeColour, uv, wallDx / cell.size, wallDy / cell.size);
      vec4 relief = textureGrad(facadeRelief, uv, wallDx / cell.size, wallDy / cell.size);
      vec3 wood = joinery[int(mod(floor(seed / 8.), ${JOINERY.length}.))];
      vec3 fitted = tex.rgb * mix(vec3(1.), wood, relief.a);
      facade = mix(fitted, facade * tex.rgb, tex.a);
      glass = relief.b;
      vec2 tilt = (relief.xy * 2. - 1.) * (1. - glass);
      tilt *= step(vec2(.03), abs(tilt));
      lisbonTilt = (rightward * tilt.x + vec3(0., 1., 0.) * tilt.y) * close;
    }

    // What the panes show: reflected sky and roofline, blinds and curtains.
    vec2 bayCentre = masonry.xz - rightward.xz * (wall.x - cell.centre);
    float room = lisbonHash(floor(bayCentre * .37) + vec2(cell.storey * 3.3, cell.bay * 5.1 + seed));
    bool shop = cell.layer == 3. || cell.layer == 9. || cell.layer == 17. || cell.layer == 19. || cell.layer == 22.;
    vec3 eye = normalize(cameraPosition - masonry);
    float viewAcross = dot(eye.xz, rightward.xz);
    float paneX = at.x + .3 * viewAcross;
    float skyline = .235 * lisbonHash(vec2(floor(paneX * 8.), seed)) - .15;
    float sky = smoothstep(skyline - .03, skyline + .04, at.y - .28 * eye.y);
    vec3 pane = mix(vec3(.022, .03, .034), vec3(.2, .28, .35), .72 * sky);
    if (kind == 4) pane = mix(vec3(.05, .08, .1), vec3(.27, .36, .42), smoothstep(-.4, .4, at.y - .5 * eye.y + .2 * room));
    pane *= .62 + .6 * room;
    if (shop) {
      float shelf = step(.5, fract(at.y * 9.)) * lisbonHash(floor(vec2(at.x * 22., at.y * 9.)) + seed);
      pane = mix(pane, vec3(.3, .24, .17) * (.4 + shelf), .5);
    } else if (kind != 4 && kind != 5) {
      float pleat = .68 + .22 * sin(at.x * 122.) * close;
      float curtains = step(.49, room) * smoothstep(.07, .14, abs(at.x - .05 * viewAcross));
      pane = mix(pane, vec3(.46, .43, .36) * pleat, curtains * .75);
      float blind = step(.68, room) * smoothstep(.0, .015, at.y - .3 + room * .4);
      pane = mix(pane, vec3(.42, .38, .3), blind);
    }
    diffuseColor.rgb = mix(facade, pane, glass);
    lisbonGloss = glass;
    float occupied = step(shop ? .2 : kind == 4 ? .62 : .56, lisbonHash(floor(bayCentre * .13) + vec2(cell.bay * 3.3, cell.storey * 5.1) + seed));
    // Rooms are lit from the ceiling, so windows darken towards the sill.
    float lamp = mix(.35, 1., room) * (.62 + .38 * smoothstep(-.22, .2, at.y));
    lisbonWarmWindow = glass * occupied * lamp * lisbonWindowsAtNight;
  }
`;

export function createLisbonBuildingMaterial() {
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
  const night = { value: 0 };
  const atlas = loadFacadeAtlas();
  material.name = "lisbon:painted-masonry";
  material.onBeforeCompile = (shader) => {
    const scan = surfaceScan("plastered_wall_03");
    shader.uniforms.plasterScan = scan;
    shader.uniforms.plasterReady = scan.ready;
    shader.uniforms.facadeColour = atlas.colour;
    shader.uniforms.facadeRelief = atlas.relief;
    shader.uniforms.lisbonWindowsAtNight = night;
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        attribute vec4 lisbonFacade;
        attribute vec2 lisbonSlope;
        attribute vec4 lisbonStyle;
        varying vec3 vMasonryPosition;
        varying vec3 vMasonryNormal;
        varying vec4 vLisbonFacade;
        varying vec2 vLisbonSlope;
        varying vec4 vLisbonStyle;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vMasonryPosition = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vMasonryNormal = normal;
        vLisbonFacade = lisbonFacade;
        vLisbonSlope = lisbonSlope;
        vLisbonStyle = lisbonStyle;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${facadeHelpers}`)
      .replace("#include <color_fragment>", `#include <color_fragment>\n${facadeColor}`)
      .replace(
        "#include <roughnessmap_fragment>",
        "#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, .16, lisbonGloss);",
      )
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
        normal = normalize(normal + (viewMatrix * vec4(lisbonTilt, 0.)).xyz);`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        "#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(0.86, 0.47, 0.19) * lisbonWarmWindow;",
      );
  };
  return { material, night };
}
