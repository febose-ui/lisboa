import { reflectInRiver } from "./river-reflection";
import { applyCityAir } from "../world/env/atmosphere";
import { receiverFactory } from "./receiver-factory";
import { sunFilter, penumbraScale } from "./soft-sun";
import { BasicShadowMap, PCFShadowMap, type WebGLRenderer } from "three";
import type { ShadowFilterMode } from "../game/graphics-presets";
import { writeLightMask } from "./indirect-occlusion";
import { CLOUD_SHADOW_UNIFORMS, addCloudLight, patchCloudShadows } from "./cloud-shadows";
import { CSM } from "three/examples/jsm/csm/CSM.js";
import {
  Color,
  Quaternion,
  Vector2,
  Vector3,
  type Camera,
  type DirectionalLight,
  type Material,
  type Scene,
} from "three";
import { cascadeSplits, cascadeUpdateDue } from "./cascades";

export const CASCADE_SPLIT_LAMBDA = 0.88;

export interface CascadedSunOptions {
  readonly scene: Scene;
  readonly renderer: WebGLRenderer;
  readonly filter: ShadowFilterMode;
  readonly debug?: boolean;
  readonly camera: Camera;
  readonly cascades: number;
  readonly mapSize: number;
  readonly distanceM: number;
  /** Fixed-view QA freezes animation and physics; static shadow maps then need no timer refresh. */
  readonly frozen?: () => boolean;
}

function shadowedMaterials(value: unknown): Material[] {
  if (!value || typeof value !== "object") return [];
  if (Array.isArray(value)) return value.flatMap(shadowedMaterials);
  const material = value as Material & {
    isMeshStandardMaterial?: boolean;
    isMeshLambertMaterial?: boolean;
    isMeshPhongMaterial?: boolean;
  };
  return material.isMeshStandardMaterial ||
    material.isMeshLambertMaterial ||
    material.isMeshPhongMaterial
    ? [material]
    : [];
}

