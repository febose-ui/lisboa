import { DataTexture, NearestFilter, RGBAFormat, Vector2, Vector4, type Material } from "three";
import type { Vec2, Vec3 } from "../contracts";

const cells = 32,
  step = 8,
  radius = 18,
  capacity = 64;
const range = radius + step * Math.SQRT1_2;
type Source = Vec3 & { distance: number };

/** Four nearest bounded sources per street tile. Zero is the empty slot.
 * Select from the same world fixtures as the broad pavement light field. */
export function streetGrid(points: readonly Vec3[], eye: Vec2, limit: number, ids: Uint8Array) {
  const x = Math.round(eye.x / step) * step - (cells * step) / 2;
  const z = Math.round(eye.z / step) * step - (cells * step) / 2;
  const sources: Source[] = [];
  for (const point of points) {
    const distance =
      (point.x - x - (cells * step) / 2) ** 2 + (point.z - z - (cells * step) / 2) ** 2;
    if (distance < 128 ** 2) sources.push({ ...point, distance });
  }
  sources.sort((a, b) => a.distance - b.distance || a.x - b.x || a.z - b.z);
  sources.length = Math.min(sources.length, capacity, limit);
  ids.fill(0);
  const distances = new Float32Array(ids.length).fill(Infinity);
  for (const [index, light] of sources.entries()) {
    const u = (light.x - x) / step - 0.5,
      v = (light.z - z) / step - 0.5;
    for (
      let j = Math.max(0, Math.ceil(v - range / step));
      j <= Math.min(cells - 1, v + range / step);
      j++
    ) {
      for (
        let i = Math.max(0, Math.ceil(u - range / step));
        i <= Math.min(cells - 1, u + range / step);
        i++
      ) {
        const d = ((i - u) ** 2 + (j - v) ** 2) * step * step;
        if (d >= range * range) continue;
        const base = (j * cells + i) * 4;
        for (let k = base; k < base + 4; k++)
          if (d < distances[k]!) {
            for (let q = base + 3; q > k; q--) {
              ids[q] = ids[q - 1]!;
              distances[q] = distances[q - 1]!;
            }
            ids[k] = index + 1;
            distances[k] = d;
            break;
          }
      }
    }
  }
  return { x, z, sources };
}

export function createStreetClusters() {
  const ids = new Uint8Array(cells * cells * 4);
  const tiles = new DataTexture(ids, cells, cells, RGBAFormat);
  tiles.name = "street-light-indices";
  tiles.magFilter = tiles.minFilter = NearestFilter;
  tiles.needsUpdate = true;
  const sources = Array.from({ length: capacity }, () => new Vector4());
  const origin = new Vector2(),
    level = { value: 0 },
    wetness = { value: 0 };
  let previous = -1,
    previousLimit = 0;
  const lamps: Vec3[] = [];
  return {
    update(
      eye: Vec2,
      revision: number,
      night: number,
      wet: number,
      limit: number,
      visit: (add: (v: Vec3) => void) => void,
    ) {
      level.value = limit ? night : 0;
      wetness.value = wet;
      if (level.value <= 0.001) return;
      if (
        previous === revision &&
        previousLimit === limit &&
        origin.x === Math.round(eye.x / step) * step - 128 &&
        origin.y === Math.round(eye.z / step) * step - 128
      )
        return;
      lamps.length = 0;
      visit((p) => lamps.push({ x: p.x, y: p.y, z: p.z }));
      const grid = streetGrid(lamps, eye, limit, ids);
      origin.set(grid.x, grid.z);
      for (const [i, lamp] of grid.sources.entries()) {
        const tint = Math.sin(lamp.x * 0.17 + lamp.z * 0.29);
        sources[i]!.set(lamp.x, lamp.y + 4.4, lamp.z, 0.5 + 0.5 * tint);
      }
      tiles.needsUpdate = true;
      previous = revision;
      previousLimit = limit;
    },
    apply(material: Material) {
      const base = material.onBeforeCompile,
        key = material.customProgramCacheKey();
      material.customProgramCacheKey = () => key + ":street-clusters-v1";
      material.onBeforeCompile = function (shader, renderer) {
        base.call(this, shader, renderer);
        Object.assign(shader.uniforms, {
          lampGrid: { value: tiles },
          lampOrigin: { value: origin },
          lampSources: { value: sources },
          lampLevel: level,
          lampWet: wetness,
        });
        shader.fragmentShader = shader.fragmentShader
          .replace(
            "#include <common>",
            `#include <common>
 uniform sampler2D lampGrid;
 uniform vec2 lampOrigin;
 uniform vec4 lampSources[64];
 uniform float lampLevel, lampWet;
 `,
          )
          .replace(
            "#include <lights_fragment_end>",
            `#include <lights_fragment_end>
 if(lampLevel>0.001){
 vec3 worldPoint=cameraPosition-vViewPosition*mat3(viewMatrix);
 vec2 tile=(worldPoint.xz-lampOrigin)/256.0;
 if(max(abs(tile.x-0.5),abs(tile.y-0.5))<0.5){
 ivec4 indices=ivec4(texture2D(lampGrid,tile)*255.0+0.5);
 vec3 viewDir=normalize(vViewPosition);
 for(int i=0;i<4;i++){
 int id=indices[i]-1;
 if(id<0)break;
 vec4 lamp=lampSources[id];
 vec3 delta=lamp.xyz-worldPoint;
 float d2=max(dot(delta,delta),0.01);
 vec3 L=mat3(viewMatrix)*delta*inversesqrt(d2);
 float ndl=max(dot(normal,L),0.0);
 float cutoff=max(0.0,1.0-d2/324.0);
 vec3 energy=mix(vec3(1.,0.46,0.16),vec3(1.,0.84,0.61),lamp.w)*lampLevel*(22.0*cutoff*cutoff/(4.0+d2));
 reflectedLight.directDiffuse+=energy*diffuseColor.rgb*ndl*0.62;
 vec3 H=normalize(L+viewDir);
 float spec=max(dot(normal,H),0.0);
 float grazing=pow(1.0-max(0.0,dot(viewDir,normal)),4.0);
 reflectedLight.directSpecular+=energy*ndl*(0.13+0.9*lampWet+grazing)*pow(spec,mix(48.0,105.0,lampWet));
 }
 }
 }
 `,
          );
      };
    },
    dispose() {
      tiles.dispose();
    },
  };
}
