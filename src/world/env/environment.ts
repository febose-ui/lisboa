import { reflectInRiver } from "../../rendering/river-reflection";
import { SKY_BALANCE, skyIrradiance } from "../../rendering/sky-irradiance";
import { CLOUD_SHADOW_UNIFORMS, cloudShadowStrength } from "../../rendering/cloud-shadows";
import { createLightning, slidingFlashGate, stormStrength, type FlashGate } from "./lightning";
import { tagusHorizon } from "./tagus-horizon";
import { DynamicSkyReflection } from "../../stubs/lisbon-reflections";
import * as THREE from "three";
import { createWeatherDetailTexture } from "./weather-detail";
import { dayOfYearFromClock, solarPosition, sunLight, type SolarPosition } from "./solar";
import { createSkyDome, skyPalette, applySkyPalette, type SkyDome } from "./sky";
import { buildChunkWaterGeometry, type WaterGeometryStats } from "./water";
import {
  createWaterMaterial,
  disposeWaterMaterial,
  type WaterPalette,
  type WaterUniforms,
} from "./water-material";
import { WaterShoreField, type ShoreFieldOptions, type ShoreFieldStats } from "./shore-field";
import {
  createMistBand,
  createRainField,
  resolveWeather,
  type MistBand,
  type RainField,
  type ResolvedWeather,
} from "./weather";
import type { ChunkId, ClockState, Vec3, WorldChunk } from "../../contracts";

/**
 * Tagus environment: sky, sun, water and weather for LISBOA.
 *
 * The environment owns everything it adds to the scene (lights, sky dome, water
 * meshes, rain and mist) and disposes it on `dispose()`. Time and weather come
 * exclusively from the injected `ClockState`, so the same sequence always makes
 * the same frame.
 *
 * Wiring:
 * ```ts
 * const env = new TagusEnvironment(scene, { renderer });
 * env.attachChunk(chunk);        // once per streamed chunk
 * env.update(clock.state, camera); // every frame
 * env.detachChunk(chunk.id);     // on eviction
 * env.dispose();
 * ```
 */

export interface TagusEnvironmentOptions {
  readonly latitude?: number;
  readonly longitude?: number;
  /** Civil offset in hours for the clock fed to `update`. */
  readonly utcOffsetHours?: number;
  /** 1-based day of year for `ClockState.day === 0`. Default 21 June. */
  readonly startDayOfYear?: number;
  /** Global water surface height in metres. */
  readonly waterLevel?: number;
  /** Distance-to-shore field; `false` disables it and leaves open-water shading. */
  readonly shoreField?: boolean | ShoreFieldOptions;
  /**
   * Minimum seconds between shoreline-field rebuilds while chunks stream in.
   * New water shades as deep until the next rebuild. Default 0.5 s.
   */
  readonly shoreRebuildSeconds?: number;
  /** Optional renderer for sky irradiance. Never required. */
  readonly renderer?: THREE.WebGLRenderer;
  readonly shadows?: boolean;
  readonly skyRadius?: number;
  /** Clear-air haze for views that end at the currently streamed horizon. */
  readonly minimumFogDensity?: number;
  readonly groundAlbedo?: (x: number, z: number) => number;
  readonly rain?: boolean | { readonly drops?: number; readonly radius?: number };
  readonly palette?: Partial<WaterPalette>;
  /** Photosensitivity gate shared with other flashing sources. */
  readonly flashGate?: FlashGate;
}

export interface EnvironmentState {
  readonly sun: SolarPosition;
  readonly sunDirection: Vec3;
  readonly daylight: number;
  readonly night: number;
  readonly sunset: number;
  readonly cloudCover: number;
  readonly precipitation: number;
  readonly fog: number;
  readonly wetness: number;
  readonly fogDensity: number;
  readonly mist: number;
  readonly exposure: number;
  readonly waterLevel: number;
  readonly waterChunks: number;
  readonly waterTriangles: number;
  readonly waterDrawCalls: number;
  readonly sunIntensity: number;
  /** Extra sky light from lightning this frame (0 outside storms). */
  readonly lightning: number;
}

