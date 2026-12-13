import { CSM } from "three/examples/jsm/csm/CSM.js";
import {
  Color,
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
  readonly camera: Camera;
  readonly cascades: number;
  readonly mapSize: number;
  readonly distanceM: number;
}

export function cascadedShadowPreset(quality: string) {
  if (quality === "fast") return { cascades: 2, mapSize: 1024, distanceM: 220 };
  if (quality === "balanced") return { cascades: 3, mapSize: 1280, distanceM: 380 };
  if (quality === "ultra") return { cascades: 4, mapSize: 2048, distanceM: 900 };
  return { cascades: 4, mapSize: 1536, distanceM: 650 };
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
  const csm = new CSM({
    camera: options.camera,
    parent: options.scene,
    cascades: options.cascades,
    maxFar: options.distanceM,
    shadowMapSize: options.mapSize,
    mode: "custom",
    customSplitsCallback(count, _near, far, breaks) {
      breaks.length = 0;
      for (let index = 1; index <= count; index++) breaks.push((splits[index] ?? far) / far);
    },
    lightNear: 1,
    lightFar: 2600,
    lightMargin: 180,
    shadowBias: -0.00018,
    lightIntensity: 0,
  });
  csm.fade = true;
  csm.updateFrustums();
  type Compile = Material["onBeforeCompile"];
  const originals = new WeakMap<Material, Compile>();
  const configured = new WeakSet<Material>();

  function setupMaterial(material: Material) {
    if (configured.has(material)) return;
    configured.add(material);
    patchedMaterials++;
    originals.set(material, material.onBeforeCompile);
    const previous = material.onBeforeCompile;
    csm.setupMaterial(material);
    const cascaded = material.onBeforeCompile;
    material.onBeforeCompile = function (shader, renderer) {
      previous?.call(this, shader, renderer);
      cascaded.call(this, shader, renderer);
    };
    material.needsUpdate = true;
  }

  function scan() {
    for (const object of options.scene.children) {
      object.traverse((child) => {
        const mesh = child as { material?: unknown };
        for (const material of shadowedMaterials(mesh.material)) {
          scannedMaterials++;
          setupMaterial(material);
        }
      });
    }
  }

  const direction = new Vector3();
  const colour = new Color();
  let frame = 0;
  let lastScan = -1;
  let patchedMaterials = 0;
  let scannedMaterials = 0;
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
      for (const light of csm.lights) {
        light.color.copy(colour);
        light.intensity = intensity;
        light.shadow.normalBias = light === csm.lights[0] ? 0.08 : 0.24;
        light.shadow.radius = light === csm.lights[0] ? 2.3 : 3.6;
        light.shadow.autoUpdate = false;
        light.shadow.needsUpdate =
          frame < 3 || cascadeUpdateDue(frame, csm.lights.indexOf(light), 0);
      }
      if (revision !== lastScan || frame < 4 || frame % 30 === 0) {
        scan();
        lastScan = revision;
      }
      csm.update();
      return csm.lights.some((light) => light.shadow.needsUpdate);
    },
    updateFrustums() {
      csm.updateFrustums();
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
        patchedMaterials,
        scannedMaterials,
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
        lights: csm.lights.map((light) => ({
          intensity: light.intensity,
          position: light.position.toArray().map((v) => +v.toFixed(2)),
          target: light.target.position.toArray().map((v) => +v.toFixed(2)),
          castShadow: light.castShadow,
          autoUpdate: light.shadow.autoUpdate,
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
      csm.dispose();
    },
  };
}
