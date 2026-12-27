import {
  HalfFloatType,
  Matrix4,
  NearestFilter,
  ShaderMaterial,
  Vector2,
  Vector3,
  WebGLRenderTarget,
} from "three";
import type { DepthTexture, PerspectiveCamera, Texture, WebGLRenderer } from "three";
import { FullScreenQuad, Pass } from "three/examples/jsm/postprocessing/Pass.js";
import { MOTION_BLUR, maxBlurPixels, shutterScale, tileGrid } from "./motion-blur-math";
import { isCameraCut } from "./taa-math";

const vertexShader = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

/** Screen velocity in scene pixels over the shutter, plus linear depth. */
const velocityShader = /* glsl */ `
uniform sampler2D tDepth;
uniform sampler2D tMotion;
uniform float uHasMotion;
uniform mat4 uInverseViewProjection;
uniform mat4 uPreviousViewProjection;
uniform vec2 uResolution;
uniform float uScale;
uniform float uMaxPixels;
uniform float uNear;
uniform float uFar;
varying vec2 vUv;
void main() {
  float depth = texture2D(tDepth, vUv).x;
  vec4 world = uInverseViewProjection * vec4(vUv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
  world /= world.w;
  vec4 previous = uPreviousViewProjection * world;
  vec2 previousUv = previous.w > 0.0 ? previous.xy / previous.w * 0.5 + 0.5 : vUv;
  if (uHasMotion > 0.5) {
    vec4 object = texture2D(tMotion, vUv);
    if (object.a > 0.5) previousUv = vUv + object.xy;
  }
  vec2 velocity = (vUv - previousUv) * uResolution * uScale;
  float speed = length(velocity);
  if (speed > uMaxPixels) velocity *= uMaxPixels / speed;
  float linear = uNear * uFar / (uFar - depth * (uFar - uNear));
  gl_FragColor = vec4(velocity, linear, 1.0);
}`;

/** Largest velocity in each tile, read on a 2-pixel lattice. */
const tileMaxShader = /* glsl */ `
uniform sampler2D tVelocity;
uniform vec2 uResolution;
varying vec2 vUv;
void main() {
  vec2 base = floor(gl_FragCoord.xy) * ${MOTION_BLUR.tile.toFixed(1)};
  vec2 best = vec2(0.0);
  float bestLength = 0.0;
  for (int y = 0; y < ${MOTION_BLUR.tile / 2}; y++) {
    for (int x = 0; x < ${MOTION_BLUR.tile / 2}; x++) {
      vec2 pixel = min(base + vec2(float(x), float(y)) * 2.0 + 0.5, uResolution - 0.5);
      vec2 velocity = texture2D(tVelocity, pixel / uResolution).xy;
      float speed = dot(velocity, velocity);
      if (speed > bestLength) {
        bestLength = speed;
        best = velocity;
      }
    }
  }
  gl_FragColor = vec4(best, 0.0, 1.0);
}`;

/** Dominant velocity over the 3x3 tile neighbourhood. */
const neighbourMaxShader = /* glsl */ `
uniform sampler2D tTiles;
uniform vec2 uTiles;
varying vec2 vUv;
void main() {
  vec2 best = vec2(0.0);
  float bestLength = 0.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 velocity = texture2D(tTiles, (floor(gl_FragCoord.xy) + vec2(float(x), float(y)) + 0.5) / uTiles).xy;
      float speed = dot(velocity, velocity);
      if (speed > bestLength) {
        bestLength = speed;
        best = velocity;
      }
    }
  }
  gl_FragColor = vec4(best, 0.0, 1.0);
}`;

/**
 * Reconstruction filter after McGuire et al. 2012: taps along the dominant
 * neighbourhood velocity, weighted so a sharp foreground stays sharp over a
 * blurred background and a blurred foreground spreads over a sharp one.
 */
