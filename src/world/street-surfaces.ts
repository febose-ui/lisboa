import { RepeatWrapping, TextureLoader, type Texture } from "three";

// City-wide samplers survive individual chunk eviction. The colour scans are
// sampled as relative brightness, retaining the local limestone / road palette.
const scans = new Map<string, { value: Texture | null; ready: { value: number } }>();
export function surfaceScan(name: string) {
  const cached = scans.get(name);
  if (cached) return cached;
  const ready = { value: 0 };
  const scan = { value: null as Texture | null, ready };
  if (typeof document !== "undefined") {
    scan.value = new TextureLoader().load(`${import.meta.env.BASE_URL}textures/${name}.jpg`, () => {
      ready.value = 1;
    });
    scan.value.wrapS = scan.value.wrapT = RepeatWrapping;
    scan.value.anisotropy = 8;
    scans.set(name, scan);
  }
  return scan;
}

export function streetUniforms() {
  const stone = surfaceScan("cobblestone_04"),
    tar = surfaceScan("asphalt_02");
  const relief = surfaceScan("cobblestone_04_normal"),
    grit = surfaceScan("asphalt_02_normal");
  return {
    uStone: stone,
    uTar: tar,
    uRelief: relief,
    uGrit: grit,
    stoneReady: stone.ready,
    tarReady: tar.ready,
    reliefReady: relief.ready,
    gritReady: grit.ready,
  };
}

export const STREET_SURFACES = /* glsl */ `
  uniform sampler2D uStone,uTar,uRelief,uGrit;
  uniform float stoneReady,tarReady,reliefReady,gritReady;
  // Tangents follow Rua Augusta, including on the terrain under the road meshes.
  const mat2 streetBasis=mat2(.957,-.29,-.29,-.957);
  vec2 settUv(vec2 p){return streetBasis*p/2.28;}
  float stoneTone(vec2 p){
    vec3 scan=texture2D(uStone,settUv(p)).rgb;
    float value=dot(scan,vec3(.25,.6,.15));
    float wear=texture2D(uTar,p*.073).g;
    return mix(1.,clamp(1.+(value-.336)*4.7+(wear-.34)*tarReady*.63,.19,1.52),stoneReady);
  }
  float roadTone(vec2 p){
    float close=texture2D(uTar,p/4.3).r;
    float worn=texture2D(uTar,p.yx/13.7).g;
    return mix(1.,clamp(.99+2.7*(close-.34)+1.4*(worn-.34),.32,1.8),tarReady);
  }
  vec3 streetNormal(vec3 base,vec2 p,float stone,float tar){
    vec2 cuts=streetBasis*(texture2D(uRelief,settUv(p)).rg*2.-1.);
    vec2 grit=texture2D(uGrit,p/4.3).rg*2.-1.;
    vec2 slope=cuts*(stone*reliefReady*.64)+grit*(tar*gritReady*.25);
    return normalize(base + mat3(viewMatrix)*vec3(slope.x,0.,slope.y));
  }
`;
