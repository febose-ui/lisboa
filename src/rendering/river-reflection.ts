import { riverVisibility } from "./river-visibility";
import {
  Frustum,
  HalfFloatType,
  Matrix4,
  PerspectiveCamera,
  Plane,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderTarget,
  type Scene,
  type WebGLRenderer,
  type Object3D,
} from "three";
import type { TagusEnvironment } from "../world/env/environment";
import type { RenderProfile } from "./render-profile";

const RIVER_LAYER = 7;
export function reflectInRiver(root: Object3D) {
  root.traverse((object) => object.layers.enable(RIVER_LAYER));
}

/** Reflect the actual view (including roll) and replace its near plane with
 * the river plane. Points below the quays cannot appear over the skyline. */
export function reflectedView(source: PerspectiveCamera, level: number, mirror: PerspectiveCamera) {
  source.updateMatrixWorld();
  mirror.position.setFromMatrixPosition(source.matrixWorld);
  mirror.position.y = 2 * level - mirror.position.y;
  mirror.up.setFromMatrixColumn(source.matrixWorld, 1);
  mirror.up.y *= -1;
  source.getWorldDirection(look);
  look.y *= -1;
  mirror.lookAt(look.add(mirror.position));
  mirror.near = source.near;
  mirror.far = source.far;
  mirror.updateMatrixWorld();
  mirror.projectionMatrix.copy(source.projectionMatrix);
  // Reserve a border for ripple displacement. Without it the fallback
  // reflection appears as two bright vertical strips in dark river shots.
  const e = mirror.projectionMatrix.elements;
  e[0] *= 0.9;
  e[5] *= 0.84;
  mirror.projectionMatrixInverse.copy(mirror.projectionMatrix).invert();
  plane.normal.set(0, 1, 0);
  plane.constant = -level;
  plane.applyMatrix4(mirror.matrixWorldInverse);
  clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
  corner
    .set(Math.sign(clip.x) || 1, Math.sign(clip.y) || 1, 1, 1)
    .applyMatrix4(mirror.projectionMatrixInverse);
  const denominator = clip.dot(corner);
  if (denominator < 0.00001) return false;
  clip.multiplyScalar(2 / denominator);
  e[2] = clip.x;
  e[6] = clip.y;
  e[10] = clip.z + 1;
  e[14] = clip.w;
  mirror.projectionMatrixInverse.copy(mirror.projectionMatrix).invert();
  return true;
}
const look = new Vector3(),
  plane = new Plane(),
  clip = new Vector4(),
  corner = new Vector4();

export function riverReflection(
  renderer: WebGLRenderer,
  scene: Scene,
  source: PerspectiveCamera,
  env: TagusEnvironment,
  profile?: RenderProfile,
) {
  const mirror = new PerspectiveCamera(),
    visible = new Frustum(),
    vp = new Matrix4(),
    size = new Vector2();
  const uniforms = env.waterUniforms;
  mirror.layers.set(RIVER_LAYER);
  let visibility: ReturnType<typeof riverVisibility> | undefined;
  let target: WebGLRenderTarget | undefined;
  let lastRenderAt = -Infinity;
  const pose = new Float32Array(16),
    projection = new Float32Array(16);
  function dispose() {
    uniforms.uRiverMap.value = null;
    uniforms.uRiverMix.value = 0;
    visibility?.dispose();
    visibility = undefined;
    target?.dispose();
    target = undefined;
  }
  function copyPose() {
    pose.set(source.matrixWorld.elements);
    projection.set(source.projectionMatrix.elements);
  }
  function samePose() {
    return (
      pose.every((value, index) => Math.abs(value - source.matrixWorld.elements[index]!) < 1e-5) &&
      projection.every(
        (value, index) => Math.abs(value - source.projectionMatrix.elements[index]!) < 1e-5,
      )
    );
  }
  return {
    render(enabled: boolean, refreshHz = Infinity, frozen = false) {
      uniforms.uRiverMix.value = 0;
      if (!enabled) {
        if (target || visibility) dispose();
        return;
      }
      if (source.position.y <= env.state.waterLevel || !env.waterGroup.visible) return;
      source.updateMatrixWorld();
      visible.setFromProjectionMatrix(
        vp.multiplyMatrices(source.projectionMatrix, source.matrixWorldInverse),
      );
      if (
        !env.waterGroup.children.some((child) => child.visible && visible.intersectsObject(child))
      )
        return;
      visibility ??= riverVisibility(renderer, source, env.waterGroup);
      if (!visibility.shouldRender() && target) {
        // Keep the last reflection for the first visible frame. A new
        // positive depth query refreshes it without a bright fallback flash.
        uniforms.uRiverMix.value = 1;
        return;
      }
      const now = performance.now();
      if (
        target &&
        ((frozen && samePose()) ||
          (Number.isFinite(refreshHz) && now - lastRenderAt < 1000 / Math.max(1, refreshHz)))
      ) {
        uniforms.uRiverMix.value = 1;
        return;
      }
      if (!reflectedView(source, env.state.waterLevel, mirror)) return;
      renderer.getDrawingBufferSize(size);
      const w = Math.max(1, Math.floor(size.x / 2)),
        h = Math.max(1, Math.floor(size.y / 2));
      if (!target) {
        target = new WebGLRenderTarget(w, h, { type: HalfFloatType });
        target.texture.name = "tagus-planar-reflection";
      } else target.setSize(w, h);
      const old = renderer.getRenderTarget(),
        refresh = renderer.shadowMap.needsUpdate;
      profile?.auxiliary("reflection");
      try {
        renderer.shadowMap.needsUpdate = false;
        renderer.setRenderTarget(target);
        renderer.render(scene, mirror);
        uniforms.uRiverProjection.value.multiplyMatrices(
          mirror.projectionMatrix,
          mirror.matrixWorldInverse,
        );
        uniforms.uRiverMap.value = target.texture;
        uniforms.uRiverMix.value = 1;
        lastRenderAt = now;
        copyPose();
      } finally {
        renderer.setRenderTarget(old);
        renderer.shadowMap.needsUpdate = refresh;
        profile?.auxiliary();
      }
    },
    dispose,
  };
}
