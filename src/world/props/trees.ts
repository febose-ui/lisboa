import {
  BufferGeometry,
  DoubleSide,
  Mesh,
  MeshDepthMaterial,
  MeshStandardMaterial,
  RepeatWrapping,
  RGBADepthPacking,
  type BufferAttribute,
  type InterleavedBufferAttribute,
  type Object3D,
  type Texture,
} from "three";
import { fadeInField, lensClearance, type FieldKind } from "./field";
import { TREE_SPECIES, type TreeSpecies } from "./vegetation";
import { softwareQuality } from "../streaming/quality";

/** Trees sculpted by tools/blender/trees.py at four levels of detail. */
interface TreeModel {
  readonly levels: readonly BufferGeometry[];
  /** Leaf cut-out, modelled as a twig in Blender. */
  readonly sprig: Texture;
}

const models = new Map<TreeSpecies, TreeModel>();
const LEVELS = [0, 1, 2, 3] as const;
/** Metres at which each level hands over to the next, for a full-size tree. */
const REACH = [20, 62, 165, 940] as const;

/** Larger cards at a distance carry more twigs, so leaves keep their size. */
const SPRIGS = [1, 2, 3, 3] as const;

/** Trunk radius at chest height for a tree of scale 1, from the model's profile. */
export const TRUNK_RADIUS: Readonly<Record<TreeSpecies, number>> = {
  jacaranda: 0.21,
  broadleaf: 0.24,
  "stone-pine": 0.21,
  eucalyptus: 0.21,
};

/** Installs models named `<species>-<level>`. A species with a level missing is not planted. */
export function registerTreeModels(root: Object3D): void {
  models.clear();
  for (const species of TREE_SPECIES) {
    const meshes = LEVELS.map((level) => root.getObjectByName(`${species}-${level}`));
    if (!meshes.every((mesh): mesh is Mesh => mesh instanceof Mesh)) continue;
    const sprig = (meshes[0]!.material as MeshStandardMaterial).map;
    if (!sprig) continue;
    models.set(species, {
      levels: meshes.map(({ geometry }) => geometry as BufferGeometry),
      sprig,
    });
  }
}

type Attribute = BufferAttribute | InterleavedBufferAttribute;

/** Wood and heart without the leaf cards, which come last in the index. */
export function withoutLeaves(geometry: BufferGeometry): BufferGeometry {
  const uv = geometry.getAttribute("uv") as Attribute;
  const index = geometry.getIndex();
  const bare = new BufferGeometry();
  for (const [name, data] of Object.entries(geometry.attributes)) bare.setAttribute(name, data);
  if (!index) return bare;
  const kept: number[] = [];
  for (let corner = 0; corner < index.count; corner += 3) {
    const u = uv.getX(index.getX(corner));
    if (u >= -0.5 && u <= 1.5) continue;
    kept.push(index.getX(corner), index.getX(corner + 1), index.getX(corner + 2));
  }
  bare.setIndex(kept);
  return bare;
}

const wind = { value: 0 };
const daylight = { value: 1 };

/** Advances the breeze in every canopy; `light` is 0 at night, 1 by day. */
export function setVegetationWind(seconds: number, light = 1): void {
  wind.value = seconds;
  daylight.value = light;
}

/** Cuts the sprig out of a leaf card, holding coverage as the card shrinks. */
const CUT_LEAVES = /* glsl */ `
  bool leafy = vTreePart.x > -.5 && vTreePart.x < 1.5;
  vec4 sprigTexel = texture2D(sprig, vTreePart * sprigs);
  vec2 sprigStep = fwidth(vTreePart * sprigs) * 256.;
  float sprigLevel = max(0., log2(max(sprigStep.x, sprigStep.y)));
  if (leafy && sprigTexel.a * (1. + sprigLevel * .28) < .5) discard;`;

/** Smooth, slow bark with peeling patches, or deep furrows. */
const BARK_FURROWS: Readonly<Record<TreeSpecies, number>> = {
  jacaranda: 0.75,
  broadleaf: 0.6,
  "stone-pine": 1,
  eucalyptus: 0.12,
};

function treeMaterial(species: TreeSpecies, sprig: Texture, repeat: number): MeshStandardMaterial {
  const material = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.92,
    side: DoubleSide,
  });
  material.name = `tree:${species}`;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      wind,
      daylight,
      sprig: { value: sprig },
      sprigs: { value: repeat },
      furrows: { value: BARK_FURROWS[species] },
    });
    shader.vertexShader = `uniform float wind;
varying vec2 vTreePart;
varying vec3 vTreeSpot;
${shader.vertexShader.replace(
  "#include <begin_vertex>",
  `#include <begin_vertex>
      vTreePart = uv;
      vTreeSpot = position;
      #ifdef USE_INSTANCING
      float gust = wind * 1.1 + instanceMatrix[3].x * .13 + instanceMatrix[3].z * .09;
      float loose = smoothstep(2.5, 9., position.y);
      transformed.x += loose * (.07 * sin(gust) + .022 * sin(gust * 3.7 + position.z * 2.3));
      transformed.z += loose * (.05 * cos(gust * .8) + .022 * sin(gust * 4.3 + position.x * 2.1));
      #endif`,
)}`;
    shader.fragmentShader = `uniform float daylight;