export function createCascadedSunShadows(options: CascadedSunOptions) {
  const splits = cascadeSplits({
    cascades: options.cascades,
    nearM: Math.max(0.1, "near" in options.camera ? Number(options.camera.near) : 0.1),
    farM: options.distanceM,
    lambda: CASCADE_SPLIT_LAMBDA,
  });
  // QA moves the split distances to sweep each cascade boundary over a fixed
  // view, the way a forward drive sweeps it over the ground.
  let splitScale = 1;
  const csm = new CSM({
    camera: options.camera,
    parent: options.scene,
    cascades: options.cascades,
    maxFar: options.distanceM,
    shadowMapSize: options.mapSize,
    mode: "custom",
    customSplitsCallback(count, _near, far, breaks) {
      breaks.length = 0;
      for (let index = 1; index <= count; index++)
        breaks.push(index === count ? 1 : Math.min(1, ((splits[index] ?? far) * splitScale) / far));
    },
    lightNear: 1,
    lightFar: 2600,
    lightMargin: 180,
    shadowBias: -0.00018,
    lightIntensity: 0,
  });
  // Live preset switches dispose one rig while already-compiled shadow programs
  // drain. A stale four-cascade program may therefore sample uniforms owned by
  // a two- or three-cascade rig for a frame. CSM truncates this array in
  // _getExtendedBreaks, so pad it there rather than only when shaders compile.
  const extendedBreaks = (csm as unknown as { _getExtendedBreaks: (target: Vector2[]) => void })
    ._getExtendedBreaks;
  (csm as unknown as { _getExtendedBreaks: (target: Vector2[]) => void })._getExtendedBreaks =
    function (target: Vector2[]) {
      extendedBreaks.call(this, target);
      while (target.length < 4) target.push(new Vector2(1, 1));
    };
  for (const light of csm.lights) reflectInRiver(light);
  csm.fade = true;
  csm.updateFrustums();
  const direction = new Vector3();
  const pcss = options.filter === "pcss";
  options.renderer.shadowMap.type = pcss ? BasicShadowMap : PCFShadowMap;
  const receivers = receiverFactory(options.renderer, options.scene, (material) => {
    const previous = material.onBeforeCompile;
    const cacheKey = material.customProgramCacheKey;
    const baseKey = cacheKey.call(material);
    csm.setupMaterial(material);
    const cascaded = material.onBeforeCompile;
    material.customProgramCacheKey = () =>
      baseKey + "-lisboa-" + options.filter + "-" + Boolean(options.debug);
    material.onBeforeCompile = function (shader, renderer) {
      previous.call(this, shader, renderer);
      cascaded.call(this, shader, renderer);
      const cascadeBreaks = shader.uniforms.CSM_cascades?.value;
      if (Array.isArray(cascadeBreaks))
        while (cascadeBreaks.length < 4) cascadeBreaks.push(new Vector2(1, 1));
      shader.uniforms.lisboaLightDirection = { value: direction };
      Object.assign(shader.uniforms, CLOUD_SHADOW_UNIFORMS);
      shader.fragmentShader = applyCityAir(shader.fragmentShader);
      shader.fragmentShader = writeLightMask(
        sunFilter(shader.fragmentShader, pcss, Boolean(options.debug)),
      );
      shader.fragmentShader = addCloudLight(
        patchCloudShadows(shader.fragmentShader, "uniform vec3 lisboaLightDirection;"),
        "-lisboaLightDirection",
      );
    };
    material.needsUpdate = true;
    return () => {
      csm.shaders.delete(material);
      material.onBeforeCompile = previous;
      material.customProgramCacheKey = cacheKey;
      delete material.defines?.USE_CSM;
      delete material.defines?.CSM_CASCADES;
      delete material.defines?.CSM_FADE;
      material.needsUpdate = true;
    };
  });
  const centers = csm.lights.map(() => new Vector3());
  const frozenCameraPositions = csm.lights.map(() => new Vector3());
  const frozenCameraRotations = csm.lights.map(() => new Quaternion());
  const frozenCameraKnown = csm.lights.map(() => false);
  const refreshPending = csm.lights.map(() => false);
  const previousSun = new Vector3();
  const colour = new Color();
  let frame = 0;
  let lastRevision = -1;
  return {
    update(
      sunDirection: { x: number; y: number; z: number },
      sunColour: Color,
      intensity: number,
      revision = 0,
    ) {
      frame++;
      direction.set(-sunDirection.x, -sunDirection.y, -sunDirection.z).normalize();
      csm.lightDirection.copy(direction);
      colour.copy(sunColour);
      options.camera.updateMatrixWorld();
      csm.update();
      const refresh = revision !== lastRevision || direction.distanceToSquared(previousSun) > 1e-7;
      if (refresh) {
        previousSun.copy(direction);
        refreshPending.fill(true);
      }
      lastRevision = revision;
      for (let index = 0; index < csm.lights.length; index++) {
        const light = csm.lights[index]!;
        light.color.copy(colour);
        light.intensity = intensity;
        const shadow = light.shadow;
        const camera = shadow.camera;
        const texel = (camera.right - camera.left) / options.mapSize;
        const range = camera.far - camera.near;
        const center = centers[index]!;
        shadow.bias = (-0.42 * texel) / range;
        shadow.normalBias = 0.85 * texel;
        shadow.radius = pcss ? penumbraScale(texel, range) : 1.6;
        shadow.autoUpdate = false;
        const movedTexels = center.distanceTo(light.position) / texel;
        const due = cascadeUpdateDue(frame, index, movedTexels);
        // The near cascade carries walking pedestrians, vehicles and contact
        // detail, so it remains per-frame. Distant cascades are dominated by
        // static architecture; redrawing that architecture on a fixed timer
        // while nothing has moved doubles the frame's GL submission cost and
        // produces a visible 33 ms beat. Keep the 2/4/8-frame cadence as the
        // maximum refresh rate once the frustum crosses half a texel or the
        // sun actually moves, matching the cascade cadence contract.
        const frozen = options.frozen?.() === true;
        let moving = movedTexels >= 0.5 || (index === 0 && !frozen);
        if (frozen && frozenCameraKnown[index] === true) {
          // QA freeze pins simulation and the fixed-view camera. Orthographic
          // refitting can still jitter by fractions of a millimetre and the
          // accumulated city makes each unnecessary distant repaint costly,
          // so use the actual camera pose as the stillness test. A teleport
          // or manual camera move remains a real update trigger.
          const cameraTexels =
            options.camera.position.distanceTo(frozenCameraPositions[index]!) / texel;
          const cameraRotation = options.camera.quaternion.angleTo(frozenCameraRotations[index]!);
          moving = cameraTexels >= 0.5 || cameraRotation > 0.0004;
        }
        // A content or sun revision must not redraw every cascade in one
        // frame: a four-cascade repaint is a 10 ms opaque-pass spike. Queue
        // the revision and drain it through the staggered cadence instead.
        // Cascade zero is due every frame, so correctness reaches the near
        // field immediately while distant architecture catches up within
        // eight frames.
        shadow.needsUpdate = frame < 3 || (due && (moving || refreshPending[index] === true));
        if (shadow.needsUpdate) {
          center.copy(light.position);
          frozenCameraPositions[index]!.copy(options.camera.position);
          frozenCameraRotations[index]!.copy(options.camera.quaternion);
          frozenCameraKnown[index] = true;
          refreshPending[index] = false;
        }
      }
      return csm.lights.some((light) => light.shadow.needsUpdate);
    },
    updateFrustums() {
      csm.updateFrustums();
    },
    /** QA: scale the inner split distances (1 = shipped) and redraw every cascade. */
    setSplitScale(scale: number) {
      splitScale = Math.max(0.25, Math.min(4, scale));
      csm.updateFrustums();
      frame = 0;
      return csm.breaks.map((value) => +(value * options.distanceM).toFixed(2));
    },
    get cascadeCount() {
      return csm.cascades;
    },
    get lights(): readonly DirectionalLight[] {
      return csm.lights;
    },
    diagnostics() {
      return {
        cascades: csm.cascades,
        patchedMaterials: receivers.count,
        scannedMaterials: receivers.count,
        materials: (() => {
          const seen = new Set();
          const rows: Record<string, unknown>[] = [];
          options.scene.traverse((child) => {
            const mesh = child as { material?: unknown };
            for (const material of shadowedMaterials(mesh.material)) {
              if (seen.has(material)) continue;
              seen.add(material);
              rows.push({
                name: material.name || material.type,
                type: material.type,
                csm: Boolean(material.defines?.USE_CSM),
                cascades: material.defines?.CSM_CASCADES,
                vertexColors: Boolean(material.vertexColors),
                object: child.name || child.type,
                castShadow: Boolean(child.castShadow),
                receiveShadow: Boolean(child.receiveShadow),
              });
            }
          });
          return rows.slice(0, 160);
        })(),
        lights: csm.lights.map((light, index) => ({
          intensity: light.intensity,
          movedTexels:
            centers[index]!.distanceTo(light.position) /
            Math.max(
              1e-6,
              (light.shadow.camera.right - light.shadow.camera.left) / options.mapSize,
            ),
          position: light.position.toArray().map((v) => +v.toFixed(2)),
          target: light.target.position.toArray().map((v) => +v.toFixed(2)),
          castShadow: light.castShadow,
          autoUpdate: light.shadow.autoUpdate,
          needsUpdate: light.shadow.needsUpdate,
          refreshPending: refreshPending[index],
          frozen: options.frozen?.() === true,
          frozenCameraTexels: frozenCameraKnown[index]
            ? options.camera.position.distanceTo(frozenCameraPositions[index]!) /
              Math.max(
                1e-6,
                (light.shadow.camera.right - light.shadow.camera.left) / options.mapSize,
              )
            : null,
          frozenCameraRotation: frozenCameraKnown[index]
            ? options.camera.quaternion.angleTo(frozenCameraRotations[index]!)
            : null,
          hasMap: Boolean(light.shadow.map),
          camera: {
            left: light.shadow.camera.left,
            right: light.shadow.camera.right,
            top: light.shadow.camera.top,
            bottom: light.shadow.camera.bottom,
            near: light.shadow.camera.near,
            far: light.shadow.camera.far,
          },
        })),
      };
    },
    dispose() {
      csm.remove();
      for (const light of csm.lights) light.shadow.dispose();
      receivers.dispose();
      csm.dispose();
    },
  };
}
