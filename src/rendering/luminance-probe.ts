import { RGBAFormat, ShaderMaterial, UnsignedByteType, WebGLRenderTarget } from "three";
import type { WebGLRenderer, Texture } from "three";
import { FullScreenQuad, Pass } from "three/examples/jsm/postprocessing/Pass.js";

const MIN_LOG_LUMINANCE = -8;
const MAX_LOG_LUMINANCE = 4;

/**
 * GPU-only average-log-luminance probe. A pass renders a compact 8x8 tap
 * reduction into a one-pixel target; the CPU consumes it one or more frames
 * later through WebGL's asynchronous pixel-pack fence path.
 */
export class LuminanceProbePass extends Pass {
  readonly target = new WebGLRenderTarget(1, 1, {
    format: RGBAFormat,
    type: UnsignedByteType,
    depthBuffer: false,
    stencilBuffer: false,
  });
  private readonly material: ShaderMaterial;
  private readonly quad: FullScreenQuad;

  constructor() {
    super();
    this.needsSwap = false;
    this.material = new ShaderMaterial({
      uniforms: { tScene: { value: null } },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tScene;
        varying vec2 vUv;
        void main() {
          float total = 0.0;
          for (int y = 0; y < 8; y++) {
            for (int x = 0; x < 8; x++) {
              vec2 uv = (vec2(float(x) + 0.5, float(y) + 0.5)) / 8.0;
              vec3 colour = texture2D(tScene, uv).rgb;
              float lum = max(dot(colour, vec3(0.2126, 0.7152, 0.0722)), 0.00001);
              total += log(lum);
            }
          }
          float encoded = clamp((total / 64.0 - (${MIN_LOG_LUMINANCE.toFixed(1)})) / ${(MAX_LOG_LUMINANCE - MIN_LOG_LUMINANCE).toFixed(1)}, 0.0, 1.0);
          gl_FragColor = vec4(encoded, 0.0, 0.0, 1.0);
        }`,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.material);
  }

  override render(
    renderer: WebGLRenderer,
    _writeBuffer: unknown,
    readBuffer: { texture: Texture },
  ) {
    this.material.uniforms.tScene!.value = readBuffer.texture;
    const previous = renderer.getRenderTarget();
    renderer.setRenderTarget(this.target);
    this.quad.render(renderer);
    renderer.setRenderTarget(previous);
  }

  async readLogAverage(renderer: WebGLRenderer) {
    const buffer = new Uint8Array(4);
    await renderer.readRenderTargetPixelsAsync(this.target, 0, 0, 1, 1, buffer);
    const encoded = buffer[0]! / 255;
    return MIN_LOG_LUMINANCE + encoded * (MAX_LOG_LUMINANCE - MIN_LOG_LUMINANCE);
  }

  override dispose() {
    this.target.dispose();
    this.material.dispose();
    this.quad.dispose();
  }
}