const gatherShader = /* glsl */ `
uniform sampler2D tDiffuse;
uniform sampler2D tVelocity;
uniform sampler2D tNeighbour;
uniform vec2 uResolution;
uniform float uFrame;
varying vec2 vUv;
float cone(float distance, float radius) {
  return clamp(1.0 - distance / max(radius, 1e-3), 0.0, 1.0);
}
float cylinder(float distance, float radius) {
  return 1.0 - smoothstep(0.95 * radius, 1.05 * radius + 1e-3, distance);
}
float atOrInFront(float candidate, float reference) {
  float soft = max(0.2, 0.02 * reference);
  return clamp(1.0 - (candidate - reference) / soft, 0.0, 1.0);
}
float hash(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}
void main() {
  vec4 centre = texture2D(tDiffuse, vUv);
  vec2 dominant = texture2D(tNeighbour, vUv).xy;
  float reach = length(dominant);
  if (reach < ${MOTION_BLUR.minPixels.toFixed(2)}) {
    gl_FragColor = centre;
    return;
  }
  vec3 own = texture2D(tVelocity, vUv).xyz;
  float ownRadius = 0.5 * length(own.xy);
  float weight = 1.0 / max(ownRadius, 1.0);
  vec3 sum = centre.rgb * weight;
  float jitter = hash(gl_FragCoord.xy + uFrame) - 0.5;
  for (int i = 0; i < ${MOTION_BLUR.samples}; i++) {
    float t = (float(i) + 0.5 + jitter) / ${MOTION_BLUR.samples.toFixed(1)} - 0.5;
    vec2 offset = dominant * t;
    vec2 uv = vUv + offset / uResolution;
    float distance = length(offset);
    vec3 other = texture2D(tVelocity, uv).xyz;
    float otherRadius = 0.5 * length(other.xy);
    float contribution =
      atOrInFront(other.z, own.z) * cone(distance, otherRadius) +
      atOrInFront(own.z, other.z) * cone(distance, ownRadius) +
      cylinder(distance, otherRadius) * cylinder(distance, ownRadius) * 2.0;
    sum += texture2D(tDiffuse, uv).rgb * contribution;
    weight += contribution;
  }
  gl_FragColor = vec4(sum / weight, centre.a);
}`;

function target(width: number, height: number, name: string) {
  const result = new WebGLRenderTarget(width, height, {
    type: HalfFloatType,
    depthBuffer: false,
    minFilter: NearestFilter,
    magFilter: NearestFilter,
  });
  result.texture.name = name;
  return result;
}

/**
 * Camera and per-object motion blur from the TAA velocity data (R12.5). Runs
 * in linear HDR after the temporal resolve, so lamps streak with their energy.
 * The pipeline enables it only while `strength` is above zero.
 */
export class MotionBlurPass extends Pass {
  /** Shutter fraction of a 60 Hz frame; 0 disables the pass. */
  strength = 0;
  /** Seconds since the previous presented frame. */
  frameSeconds: number = MOTION_BLUR.referenceSeconds;
  /** Per-object motion from the temporal resolve this frame, if any. */
  objectMotion: () => Texture | null = () => null;

  private readonly velocity = target(1, 1, "motion-blur-velocity");
  private readonly tiles = target(1, 1, "motion-blur-tiles");
  private readonly neighbours = target(1, 1, "motion-blur-neighbours");
  private readonly velocityMaterial: ShaderMaterial;
  private readonly tileMaterial: ShaderMaterial;
  private readonly neighbourMaterial: ShaderMaterial;
  private readonly gatherMaterial: ShaderMaterial;
  private readonly quad = new FullScreenQuad();
  private readonly viewProjection = new Matrix4();
  private readonly previousViewProjection = new Matrix4();
  private readonly position = new Vector3();
  private previousPosition: [number, number, number] | undefined;
  /** Reused per frame; swapped with previousPosition, so no per-frame arrays. */
  private spare: [number, number, number] = [0, 0, 0];
  private width = 1;
  private height = 1;
  private frame = 0;

