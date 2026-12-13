import {
  HalfFloatType,
  NearestFilter,
  RGBAFormat,
  ShaderMaterial,
  UnsignedByteType,
  WebGLRenderTarget,
} from "three";
import type { WebGLRenderer, Texture } from "three";
import { FullScreenQuad, Pass } from "three/examples/jsm/postprocessing/Pass.js";

export const MIN_LOG_LUMINANCE = -8;
export const MAX_LOG_LUMINANCE = 4;

/** Halving chain dimensions down to one pixel for GPU average-luminance reduction. */
export function luminanceMipSizes(width: number, height: number) {
  let w = Math.max(1, Math.floor(width));
  let h = Math.max(1, Math.floor(height));
  const chain: [number, number][] = [];
  while ((w > 1 || h > 1) && chain.length < 15) {
    w = Math.max(1, Math.floor(w / 2));
    h = Math.max(1, Math.floor(h / 2));
    chain.push([w, h]);
  }
  if (!chain.length || chain[chain.length - 1]![0] !== 1 || chain[chain.length - 1]![1] !== 1)
    chain.push([1, 1]);
  return chain;
}

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

/**
 * GPU average-log-luminance probe. The HDR scene is reduced through a real
 * halving mip chain; only a one-pixel encoded result is consumed by the CPU,
 * asynchronously and at least a frame after it was written.
 */
export class LuminanceProbePass extends Pass {
  readonly target = new WebGLRenderTarget(1, 1, {
    format: RGBAFormat,
    type: UnsignedByteType,
    depthBuffer: false,
    stencilBuffer: false,
  });
  private readonly reduceLogMaterial: ShaderMaterial;
  private readonly reduceAverageMaterial: ShaderMaterial;
  private readonly encodeMaterial: ShaderMaterial;
  private readonly quad: FullScreenQuad;
  private chain: WebGLRenderTarget[] = [];
  private chainWidth = 0;
  private chainHeight = 0;

  constructor() {
    super();
    this.needsSwap = false;
    const reduceFragment = (firstLevel: boolean) => /* glsl */ `
      uniform sampler2D tInput;
      uniform vec2 inputTexel;
      varying vec2 vUv;
      void main() {
        vec2 base = vUv - inputTexel * 0.5;
        vec4 total = vec4(0.0);
        for (int y = 0; y < 2; y++) {
          for (int x = 0; x < 2; x++) {
            vec2 uv = base + vec2(float(x), float(y)) * inputTexel;
            vec3 colour = texture2D(tInput, uv).rgb;
            ${
              firstLevel
                ? "float value = log(max(dot(colour, vec3(0.2126, 0.7152, 0.0722)), 0.00001));"
                : "float value = texture2D(tInput, uv).r;"
            }
            total.r += value;
          }
        }
        gl_FragColor = vec4(total.r * 0.25, 0.0, 0.0, 1.0);
      }`;
    this.reduceLogMaterial = new ShaderMaterial({
      uniforms: { tInput: { value: null }, inputTexel: { value: { x: 1, y: 1 } } },
      vertexShader: VERTEX,
      fragmentShader: reduceFragment(true),
      depthTest: false,
      depthWrite: false,
    });
    this.reduceAverageMaterial = new ShaderMaterial({
      uniforms: { tInput: { value: null }, inputTexel: { value: { x: 1, y: 1 } } },
      vertexShader: VERTEX,
      fragmentShader: reduceFragment(false),
      depthTest: false,
      depthWrite: false,
    });
    this.encodeMaterial = new ShaderMaterial({
      uniforms: { tInput: { value: null } },
      vertexShader: VERTEX,
      fragmentShader: /* glsl */ `
        uniform sampler2D tInput;
        varying vec2 vUv;
        void main() {
          float logAverage = texture2D(tInput, vUv).r;
          float encoded = clamp((logAverage - (${MIN_LOG_LUMINANCE.toFixed(1)})) / ${(MAX_LOG_LUMINANCE - MIN_LOG_LUMINANCE).toFixed(1)}, 0.0, 1.0);
          gl_FragColor = vec4(encoded, 0.0, 0.0, 1.0);
        }`,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.reduceLogMaterial);
  }

  private disposeChain() {
    for (const target of this.chain) target.dispose();
    this.chain = [];
    this.chainWidth = 0;
    this.chainHeight = 0;
  }

  private ensureChain(width: number, height: number) {
    if (width === this.chainWidth && height === this.chainHeight && this.chain.length) return;
    this.disposeChain();
    for (const [w, h] of luminanceMipSizes(width, height)) {
      this.chain.push(
        new WebGLRenderTarget(w, h, {
          format: RGBAFormat,
          type: HalfFloatType,
          depthBuffer: false,
          stencilBuffer: false,
          minFilter: NearestFilter,
          magFilter: NearestFilter,
        }),
      );
    }
    this.chainWidth = width;
    this.chainHeight = height;
  }

  override render(
    renderer: WebGLRenderer,
    _writeBuffer: unknown,
    readBuffer: { texture: Texture; width?: number; height?: number },
  ) {
    const width = Math.max(
      1,
      Math.floor(
        readBuffer.width ??
          (readBuffer.texture.image as { width?: number } | undefined)?.width ??
          1,
      ),
    );
    const height = Math.max(
      1,
      Math.floor(
        readBuffer.height ??
          (readBuffer.texture.image as { height?: number } | undefined)?.height ??
          1,
      ),
    );
    this.ensureChain(width, height);
    const previous = renderer.getRenderTarget();
    let input: Texture = readBuffer.texture;
    let inputWidth = width;
    let inputHeight = height;
    for (const [index, target] of this.chain.entries()) {
      const material = index === 0 ? this.reduceLogMaterial : this.reduceAverageMaterial;
      material.uniforms.tInput!.value = input;
      (material.uniforms.inputTexel!.value as { x: number; y: number }).x = 1 / inputWidth;
      (material.uniforms.inputTexel!.value as { x: number; y: number }).y = 1 / inputHeight;
      this.quad.material = material;
      renderer.setRenderTarget(target);
      this.quad.render(renderer);
      input = target.texture;
      inputWidth = target.width;
      inputHeight = target.height;
    }
    this.encodeMaterial.uniforms.tInput!.value = input;
    this.quad.material = this.encodeMaterial;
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
    this.disposeChain();
    this.target.dispose();
    this.reduceLogMaterial.dispose();
    this.reduceAverageMaterial.dispose();
    this.encodeMaterial.dispose();
    this.quad.dispose();
  }
}