const DEFAULT_WATER_LEVEL = 0.35;
const LIGHT_ORIGIN = new THREE.Vector3();
const LIGHT_UP = new THREE.Vector3(0, 1, 0);
const LIGHT_ORIENTATION = new THREE.Matrix4();
const LIGHT_ORIENTATION_INVERSE = new THREE.Matrix4();
const LIGHT_SPACE_FOCUS = new THREE.Vector3();
const SUN_DIRECTION_SCRATCH = new THREE.Vector3();

const LIGHTNING_TINT = new THREE.Color(0.62, 0.68, 0.86);
const FLASH_SCRATCH = new THREE.Color();

export class TagusEnvironment {
  readonly scene: THREE.Scene;
  readonly sunLight: THREE.DirectionalLight;
  readonly sunTarget: THREE.Object3D;
  readonly hemisphere: THREE.HemisphereLight;
  readonly ambient: THREE.AmbientLight;
  readonly sky: SkyDome;
  readonly waterGroup: THREE.Group;
  readonly waterMaterial: THREE.ShaderMaterial;
  readonly waterUniforms: WaterUniforms;
  readonly shoreField: WaterShoreField | null;
  readonly rain: RainField | null;
  readonly mist: MistBand;

  private readonly options: TagusEnvironmentOptions;
  private readonly weatherDetail = createWeatherDetailTexture();
  private readonly loadedChunks = new Map<ChunkId, WorldChunk>();
  private readonly waterMeshes = new Map<ChunkId, THREE.Mesh>();
  private readonly previousFog: THREE.Scene["fog"];
  private readonly previousEnvironment: THREE.Texture | null;
  private readonly previousEnvironmentIntensity: number;
  private readonly dynamicIbl: DynamicSkyReflection | null;
  private readonly moonlitAmbient = new THREE.Color("#8497c6");
  private readonly fog: THREE.FogExp2;
  private readonly lightning = createLightning();
  private readonly flashGate: FlashGate;
  private shoreDirty = true;
  private lastShoreRebuild = Number.NEGATIVE_INFINITY;
  private lastElapsed = 0;
  private wetness = 0;
  private disposed = false;
  private stateValue: EnvironmentState;

  constructor(scene: THREE.Scene, options: TagusEnvironmentOptions = {}) {
    this.scene = scene;
    this.options = options;
    const waterLevel = options.waterLevel ?? DEFAULT_WATER_LEVEL;

    this.previousFog = scene.fog;
    this.previousEnvironment = scene.environment;
    this.previousEnvironmentIntensity = scene.environmentIntensity;
    this.dynamicIbl = options.renderer ? new DynamicSkyReflection(options.renderer) : null;
    this.fog = new THREE.FogExp2("#c6d7e4", 0.0002);
    this.flashGate = options.flashGate ?? slidingFlashGate();
    scene.fog = this.fog;

    this.sky = createSkyDome({ radius: options.skyRadius, detailTexture: this.weatherDetail });
    scene.add(this.sky.mesh);

    this.sunLight = new THREE.DirectionalLight("#fff3e2", 2.4);
    this.sunLight.name = "lisbon-sun";
    this.sunLight.castShadow = options.shadows ?? false;
    if (this.sunLight.castShadow) {
      this.sunLight.shadow.mapSize.set(2048, 2048);
      this.sunLight.shadow.camera.near = 1;
      this.sunLight.shadow.camera.far = 2400;
      this.sunLight.shadow.camera.left = -320;
      this.sunLight.shadow.camera.right = 320;
      this.sunLight.shadow.camera.top = 320;
      this.sunLight.shadow.camera.bottom = -320;
      this.sunLight.shadow.bias = -0.0004;
      this.sunLight.shadow.normalBias = 0.5;
    }
    this.sunTarget = new THREE.Object3D();
    this.sunTarget.name = "lisbon-sun-target";
    this.sunLight.target = this.sunTarget;
    scene.add(this.sunLight, this.sunTarget);

    this.hemisphere = new THREE.HemisphereLight(0, 0, 0);
    this.hemisphere.name = "lisbon-sky-bounce";
    this.ambient = new THREE.AmbientLight(0, 0);
    this.ambient.name = "lisbon-night-floor";
    scene.add(this.hemisphere, this.ambient);
    for (const object of [this.sky.mesh, this.sunLight, this.hemisphere, this.ambient])
      reflectInRiver(object);

    const water = createWaterMaterial({
      palette: options.palette,
      detailTexture: this.weatherDetail,
    });
    this.waterMaterial = water.material;
    this.waterUniforms = water.uniforms;
    this.waterUniforms.uShoreMax.value = 140;

    this.waterGroup = new THREE.Group();
    this.waterGroup.name = "tagus-water";
    scene.add(this.waterGroup);

    this.shoreField =
      options.shoreField === false
        ? null
        : new WaterShoreField(
            typeof options.shoreField === "object" ? options.shoreField : undefined,
          );
    if (!this.shoreField) this.waterUniforms.uShoreEnabled.value = 0;

    const rainOption = options.rain;
    this.rain =
      rainOption === false
        ? null
        : createRainField(typeof rainOption === "object" ? rainOption : undefined);
    if (this.rain) scene.add(this.rain.object);

    this.mist = createMistBand(undefined, this.weatherDetail);
    scene.add(this.mist.object);

    this.stateValue = {
      sun: solarPosition(12, 172, this.solarOptions()),
      sunDirection: { x: 0, y: 1, z: 0 },
      daylight: 1,
      night: 0,
      sunset: 0,
      cloudCover: 0,
      precipitation: 0,
      fog: 0,
      wetness: 0,
      fogDensity: this.fog.density,
      mist: 0,
      exposure: 1,
      waterLevel,
      waterChunks: 0,
      waterTriangles: 0,
      waterDrawCalls: 0,
      sunIntensity: 0,
      lightning: 0,
    };
  }

