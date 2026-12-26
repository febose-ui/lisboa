import { createCascadedSunShadows } from "./cascaded-shadows";
import type { GameRuntime } from "../game/runtime";
import { GRAPHICS_PRESETS, type ResolvedPreset } from "../game/graphics-presets";

export function setupSun(
  { real, world, renderer, scene, camera, search, play }: GameRuntime,
  quality: ResolvedPreset,
) {
  const cascadedSun =
    real && world?.environment && renderer.shadowMap.enabled
      ? createCascadedSunShadows({
          scene,
          renderer,
          debug: search.has("qa") && search.has("cascades"),
          camera,
          ...GRAPHICS_PRESETS[quality].shadows,
          frozen: () => play.qaFrozen,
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

/** One shadow rig covers game rendering, hidden warm-up and benchmark renders. */
export function createSunController(runtime: GameRuntime, initial: ResolvedPreset) {
  let quality = initial;
  let rig = setupSun(runtime, quality);
  let frames = 0;
  const { world, renderer } = runtime;
  function update(next: ResolvedPreset) {
    if (quality !== next) {
      rig?.dispose();
      quality = next;
      rig = setupSun(runtime, quality);
      frames = 0;
    }
    if (!rig || !world?.environment) return;
    const sun = world.environment.sunLight;
    const revision = world.revision + (runtime.landmarks?.revision ?? 0);
    if (rig.update(world.environment.state.sunDirection, sun.color, sun.intensity, revision))
      renderer.shadowMap.needsUpdate = true;
    sun.intensity = 0;
    sun.castShadow = false;
    if (++frames % 30 === 0) rig.updateFrustums();
  }
  return {
    update,
    get active() {
      return !!rig;
    },
  };
}
