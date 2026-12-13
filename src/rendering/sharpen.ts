import { Vector2 } from "three";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";

export function sharpeningForRenderScale(renderScale: number, enabled = true) {
  if (!enabled || !Number.isFinite(renderScale)) return 0;
  const scale = Math.max(0.5, Math.min(1.5, renderScale));
  if (scale >= 0.995) return 0.06;
  return Math.min(0.42, Math.max(0, 0.1 + (1 - scale) * 0.42));
}

export const ContrastAdaptiveSharpenShader = {
  name: "LisboaContrastAdaptiveSharpenShader",
  uniforms: {
    tDiffuse: { value: null },
    resolution: { value: new Vector2(1, 1) },
    strength: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 resolution;
    uniform float strength;
    varying vec2 vUv;
    void main() {
      vec2 texel = 1.0 / max(resolution, vec2(1.0));
      vec3 centre = texture2D(tDiffuse, vUv).rgb;
      vec3 north = texture2D(tDiffuse, vUv + vec2(0.0, texel.y)).rgb;
      vec3 south = texture2D(tDiffuse, vUv - vec2(0.0, texel.y)).rgb;
      vec3 east = texture2D(tDiffuse, vUv + vec2(texel.x, 0.0)).rgb;
      vec3 west = texture2D(tDiffuse, vUv - vec2(texel.x, 0.0)).rgb;
      vec3 cross = north + south + east + west;
      vec3 sharpened = centre + (centre * 4.0 - cross) * strength;
      vec3 low = min(centre, min(min(north, south), min(east, west)));
      vec3 high = max(centre, max(max(north, south), max(east, west)));
      vec3 softClamp = mix(low, high, 0.5);
      low = mix(low, softClamp, 0.08);
      high = mix(high, softClamp, 0.08);
      gl_FragColor = vec4(clamp(sharpened, low, high), texture2D(tDiffuse, vUv).a);
    }`,
};

export function createSharpenPass() {
  const pass = new ShaderPass(ContrastAdaptiveSharpenShader);
  return {
    pass,
    setSize(width: number, height: number) {
      pass.uniforms.resolution!.value.set(Math.max(1, width), Math.max(1, height));
    },
    setStrength(strength: number) {
      const value = Math.max(0, Math.min(0.5, strength));
      pass.uniforms.strength!.value = value;
      pass.enabled = value > 0.001;
    },
  };
}