  /** Fixed-view QA skips the wetting or drying ramp only while time is frozen. */
  settleSurface(clock: ClockState) {
    this.wetness = resolveWeather(clock.weather, 0, Infinity).wetness;
  }

  get animationSeconds() {
    return this.lastElapsed;
  }

  get state(): EnvironmentState {
    return this.stateValue;
  }

  /** Number of chunks with a water mesh. */
  get waterChunkCount(): number {
    return this.waterMeshes.size;
  }

  get shoreStats(): ShoreFieldStats | null {
    return this.shoreField ? this.shoreField.stats : null;
  }

  /**
   * Add or replace the water for a streamed chunk. Returns the geometry stats,
   * or undefined when the chunk carries no water.
   */
  attachChunk(chunk: WorldChunk): WaterGeometryStats | undefined {
    if (this.disposed) return undefined;
    this.detachChunk(chunk.id);
    const surface = tagusHorizon(chunk);
    this.loadedChunks.set(chunk.id, surface);
    this.shoreDirty = true;
    if (chunk.water.length === 0) return undefined;

    const built = buildChunkWaterGeometry(surface, { waterLevel: this.waterLevel });
    if (built.stats.triangles === 0) {
      built.geometry.dispose();
      return built.stats;
    }
    const mesh = new THREE.Mesh(built.geometry, this.waterMaterial);
    mesh.name = `water:${chunk.id}`;
    mesh.renderOrder = 20;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    mesh.userData.water = built.stats;
    this.waterGroup.add(mesh);
    this.waterMeshes.set(chunk.id, mesh);
    return built.stats;
  }

  /** Remove and dispose a chunk's water mesh. */
  detachChunk(id: ChunkId): boolean {
    const mesh = this.waterMeshes.get(id);
    this.loadedChunks.delete(id);
    this.shoreDirty = true;
    if (!mesh) return false;
    this.waterGroup.remove(mesh);
    mesh.geometry.dispose();
    this.waterMeshes.delete(id);
    return true;
  }

  /** Set wetness directly for photographic weather composition. */
  setWetness(value: number): void {
    this.wetness = Math.min(1, Math.max(0, value));
    this.stateValue = { ...this.stateValue, wetness: this.wetness };
  }

