import {
  Color,
  HalfFloatType,
  Matrix4,
  NearestFilter,
  PerspectiveCamera,
  ShaderMaterial,
  Vector2,
  WebGLRenderTarget,
  type Camera,
  type DepthTexture,
  type Object3D,
  type Scene,
  type Texture,
  type WebGLRenderer,
} from "three";

/** Objects on this layer move independently of the camera (vehicles, trams). */
export const MOTION_LAYER = 9;

/**
 * Moving bodies farther than this draw no motion vectors. Beyond it a car
 * covers a few pixels and variance clipping alone keeps it ghost-free, and
 * the limit keeps a full street of traffic from doubling its draw calls.
 */
export const MOTION_RANGE_M = 90;

/** Opt an object tree into per-object motion vectors for temporal filtering. */
export function markMoving(root: Object3D) {
  root.traverse((object) => object.layers.enable(MOTION_LAYER));
}

interface PreviousPose {
  readonly matrix: Matrix4;
  frame: number;
}

/**
 * Screen-space motion of moving objects, for TAA reprojection.
 *
 * The camera's own motion is reconstructed from depth in the resolve. Objects
 * that move with or against the camera (the chased car above all) need their
 * own previous transform, or their history is fetched from where the world
 * behind them used to be. Only objects on MOTION_LAYER are drawn, unjittered,
 * and each fragment is depth-tested by hand against the jittered scene depth
 * so occluded parts of a vehicle do not overwrite the surface in front.
 * Output: rg = previous UV minus current UV, a = 1 where an object moved.
 */
export class MotionVectors {
  private readonly target: WebGLRenderTarget;
  private readonly material: ShaderMaterial;
  private readonly previous = new WeakMap<Object3D, PreviousPose>();
  private frame = 0;
  private readonly clearColour = new Color();
  /** Culls with a short far plane; positions still use the real projection. */
  private readonly cullCamera = new PerspectiveCamera();

  constructor(depth: DepthTexture) {
    this.target = new WebGLRenderTarget(1, 1, {
      type: HalfFloatType,
      minFilter: NearestFilter,
      magFilter: NearestFilter,
      depthBuffer: true,
    });
    this.target.texture.name = "motion-vectors";
    this.material = new ShaderMaterial({
      name: "LisboaMotionVectors",
      uniforms: {
        uPreviousModel: { value: new Matrix4() },
        uPreviousViewProjection: { value: new Matrix4() },
        uViewProjection: { value: new Matrix4() },
        tDepth: { value: depth },
        uResolution: { value: new Vector2(1, 1) },
      },
      vertexShader: /* glsl */ `
        uniform mat4 uPreviousModel;
        uniform mat4 uPreviousViewProjection;
        uniform mat4 uViewProjection;
        varying vec4 vCurrent;
        varying vec4 vPrevious;
        #include <skinning_pars_vertex>
        void main() {
          #include <skinbase_vertex>
          #include <begin_vertex>
          #include <skinning_vertex>
          // A skinned body reuses this frame's pose for the previous position:
          // the rigid motion of the whole figure dominates a followed player,
          // and limb swing between two frames stays inside the clip box.
          vCurrent = uViewProjection * (modelMatrix * vec4(transformed, 1.0));
          vPrevious = uPreviousViewProjection * (uPreviousModel * vec4(transformed, 1.0));
          gl_Position = vCurrent;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDepth;
        uniform vec2 uResolution;
        varying vec4 vCurrent;
        varying vec4 vPrevious;
        void main() {
          float scene = texture2D(tDepth, gl_FragCoord.xy / uResolution).x;
          if (gl_FragCoord.z > scene + 5e-5) discard;
          vec2 motion = (vPrevious.xy / vPrevious.w - vCurrent.xy / vCurrent.w) * 0.5;
          gl_FragColor = vec4(motion, 0.0, 1.0);
        }`,
    });
    const uniforms = this.material.uniforms;
    this.material.onBeforeRender = (_renderer, _scene, _camera, _geometry, object) => {
      const entry = this.previous.get(object);
      // A pose last seen before the previous frame (culled, newly spawned) has
      // no trustworthy history; treat it as stationary relative to the world.
      const prior = entry && entry.frame === this.frame - 1 ? entry.matrix : object.matrixWorld;
      uniforms.uPreviousModel!.value.copy(prior);
      this.material.uniformsNeedUpdate = true;
      if (entry) {
        entry.matrix.copy(object.matrixWorld);
        entry.frame = this.frame;
      } else this.previous.set(object, { matrix: object.matrixWorld.clone(), frame: this.frame });
    };
  }

  get texture(): Texture {
    return this.target.texture;
  }

  setSize(width: number, height: number) {
    this.target.setSize(width, height);
    this.material.uniforms.uResolution!.value.set(width, height);
  }

  /** Draw moving objects with the exact (unjittered) current and previous view-projections. */
  render(
    renderer: WebGLRenderer,
    scene: Scene,
    camera: Camera,
    viewProjection: Matrix4,
    previousViewProjection: Matrix4,
  ) {
    this.frame++;
    const uniforms = this.material.uniforms;
    uniforms.uViewProjection!.value.copy(viewProjection);
    uniforms.uPreviousViewProjection!.value.copy(previousViewProjection);
    const mask = camera.layers.mask;
    const background = scene.background;
    const override = scene.overrideMaterial;
    const autoUpdate = scene.matrixWorldAutoUpdate;
    const shadows = renderer.shadowMap.needsUpdate;
    const alpha = renderer.getClearAlpha();
    renderer.getClearColor(this.clearColour);
    renderer.setRenderTarget(this.target);
    renderer.setClearColor(0x000000, 0);
    renderer.clear(true, true, false);
    // Interiors draw on their own layer only; vehicles are not in that view.
    const cull = (mask & 1) !== 0 ? this.cullFor(camera) : undefined;
    if (cull) {
      try {
        cull.layers.set(MOTION_LAYER);
        scene.background = null;
        scene.overrideMaterial = this.material;
        // The scene pass already updated every world matrix this frame.
        scene.matrixWorldAutoUpdate = false;
        renderer.shadowMap.needsUpdate = false;
        renderer.render(scene, cull);
      } finally {
        scene.matrixWorldAutoUpdate = autoUpdate;
        scene.background = background;
        scene.overrideMaterial = override;
        renderer.shadowMap.needsUpdate = shadows;
      }
    }
    renderer.setClearColor(this.clearColour, alpha);
  }

  private cullFor(camera: Camera) {
    const cull = this.cullCamera;
    if (!(camera as PerspectiveCamera).isPerspectiveCamera) return undefined;
    cull.copy(camera as PerspectiveCamera, false);
    cull.matrixWorldAutoUpdate = false;
    cull.matrixWorld.copy(camera.matrixWorld);
    cull.matrixWorldInverse.copy(camera.matrixWorldInverse);
    cull.far = Math.min(cull.far, MOTION_RANGE_M);
    cull.updateProjectionMatrix();
    return cull;
  }

  dispose() {
    this.target.dispose();
    this.material.dispose();
  }
}
