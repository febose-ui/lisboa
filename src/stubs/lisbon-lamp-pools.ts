import { makeDataTexture } from "../rendering/texture-factory";
import { RGFormat, Vector2, Vector4, type Material } from "three";
import type { Vec2, Vec3 } from "../contracts";

const SIZE = 256;
const RADIUS = 12;

/** One metre per texel. R stores irradiance and G stores street elevation + 16 m.
 * Take the strongest local source to avoid blowing out closely spaced lamps. */
export function createStreetLighting() {
  const data = new Uint8Array(SIZE * SIZE * 2);
  const texture = makeDataTexture(
    { name: `lamp-pool-field`, role: "data", sampling: "linear" },
    data,
    SIZE,
    SIZE,
    RGFormat,
  );
  const origin = new Vector2();
  const amount = { value: 0 };
  const beam = new Vector4();
  const beamHeight = new Vector2();
  let revision = -1;
  let active = false;

  function add({ x, y, z }: Vec3) {
    const u = x - origin.x - 0.5,
      v = z - origin.y - 0.5;
    if (u < -RADIUS || v < -RADIUS || u >= SIZE + RADIUS || v >= SIZE + RADIUS) return;
    for (let j = Math.max(0, Math.ceil(v - RADIUS)); j <= Math.min(SIZE - 1, v + RADIUS); j++) {
      for (let i = Math.max(0, Math.ceil(u - RADIUS)); i <= Math.min(SIZE - 1, u + RADIUS); i++) {
        const d = ((i - u) ** 2 + (j - v) ** 2) / (RADIUS * RADIUS);
        if (d >= 1) continue;
        const level = Math.round((255 * (1 - d) ** 2) / (1 + 3 * d));
        const index = (j * SIZE + i) * 2;
        if (level <= data[index]!) continue;
        data[index] = level;
        data[index + 1] = Math.min(255, Math.max(0, Math.round(y + 16)));
      }
    }
  }

  return {
    update(eye: Vec2, version: number, glow: number, visit: (add: (lamp: Vec3) => void) => void) {
      amount.value = glow;
      if (glow <= 0) return;
      const x = Math.round(eye.x / 24) * 24 - SIZE / 2;
      const z = Math.round(eye.z / 24) * 24 - SIZE / 2;
      if (active && revision === version && origin.x === x && origin.y === z) return;
      active = true;
      revision = version;
      origin.set(x, z);
      data.fill(0);
      visit(add);
      texture.needsUpdate = true;
    },
    sample(point: Vec3) {
      if (!active || amount.value === 0) return 0;
      const x = point.x - origin.x - 0.5,
        z = point.z - origin.y - 0.5;
      const i = Math.floor(x),
        j = Math.floor(z);
      if (i < 0 || j < 0 || i >= SIZE - 1 || j >= SIZE - 1) return 0;
      const offset = (j * SIZE + i) * 2;
      const u = x - i,
        v = z - j;
      const a = data[offset]! * (1 - u) + data[offset + 2]! * u;
      const b = data[offset + SIZE * 2]! * (1 - u) + data[offset + SIZE * 2 + 2]! * u;
      return ((a * (1 - v) + b * v) * amount.value) / 255;
    },
    headlights(car: Vec3, heading: number, nose: number, intensity: number) {
      const dx = -Math.sin(heading),
        dz = -Math.cos(heading);
      beam.set(car.x + dx * nose, car.z + dz * nose, dx, dz);
      beamHeight.set(car.y, intensity);
    },
    apply(material: Material, wall = false) {
      const base = material.onBeforeCompile;
      const key = material.customProgramCacheKey();
      material.customProgramCacheKey = () => key + ":street-light-" + wall;
      material.onBeforeCompile = function (shader, renderer) {
        base.call(this, shader, renderer);
        Object.assign(shader.uniforms, {
          streetField: { value: texture },
          streetOrigin: { value: origin },
          streetNight: amount,
          dippedBeam: { value: beam },
          beamLevel: { value: beamHeight },
        });
        shader.vertexShader = shader.vertexShader
          .replace("#include <common>", "#include <common>\nvarying vec3 streetPoint;")
          .replace(
            "#include <begin_vertex>",
            "#include <begin_vertex>\nstreetPoint=(modelMatrix*vec4(transformed,1.0)).xyz;",
          );
        shader.fragmentShader = shader.fragmentShader
          .replace(
            "#include <common>",
            `#include <common>
          varying vec3 streetPoint;
          uniform sampler2D streetField;
          uniform vec2 streetOrigin;
          uniform float streetNight;
          uniform vec4 dippedBeam;
          uniform vec2 beamLevel;`,
          )
          .replace(
            "#include <emissivemap_fragment>",
            /* glsl */ `#include <emissivemap_fragment>
          if(streetNight>0.001){
            vec2 fieldUV=(streetPoint.xz-streetOrigin)/${SIZE}.0;
            vec2 edge=abs(fieldUV-0.5);
            vec2 lightData=texture2D(streetField,fieldUV).rg;
            float heightAbove=streetPoint.y-(lightData.g*255.0-16.0);
            float falloff=1.0-smoothstep(0.35,0.49,max(edge.x,edge.y));
            float glow=lightData.r*falloff*streetNight*1.18;
            ${
              wall
                ? `
            glow *= 1.0-smoothstep(0.5,6.8,abs(heightAbove-3.6));
            totalEmissiveRadiance += diffuseColor.rgb*vec3(0.43,0.205,0.071)*glow;`
                : `
            glow *= 1.0-smoothstep(2.4,7.2,abs(heightAbove));
            totalEmissiveRadiance += (min(diffuseColor.rgb,vec3(0.28))+0.052)*vec3(0.50,0.275,0.115)*glow;
            totalEmissiveRadiance += (min(diffuseColor.rgb,vec3(0.09))+0.031)*vec3(0.075,0.103,0.163)*streetNight;`
            }
          }
          ${
            wall
              ? ""
              : `
          if(beamLevel.y>0.001){
            vec2 delta=streetPoint.xz-dippedBeam.xy;
            float depth=dot(delta,dippedBeam.zw);
            float side=abs(dot(delta,vec2(dippedBeam.w,-dippedBeam.z)));
            float spread=0.55+max(depth,0.0)*0.11;
            float beamWidth=side/spread;
            float cone=exp(-beamWidth*beamWidth*1.45)*smoothstep(0.0,2.8,depth)*(1.0-smoothstep(10.0,32.0,depth));
            cone *= 1.0-smoothstep(1.0,2.0+0.23*max(0.0,depth),abs(streetPoint.y-beamLevel.x));
            totalEmissiveRadiance += (min(diffuseColor.rgb,vec3(0.22))+0.052)*vec3(0.34,0.25,0.145)*cone*beamLevel.y;
          }`
          }
        `,
          );
      };
    },
    dispose() {
      texture.dispose();
    },
  };
}