  /** Rebuild the shoreline field after a batch of attaches, without a frame. */
  flushShoreField(): ShoreFieldStats | null {
    if (!this.shoreField) return null;
    this.shoreField.rebuild([...this.loadedChunks.values()]);
    this.shoreDirty = false;
    this.lastShoreRebuild = this.lastElapsed;
    return this.shoreField.stats;
  }

  /** Start a lightning strike on the next storm frame (QA captures). */
  strikeLightning() {
    this.lightning.strike();
  }

  update(clock: ClockState, camera: THREE.Camera): EnvironmentState {
    if (this.disposed) return this.stateValue;
    const delta = Math.min(5, Math.max(0, clock.elapsedSeconds - this.lastElapsed));
    this.lastElapsed = clock.elapsedSeconds;

    const dayOfYear = dayOfYearFromClock(clock.day, this.options.startDayOfYear ?? 172);
    const solar = solarPosition(clock.timeOfDay, dayOfYear, this.solarOptions());
    const weather = resolveWeather(clock.weather, this.wetness, delta);
    const fogDensity = Math.max(weather.fogDensity, this.options.minimumFogDensity ?? 0);
    const resolved = fogDensity === weather.fogDensity ? weather : { ...weather, fogDensity };
    this.wetness = resolved.wetness;

    const sun = sunLight(solar.altitude, resolved);
    const palette = skyPalette(solar.altitude, resolved);

    // Sky dome and light.
    this.sky.mesh.position.copy(camera.position);
    this.sky.mesh.updateMatrix();
    const skyUniforms = this.sky.uniforms;
    skyUniforms.uSunDirection.value.set(solar.direction.x, solar.direction.y, solar.direction.z);
    skyUniforms.uCloudCover.value = resolved.cloudCover;
    skyUniforms.uSunIntensity.value = sun.intensity;
    skyUniforms.uSunColor.value.setRGB(sun.color.r, sun.color.g, sun.color.b);
    skyUniforms.uMoonPhase.value = ((clock.day + clock.timeOfDay / 24) * Math.PI * 2) / 29.53;
    skyUniforms.uTime.value = clock.elapsedSeconds;
    // Ground cloud shadows sample the same moving cloud field as the dome.
    CLOUD_SHADOW_UNIFORMS.lisboaCloudDetail.value = skyUniforms.uWeatherDetail.value;
    CLOUD_SHADOW_UNIFORMS.lisboaCloudTime.value = clock.elapsedSeconds;
    CLOUD_SHADOW_UNIFORMS.lisboaCloudCover.value = resolved.cloudCover;
    CLOUD_SHADOW_UNIFORMS.lisboaCloudShadow.value =
      cloudShadowStrength(resolved.cloudCover) * SKY_BALANCE.cloudShadows;
    skyUniforms.uFogAmount.value =
      resolved.fogDensity > 0.0005 ? resolved.mist : resolved.fog * 0.4;
    applySkyPalette(this.sky, palette);
    this.sky.material.userData.palette = palette;

    this.sunLight.color.setRGB(sun.color.r, sun.color.g, sun.color.b);
    this.sunLight.intensity = sun.intensity;
    // Snap the shadow focus in light space. Without this, sub-texel camera
    // movement makes otherwise static shadow edges crawl across facades.
    SUN_DIRECTION_SCRATCH.set(solar.direction.x, solar.direction.y, solar.direction.z).normalize();
    LIGHT_ORIENTATION.lookAt(LIGHT_ORIGIN, SUN_DIRECTION_SCRATCH, LIGHT_UP);
    LIGHT_ORIENTATION_INVERSE.copy(LIGHT_ORIENTATION).invert();
    LIGHT_SPACE_FOCUS.copy(camera.position).applyMatrix4(LIGHT_ORIENTATION_INVERSE);
    const shadowWidth = this.sunLight.shadow.camera.right - this.sunLight.shadow.camera.left || 280;
    const texel = shadowWidth / Math.max(1, this.sunLight.shadow.mapSize.x);
    LIGHT_SPACE_FOCUS.x = Math.round(LIGHT_SPACE_FOCUS.x / texel) * texel;
    LIGHT_SPACE_FOCUS.y = Math.round(LIGHT_SPACE_FOCUS.y / texel) * texel;
    const shadowFocus = LIGHT_SPACE_FOCUS.applyMatrix4(LIGHT_ORIENTATION);
    this.sunLight.position.set(
      shadowFocus.x + solar.direction.x * 1200,
      shadowFocus.y + solar.direction.y * 1200,
      shadowFocus.z + solar.direction.z * 1200,
    );
    this.sunTarget.position.copy(shadowFocus);
    this.sunTarget.updateMatrixWorld();

    const energy = skyIrradiance(
      palette.daylight,
      resolved.cloudCover,
      palette.sunset,
      palette.night,
      sun.intensity * Math.max(0, solar.direction.y),
      this.options.groundAlbedo?.(camera.position.x, camera.position.z) ?? 0.35,
    );
    this.hemisphere.color
      .copy(palette.zenith)
      .lerp(palette.horizon, 0.45)
      .multiplyScalar(energy.diffuse * SKY_BALANCE.hemisphere);
    this.hemisphere.groundColor
      .set("#e4c799")
      .lerp(palette.ground, 0.32)
      .multiplyScalar(energy.bounce);
    this.hemisphere.intensity = 1;
    // Lightning lights the whole sky at once, by day or night.
    const strike = this.lightning.update(
      clock.elapsedSeconds,
      stormStrength(resolved.cloudCover, resolved.precipitation),
      this.flashGate,
    );
    if (strike.flash > 0)
      this.hemisphere.color.add(
        FLASH_SCRATCH.copy(LIGHTNING_TINT).multiplyScalar(strike.flash * 0.35),
      );
    skyUniforms.uFlash.value = strike.flash;
    if (
      this.dynamicIbl?.update({
        zenith: palette.zenith,
        horizon: palette.horizon,
        ground: palette.ground,
        sunTint: palette.sunTint,
        sunDirection: [solar.direction.x, solar.direction.y, solar.direction.z],
        daylight: palette.daylight,
        sunset: palette.sunset,
        cloudCover: resolved.cloudCover,
        night: palette.night,
      })
    )
      this.scene.environment = this.dynamicIbl.texture;
    if (this.dynamicIbl) this.scene.environmentIntensity = energy.sky * SKY_BALANCE.ibl;
    this.ambient.color.set("#22334f").lerp(this.moonlitAmbient, palette.night);
    this.ambient.intensity = energy.floor;

    this.fog.color.copy(palette.fog);
    this.fog.density = resolved.fogDensity;

    if (this.shoreDirty) {
      const interval = Math.max(0, this.options.shoreRebuildSeconds ?? 0.5);
      if (
        this.shoreField === null ||
        this.shoreField.stats.columns === 0 ||
        clock.elapsedSeconds - this.lastShoreRebuild >= interval
      ) {
        this.flushShoreField();
      }
    }
    this.applyWaterUniforms(solar, sun, palette, resolved, clock.elapsedSeconds);
    this.updateWeatherSystems(resolved, palette, clock.elapsedSeconds, camera.position);

    let triangles = 0;
    for (const mesh of this.waterMeshes.values()) {
      const stats = mesh.userData.water as { triangles?: number } | undefined;
      triangles += stats?.triangles ?? 0;
    }
    this.stateValue = {
      sun: solar,
      sunDirection: solar.direction,
      daylight: palette.daylight,
      night: palette.night,
      sunset: palette.sunset,
      cloudCover: resolved.cloudCover,
      precipitation: resolved.precipitation,
      fog: resolved.fog,
      wetness: resolved.wetness,
      fogDensity: resolved.fogDensity,
      mist: resolved.mist,
      exposure: palette.exposure,
      waterLevel: this.waterLevel,
      waterChunks: this.waterMeshes.size,
      waterTriangles: triangles,
      waterDrawCalls: this.waterMeshes.size,
      sunIntensity: sun.intensity,
      lightning: strike.flash,
    };
    return this.stateValue;
  }

