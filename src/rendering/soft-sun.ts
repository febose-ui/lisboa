import { ShaderChunk } from "three";

/** An orthographic shadow depth difference is linear in metres. Convert
 * beam divergence into a disk radius in texels, supplied via shadowRadius. */
export function penumbraScale(texelMetres: number, depthRange: number) {
  return (Math.tan((0.265 * Math.PI) / 180) * depthRange) / Math.max(1e-6, texelMetres);
}

const disk = /* glsl */ `
vec2 lisboaDisk(int sampleIndex, float rotation) {
  float angle = rotation + float(sampleIndex)*2.39996323;
  return vec2(cos(angle),sin(angle))*sqrt((float(sampleIndex)+0.5)/16.0);
}
float getShadow(sampler2D mapDepth, vec2 dimensions, float intensity, float bias,
                float slope, vec4 projected) {
  vec3 p = projected.xyz / projected.w;
  if (any(lessThan(p,vec3(0.0))) || any(greaterThan(p,vec3(1.0)))) return 1.0;
  float rotation = 6.2831853 * fract(52.982 * fract(dot(floor(p.xy * dimensions),vec2(0.06711,0.00584))));
  float receiver = p.z + bias;
  float sum = 0.0;
  float count = 0.0;
  for(int j=0;j<16;++j){
    float blocker = texture2D(mapDepth, p.xy + 4.0*lisboaDisk(j,rotation)/dimensions).r;
    if(blocker<receiver){sum+=blocker;count+=1.0;}
  }
  if(count==0.0)return 1.0;
  float radius = clamp((receiver-sum/count)*slope,0.85,5.5);
  float visibility = 0.0;
  for(int j=0;j<16;++j){
    float depth = texture2D(mapDepth,p.xy + radius*lisboaDisk(j,rotation+1.57)/dimensions).r;
    visibility += step(receiver,depth);
  }
  return mix(1.0,visibility/16.0,intensity);
}
`;

export function sunFilter(source: string, pcss: boolean, debug: boolean) {
  if (pcss) {
    const chunk = ShaderChunk.shadowmap_pars_fragment;
    const start = chunk.lastIndexOf("float getShadow(");
    const end = chunk.indexOf("#if NUM_SUN_LIGHT_SHADOWS", start);
    if (start < 0 || end < 0) throw new Error("Unrecognised directional shadow shader");
    source = source.replace(
      "#include <shadowmap_pars_fragment>",
      chunk.slice(0, start) + disk + "\n#endif\n" + chunk.slice(end),
    );
  }
  let light = ShaderChunk.lights_fragment_begin.replace(
    "0.25 * pow( closestEdge, 2.0 )",
    "max(0.00001, 0.10 * closestEdge)",
  );
  if (debug)
    light = light.replace(
      "vec3 prevColor = directLight.color;",
      `
    directLight.color *= 0.6 + 0.4 * cos(vec3(0.0,2.1,4.2)+float(UNROLLED_LOOP_INDEX)*1.6);
    vec3 prevColor = directLight.color;`,
    );
  return source.replace("#include <lights_fragment_begin>", light);
}
