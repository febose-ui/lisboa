import * as THREE from "three";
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
  /** Optional renderer for exposure control. Never required. */
  readonly renderer?: THREE.WebGLRenderer;
  readonly shadows?: boolean;
  readonly skyRadius?: number;
  /** Clear-air haze for views that end at the currently streamed horizon. */
  readonly minimumFogDensity?: number;
  readonly rain?: boolean | { readonly drops?: number; readonly radius?: number };
  readonly palette?: Partial<WaterPalette>;
  /** Software renderers use the gradient sky and flat-fresnel water shaders. */
  readonly software?: boolean;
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
}

const DEFAULT_WATER_LEVEL = 0.35;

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

  /** Thins the clear-air haze floor, for views from high above the streets. */
  hazeScale = 1;
  /** Metres the shadow frustum leads the camera along its line of sight. */
  shadowLead = 0;

  private readonly shadowFocus = new THREE.Vector3();
  private readonly shadowRight = new THREE.Vector3();
  private readonly shadowUp = new THREE.Vector3();
  private readonly options: TagusEnvironmentOptions;
  private readonly loadedChunks = new Map<ChunkId, WorldChunk>();
  private readonly waterMeshes = new Map<ChunkId, THREE.Mesh>();
  private readonly previousFog: THREE.Scene["fog"];
  private readonly moonlitAmbient = new THREE.Color("#8497c6");
  private readonly fog: THREE.FogExp2;
  private readonly previousExposure: number | undefined;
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
    this.fog = new THREE.FogExp2("#c6d7e4", 0.0002);
    scene.fog = this.fog;

    this.sky = createSkyDome({ radius: options.skyRadius, software: options.software });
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

    this.hemisphere = new THREE.HemisphereLight("#c6d7e4", "#5a5344", 0.7);
    this.hemisphere.name = "lisbon-sky-bounce";
    this.ambient = new THREE.AmbientLight("#20304a", 0.08);
    this.ambient.name = "lisbon-night-floor";
    scene.add(this.hemisphere, this.ambient);

    const water = createWaterMaterial({ palette: options.palette, software: options.software });
    this.waterMaterial = water.material;
    this.waterUniforms = water.uniforms;
    this.waterUniforms.uShoreMax.value = 140;
    this.waterMaterial.userData.shoreFallback = water.uniforms.uShoreTexture.value;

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

    this.mist = createMistBand();
    scene.add(this.mist.object);

    this.previousExposure = options.renderer?.toneMappingExposure;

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
    };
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
    this.loadedChunks.set(chunk.id, chunk);
    this.shoreDirty = true;
    if (chunk.water.length === 0) return undefined;

    const built = buildChunkWaterGeometry(chunk, { waterLevel: this.waterLevel });
    if (built.stats.triangles === 0) {
      built.geometry.dispose();
      return built.stats;
    }
    const mesh = new THREE.Mesh(built.geometry, this.waterMaterial);
    mesh.name = `water:${chunk.id}`;
    // Drawn after opaque buildings and terrain so hidden water is depth-rejected.
    mesh.renderOrder = 1;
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
    if (this.loadedChunks.delete(id)) this.shoreDirty = true;
    if (!mesh) return false;
    this.waterGroup.remove(mesh);
    mesh.geometry.dispose();
    this.waterMeshes.delete(id);
    return true;
  }

  /** Rebuild the shoreline field after a batch of attaches, without a frame. */
  flushShoreField(): ShoreFieldStats | null {
    if (!this.shoreField) return null;
    this.shoreField.rebuild([...this.loadedChunks.values()]);
    this.shoreDirty = false;
    this.lastShoreRebuild = this.lastElapsed;
    return this.shoreField.stats;
  }

  update(clock: ClockState, camera: THREE.Camera): EnvironmentState {
    if (this.disposed) return this.stateValue;
    const delta = Math.min(5, Math.max(0, clock.elapsedSeconds - this.lastElapsed));
    this.lastElapsed = clock.elapsedSeconds;

    const dayOfYear = dayOfYearFromClock(clock.day, this.options.startDayOfYear ?? 172);
    const solar = solarPosition(clock.timeOfDay, dayOfYear, this.solarOptions());
    const weather = resolveWeather(clock.weather, this.wetness, delta);
    const fogDensity = Math.max(
      weather.fogDensity,
      (this.options.minimumFogDensity ?? 0) * this.hazeScale,
    );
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
    skyUniforms.uTime.value = clock.elapsedSeconds;
    skyUniforms.uFogAmount.value =
      resolved.fogDensity > 0.0005 ? resolved.mist : resolved.fog * 0.4;
    applySkyPalette(this.sky, palette);
    this.sky.material.userData.palette = palette;

    this.sunLight.color.setRGB(sun.color.r, sun.color.g, sun.color.b);
    this.sunLight.intensity = sun.intensity;
    const focus = this.aimShadow(camera, solar.direction);
    this.sunLight.position.set(
      focus.x + solar.direction.x * 1200,
      focus.y + solar.direction.y * 1200,
      focus.z + solar.direction.z * 1200,
    );
    this.sunTarget.position.copy(focus);
    this.sunTarget.updateMatrixWorld();

    this.hemisphere.color.copy(palette.zenith).lerp(palette.horizon, 0.55);
    this.hemisphere.groundColor.copy(palette.ground).multiplyScalar(1 + palette.daylight * 1.32);
    this.hemisphere.intensity = 0.24 + 1.52 * palette.daylight + resolved.cloudCover * 0.12;
    this.ambient.color.set("#22334f").lerp(this.moonlitAmbient, palette.night);
    this.ambient.intensity = 0.05 + 0.12 * palette.night;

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

    if (this.options.renderer) {
      this.options.renderer.toneMappingExposure = palette.exposure;
    }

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
    this.scene.remove(this.mist.object);
    this.shoreField?.dispose();
    this.scene.fog = this.previousFog;
    if (this.options.renderer && this.previousExposure !== undefined) {
      this.options.renderer.toneMappingExposure = this.previousExposure;
    }
  }

  /**
   * Centre the shadow map on what the camera is looking at, moving in whole
   * shadow texels. Without the snap every edge crawls as the camera moves.
   */
  private aimShadow(camera: THREE.Camera, sun: Vec3): THREE.Vector3 {
    const focus = this.shadowFocus;
    if (this.shadowLead > 0) {
      camera.getWorldDirection(focus).multiplyScalar(this.shadowLead).add(camera.position);
    } else {
      focus.copy(camera.position);
    }
    if (!this.sunLight.castShadow) return focus;
    const { camera: frustum, mapSize } = this.sunLight.shadow;
    const texel = (frustum.right - frustum.left) / Math.max(1, mapSize.x);
    // Same axes as the light camera: +Y up, looking back along the sun ray.
    this.shadowRight.set(sun.z, 0, -sun.x);
    if (this.shadowRight.lengthSq() < 1e-8) return focus;
    this.shadowRight.normalize();
    this.shadowUp.set(sun.x, sun.y, sun.z).cross(this.shadowRight).normalize();
    for (const axis of [this.shadowRight, this.shadowUp]) {
      const along = focus.dot(axis);
      focus.addScaledVector(axis, Math.round(along / texel) * texel - along);
    }
    return focus;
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
    uniforms.uSkyGlow.value = palette.sunset * 0.9 + palette.daylight * 0.15;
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
