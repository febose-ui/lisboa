/** The central island lies between the two mapped Praça Dom Pedro IV
 * carriageways, rotated 18 degrees from the north-south axis. */
const centreX = -251,
  centreZ = -687,
  sine = 0.309017,
  cosine = 0.951057;
const halfWidth = 20,
  halfLength = 63,
  period = 4.8,
  amplitude = 0.78,
  wavelength = 8.4;
export function rossioStone(x: number, z: number) {
  const u = (x - centreX) * cosine - (z - centreZ) * sine;
  const v = (x - centreX) * sine + (z - centreZ) * cosine;
  const margin = Math.min(halfWidth - Math.abs(u), halfLength - Math.abs(v));
  if (margin < 0) return "outside";
  if (margin < 1.3) return margin < 0.24 || margin > 1.05 ? "basalt" : "limestone";
  const phase = (v + amplitude * Math.sin((2 * Math.PI * u) / wavelength)) / period;
  return phase - Math.floor(phase) < 0.42 ? "basalt" : "limestone";
}

export const ROSSIO_GLSL = /* glsl */ `
 vec2 rossio=mat2(${cosine},${sine},-${sine},${cosine})*(groundXZ-vec2(${centreX}.0,${centreZ}.0));
 float margin=min(${halfWidth}.0-abs(rossio.x),${halfLength}.0-abs(rossio.y));
 if(margin>0.0){
   // Snap colour to individual stones up close, integrate the pattern
   // across the pixel footprint at distance.
   vec2 courses=mix(floor(rossio*12.0+0.5)/12.0,rossio,smoothstep(0.018,0.12,terrainPixel));
   float wave=(courses.y+${amplitude}*sin(courses.x*${(2 * Math.PI) / wavelength}))/${period};
   float edge=abs(fract(wave-0.21+0.5)-0.5);
   float aa=clamp(terrainPixel*0.16,0.003,0.20);
   float dark=1.0-smoothstep(0.21-aa,0.21+aa,edge);
   float border=1.0-smoothstep(0.22,0.26,margin)+smoothstep(1.02,1.08,margin);
   dark=mix(border,dark,smoothstep(1.27,1.33,margin));
   basalt=max(basalt,dark);
   terrainCalcada*=mix(vec3(1.08),vec3(0.13,0.156,0.19),dark);
 }
`;