  constructor(
    private readonly camera: PerspectiveCamera,
    depth: DepthTexture,
  ) {
    super();
    this.enabled = false;
    const material = (fragmentShader: string, uniforms: ShaderMaterial["uniforms"]) =>
      new ShaderMaterial({
        uniforms,
        vertexShader,
        fragmentShader,
        depthTest: false,
        depthWrite: false,
      });
    this.velocityMaterial = material(velocityShader, {
      tDepth: { value: depth },
      tMotion: { value: null },
      uHasMotion: { value: 0 },
      uInverseViewProjection: { value: new Matrix4() },
      uPreviousViewProjection: { value: new Matrix4() },
      uResolution: { value: new Vector2(1, 1) },
      uScale: { value: 0 },
      uMaxPixels: { value: 4 },
      uNear: { value: camera.near },
      uFar: { value: camera.far },
    });
    this.tileMaterial = material(tileMaxShader, {
      tVelocity: { value: this.velocity.texture },
      uResolution: { value: new Vector2(1, 1) },
    });
    this.neighbourMaterial = material(neighbourMaxShader, {
      tTiles: { value: this.tiles.texture },
      uTiles: { value: new Vector2(1, 1) },
    });
    this.gatherMaterial = material(gatherShader, {
      tDiffuse: { value: null },
      tVelocity: { value: this.velocity.texture },
      tNeighbour: { value: this.neighbours.texture },
      uResolution: { value: new Vector2(1, 1) },
      uFrame: { value: 0 },
    });
  }

  override setSize(width: number, height: number) {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    const [tilesX, tilesY] = tileGrid(this.width, this.height);
    this.velocity.setSize(this.width, this.height);
    this.tiles.setSize(tilesX, tilesY);
    this.neighbours.setSize(tilesX, tilesY);
    this.velocityMaterial.uniforms.uResolution!.value.set(this.width, this.height);
    this.velocityMaterial.uniforms.uMaxPixels!.value = maxBlurPixels(this.width);
    this.tileMaterial.uniforms.uResolution!.value.set(this.width, this.height);
    this.neighbourMaterial.uniforms.uTiles!.value.set(tilesX, tilesY);
    this.gatherMaterial.uniforms.uResolution!.value.set(this.width, this.height);
    this.previousPosition = undefined;
  }

  /** Forget the previous camera, for example after a teleport. */
  reset() {
    this.previousPosition = undefined;
  }

  override render(
    renderer: WebGLRenderer,
    writeBuffer: WebGLRenderTarget,
    readBuffer: WebGLRenderTarget,
  ) {
    const camera = this.camera;
    camera.updateMatrixWorld();
    this.viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    camera.getWorldPosition(this.position);
    const here = this.spare;
    here[0] = this.position.x;
    here[1] = this.position.y;
    here[2] = this.position.z;
    const scale = shutterScale(this.strength, this.frameSeconds);
    const valid =
      this.previousPosition !== undefined && !isCameraCut(this.previousPosition, here) && scale > 0;
    const velocity = this.velocityMaterial.uniforms;
    velocity.uInverseViewProjection!.value.copy(this.viewProjection).invert();
    velocity.uPreviousViewProjection!.value.copy(
      valid ? this.previousViewProjection : this.viewProjection,
    );
    velocity.uScale!.value = valid ? scale : 0;
    velocity.uNear!.value = camera.near;
    velocity.uFar!.value = camera.far;
    const motion = valid ? this.objectMotion() : null;
    velocity.tMotion!.value = motion;
    velocity.uHasMotion!.value = motion ? 1 : 0;
    this.previousViewProjection.copy(this.viewProjection);
    this.spare = this.previousPosition ?? [0, 0, 0];
    this.previousPosition = here;

    this.draw(renderer, this.velocityMaterial, this.velocity);
    this.draw(renderer, this.tileMaterial, this.tiles);
    this.draw(renderer, this.neighbourMaterial, this.neighbours);
    const gather = this.gatherMaterial.uniforms;
    gather.tDiffuse!.value = readBuffer.texture;
    gather.uFrame!.value = this.frame = (this.frame + 1) % 1024;
    this.draw(renderer, this.gatherMaterial, this.renderToScreen ? null : writeBuffer);
  }

  private draw(
    renderer: WebGLRenderer,
    material: ShaderMaterial,
    output: WebGLRenderTarget | null,
  ) {
    this.quad.material = material;
    renderer.setRenderTarget(output);
    this.quad.render(renderer);
  }

  override dispose() {
    this.velocity.dispose();
    this.tiles.dispose();
    this.neighbours.dispose();
    this.velocityMaterial.dispose();
    this.tileMaterial.dispose();
    this.neighbourMaterial.dispose();
    this.gatherMaterial.dispose();
    this.quad.dispose();
  }
}