uniform float furrows;
uniform sampler2D sprig;
uniform float sprigs;
varying vec2 vTreePart;
varying vec3 vTreeSpot;
float treeHash(vec3 p) {
  p = fract(p * .3183099 + .1);
  p *= 17.;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float treeNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(
    mix(mix(treeHash(i), treeHash(i + vec3(1, 0, 0)), f.x), mix(treeHash(i + vec3(0, 1, 0)), treeHash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(treeHash(i + vec3(0, 0, 1)), treeHash(i + vec3(1, 0, 1)), f.x), mix(treeHash(i + vec3(0, 1, 1)), treeHash(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}
${shader.fragmentShader
  .replace(
    "#include <clipping_planes_fragment>",
    `#include <clipping_planes_fragment>${CUT_LEAVES}`,
  )
  .replace(
    "#include <color_fragment>",
    `#include <color_fragment>
      float treeNear = 1. - smoothstep(14., 34., length(vViewPosition));
      float barkHeight = 0.;
      if (leafy) diffuseColor.rgb *= sprigTexel.rgb * 1.65;
      else if (vTreePart.x < -.5) {
        // Plates split by furrows that run up the trunk.
        float broad = treeNoise(vTreeSpot * vec3(5., 1.3, 5.));
        float ridge = abs(2. * treeNoise(vTreeSpot * vec3(17., 3.2, 17.) + broad * 2.) - 1.);
        float fine = treeNoise(vTreeSpot * vec3(46., 15., 46.));
        barkHeight = treeNear * (furrows * smoothstep(0., .55, ridge) + .22 * fine);
        float shade = mix(.94 + .12 * broad, .5 + .5 * smoothstep(0., .5, ridge) + .16 * fine, furrows);
        diffuseColor.rgb *= mix(1., shade, .25 + .75 * treeNear);
        // Smooth barks shed in pale and rusty patches.
        diffuseColor.rgb *= mix(vec3(1.), mix(vec3(.8, .68, .55), vec3(1.12), smoothstep(.38, .56, broad)), .8 * (1. - furrows));
      } else {
        // Clumps of leaf and gaps of shade, for where the cards are few.
        float clump = treeNoise(vTreeSpot * 3.1) * .6 + treeNoise(vTreeSpot * 7.7) * .4;
        diffuseColor.rgb *= .5 + 1. * clump;
      }`,
  )
  .replace(
    "#include <normal_fragment_begin>",
    `#include <normal_fragment_begin>
      // A leaf is lit as part of its canopy, whichever side is seen.
      if (leafy) normal = normalize(vNormal);`,
  )
  .replace(
    "#include <normal_fragment_maps>",
    `#include <normal_fragment_maps>
      vec3 barkX = dFdx(-vViewPosition), barkY = dFdy(-vViewPosition);
      vec2 barkStep = vec2(dFdx(barkHeight), dFdy(barkHeight)) * .02;
      if (vTreePart.x < -.5 && treeNear > 0.) {
        vec3 r1 = cross(barkY, normal), r2 = cross(normal, barkX);
        float det = dot(barkX, r1);
        vec3 bent = abs(det) * normal - sign(det) * (barkStep.x * r1 + barkStep.y * r2);
        if (dot(bent, bent) > 1e-14) normal = normalize(bent);
      }`,
  )
  .replace(
    "#include <emissivemap_fragment>",
    // Leaves pass some light through, so the shaded side never goes black.
    `#include <emissivemap_fragment>
      if (vTreePart.x > -.5) totalEmissiveRadiance += diffuseColor.rgb * daylight * .3;`,
  )}`;
  };
  return fadeInField(material, lensClearance);
}

/** Shadow of the leaf cut-outs, a little inside the visible skin so it cannot streak it. */
function leafShadow(sprig: Texture, repeat: number): MeshDepthMaterial {
  const material = new MeshDepthMaterial({ depthPacking: RGBADepthPacking, side: DoubleSide });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.sprig = { value: sprig };
    shader.uniforms.sprigs = { value: repeat };
    shader.vertexShader = `varying vec2 vTreePart;\n${shader.vertexShader.replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
      vTreePart = uv;
      if (uv.x < -.5 || uv.x > 1.5) transformed -= normal * .035;`,
    )}`;
    shader.fragmentShader = `uniform sampler2D sprig;\nuniform float sprigs;\nvarying vec2 vTreePart;\n${shader.fragmentShader.replace(
      "#include <clipping_planes_fragment>",
      `#include <clipping_planes_fragment>${CUT_LEAVES}`,
    )}`;
  };
  return material;
}

/** Field kinds for every installed species, named after it. */
export function treeKinds(): FieldKind[] {
  const software = softwareQuality();
  return [...models].map(([species, { levels, sprig }]) => {
    sprig.wrapS = sprig.wrapT = RepeatWrapping;
    sprig.needsUpdate = true;
    const materials = SPRIGS.map((repeat) => treeMaterial(species, sprig, repeat));
    const first = software ? 1 : 0;
    return {
      name: species,
      levels: levels.slice(first).map((geometry, index) => ({
        parts: [{ geometry, material: materials[index + first]! }],
        reach: REACH[index + first]!,
      })),
      shadows: software
        ? []
        : [
            { geometry: levels[1]!, reach: 34, depth: leafShadow(sprig, SPRIGS[1]) },
            { geometry: withoutLeaves(levels[2]!), reach: 110 },
            { geometry: levels[3]!, reach: 620 },
          ],
      radius: species === "eucalyptus" ? 7.6 : 6.6,
      middle: 6,
      thin: software
        ? { from: 120, to: 260, keep: 0.25, grow: 1.4 }
        : { from: 300, to: 440, keep: 0.42, grow: 1.32 },
    };
  });
}