  get waterLevel(): number {
    return this.options.waterLevel ?? DEFAULT_WATER_LEVEL;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const id of [...this.waterMeshes.keys()]) this.detachChunk(id);
    this.scene.remove(this.waterGroup);
    this.scene.remove(this.sky.mesh);
    this.sky.dispose();
    this.scene.remove(this.sunLight, this.sunTarget, this.hemisphere, this.ambient);
    disposeWaterMaterial(this.waterMaterial);
    this.rain?.dispose();
    if (this.rain) this.scene.remove(this.rain.object);
    this.mist.dispose();
    this.weatherDetail.dispose();
    this.scene.remove(this.mist.object);
    this.shoreField?.dispose();
    this.scene.fog = this.previousFog;
    if (this.dynamicIbl) {
      this.scene.environment = this.previousEnvironment;
      this.scene.environmentIntensity = this.previousEnvironmentIntensity;
      this.dynamicIbl.dispose();
    }
  }

  private solarOptions() {
    return {
      latitude: this.options.latitude,
      longitude: this.options.longitude,
      utcOffsetHours: this.options.utcOffsetHours,
    };
  }

  private applyWaterUniforms(
    solar: SolarPosition,
    sun: ReturnType<typeof sunLight>,
    palette: ReturnType<typeof skyPalette>,
    weather: ResolvedWeather,
    elapsedSeconds: number,
  ): void {
    const uniforms = this.waterUniforms;
    uniforms.uWaterTime.value = elapsedSeconds;
    uniforms.uSkyZenith.value.copy(palette.zenith);
    uniforms.uSkyHorizon.value.copy(palette.horizon);
    uniforms.uSkyTint.value.copy(palette.sunTint);
    uniforms.uSkyGlow.value = palette.sunset;
    uniforms.uCloudCover.value = weather.cloudCover;
    uniforms.uCloudColor.value.copy(palette.cloud).lerp(palette.cloudShadow, 0.42);
    uniforms.uChop.value = 0.32 + weather.cloudCover * 0.3;
    uniforms.uSunDirection.value.set(solar.direction.x, solar.direction.y, solar.direction.z);
    uniforms.uSunColor.value.setRGB(sun.color.r, sun.color.g, sun.color.b);
    uniforms.uSunIntensity.value = sun.intensity;
    uniforms.uFogColor.value.copy(palette.fog);
    uniforms.uFogDensity.value = weather.fogDensity;
    uniforms.uRain.value = weather.rainIntensity;
    uniforms.uDaylight.value = palette.daylight;
    uniforms.uShoreMax.value = this.shoreField ? this.shoreField.stats.maxDistance : 140;

    if (!this.shoreField || this.shoreField.stats.columns < 2) {
      uniforms.uShoreEnabled.value = 0;
      return;
    }
    const bounds = this.shoreField.bounds;
    if (!bounds) {
      uniforms.uShoreEnabled.value = 0;
      return;
    }
    uniforms.uShoreTexture.value = this.shoreField.texture;
    uniforms.uShoreOrigin.value.set(bounds.minX, bounds.minZ);
    uniforms.uShoreSpan.value.set(
      Math.max(1, bounds.maxX - bounds.minX),
      Math.max(1, bounds.maxZ - bounds.minZ),
    );
    uniforms.uShoreEnabled.value = 1;
  }

  private updateWeatherSystems(
    weather: ResolvedWeather,
    palette: ReturnType<typeof skyPalette>,
    elapsedSeconds: number,
    cameraPosition: Vec3,
  ): void {
    if (this.rain) {
      this.rain.setIntensity(weather.rainIntensity);
      this.rain.setColor(palette.fog, palette.cloud);
      this.rain.update(elapsedSeconds, cameraPosition);
    }
    this.mist.setState(
      weather.mist * 0.85,
      palette.fog.clone().lerp(palette.horizon, 0.4),
      palette.sunTint,
      palette.sunset * palette.daylight,
    );
    this.mist.update(elapsedSeconds, cameraPosition);
    this.mist.object.position.y = this.waterLevel + 1.4;
  }
}
