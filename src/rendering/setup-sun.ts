import { cascadedShadowPreset, createCascadedSunShadows } from "./cascaded-shadows";
import type { GameRuntime } from "../game/runtime";
import type { ResolvedPreset } from "../game/graphics-presets";

export function setupSun(
  { real, world, renderer, scene, camera, search }: GameRuntime,
  quality: ResolvedPreset,
) {
  const cascadedSun =
    real && world?.environment && renderer.shadowMap.enabled
      ? createCascadedSunShadows({
          scene,
          camera,
          ...cascadedShadowPreset(quality),
        })
      : undefined;
  if (cascadedSun && world?.environment) {
    world.environment.sunLight.castShadow = false;
    world.environment.sunLight.intensity = 0;
  }
  if (cascadedSun && search.has("qa"))
    Object.defineProperty(window, "__lisboaShadows", {
      value: cascadedSun,
      configurable: true,
    });
  return cascadedSun;
}
