import * as THREE from "three";
import { beforeEach, describe, expect, it } from "vitest";
import type { ChunkId } from "../../contracts";
import { TagusEnvironment, edgeVertices, fixtureClock, loadEnvironmentFixture } from "./index";

function makeScene(): THREE.Scene {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#101820");
  scene.fog = new THREE.Fog("#101820", 100, 900);
  return scene;
}

function cameraAt(x: number, y: number, z: number): THREE.PerspectiveCamera {
  const camera = new THREE.PerspectiveCamera(55, 1.7, 0.5, 6000);
  camera.position.set(x, y, z);
  camera.lookAt(x, 0, z + 100);
  return camera;
}

describe("TagusEnvironment", () => {
  let scene: THREE.Scene;

  beforeEach(() => {
    scene = makeScene();
  });

  it("attaches fixture water with one mesh per water-bearing chunk", () => {
    const fixture = loadEnvironmentFixture("tagus-bank");
    const env = new TagusEnvironment(scene, { shoreField: false, rain: false });
    const stats = fixture.chunks.map((chunk) => env.attachChunk(chunk));
    const open = stats.filter((entry) => entry && entry.triangles > 0);
    expect(open.length).toBeGreaterThan(4);
    expect(env.waterChunkCount).toBe(open.length);
    expect(env.waterGroup.children).toHaveLength(open.length);
    for (const entry of open) {
      expect(entry?.drawCalls).toBe(1);
      expect(entry?.waterLevel).toBeCloseTo(0.35, 5);
    }
    env.dispose();
  });

  it("keeps water welded across a shared tile seam", () => {
    const fixture = loadEnvironmentFixture("tagus-bank");
    const env = new TagusEnvironment(scene, { shoreField: false, rain: false });
    for (const chunk of fixture.chunks) env.attachChunk(chunk);
    const west = env.waterGroup.children.find((child) => child.name === "water:0,1");
    const east = env.waterGroup.children.find((child) => child.name === "water:1,1");
    expect(west).toBeInstanceOf(THREE.Mesh);
    expect(east).toBeInstanceOf(THREE.Mesh);
    const westEdge = edgeVertices((west as THREE.Mesh).geometry, "x", 250);
    const eastEdge = edgeVertices((east as THREE.Mesh).geometry, "x", 250);
    expect(westEdge.length).toBeGreaterThan(3);
    expect(westEdge).toEqual(eastEdge);

    const north = env.waterGroup.children.find((child) => child.name === "water:2,0");
    const south = env.waterGroup.children.find((child) => child.name === "water:2,1");
    expect(north).toBeInstanceOf(THREE.Mesh);
    expect(south).toBeInstanceOf(THREE.Mesh);
    expect(edgeVertices((north as THREE.Mesh).geometry, "z", 250)).toEqual(
      edgeVertices((south as THREE.Mesh).geometry, "z", 250),
    );
    env.dispose();
  });

  it("drives the sun through morning, noon and night", () => {
    const fixture = loadEnvironmentFixture("seam-channel");
    const env = new TagusEnvironment(scene, { shoreField: false, rain: false });
    for (const chunk of fixture.chunks.slice(0, 1)) env.attachChunk(chunk);
    const camera = cameraAt(100, 20, 300);

    const morning = env.update(fixtureClock(8, { elapsedSeconds: 100 }), camera);
    const noon = env.update(fixtureClock(13, { elapsedSeconds: 200 }), camera);
    const night = env.update(fixtureClock(23, { elapsedSeconds: 300 }), camera);

    expect(morning.sun.altitude).toBeGreaterThan(10);
    expect(noon.sun.altitude).toBeGreaterThan(morning.sun.altitude);
    expect(night.sun.altitude).toBeLessThan(-10);
    expect(noon.daylight).toBeGreaterThan(0.95);
    expect(night.daylight).toBeLessThan(0.05);
    expect(noon.sunIntensity).toBeGreaterThan(morning.sunIntensity);
    expect(night.sunIntensity).toBe(0);
    expect(noon.exposure).toBeLessThan(night.exposure);
    expect(env.sunLight.intensity).toBeCloseTo(night.sunIntensity, 9);
    expect(env.sky.uniforms.uNight.value).toBeGreaterThan(0.9);
    env.dispose();
  });

  it("exposes wetness that rises in rain and dries afterwards", () => {
    const env = new TagusEnvironment(scene, { shoreField: false, rain: true });
    const fixture = loadEnvironmentFixture("seam-channel");
    env.attachChunk(fixture.chunks[0]!);
    const camera = cameraAt(100, 20, 300);

    const dry = env.update(fixtureClock(12, { elapsedSeconds: 0 }), camera);
    expect(dry.wetness).toBe(0);

    let wet = dry;
    for (let step = 1; step <= 6; step++) {
      wet = env.update(
        fixtureClock(12, { weatherKind: "rain", elapsedSeconds: step * 20 }),
        camera,
      );
    }
    expect(wet.wetness).toBeGreaterThan(0.6);
    expect(wet.precipitation).toBeGreaterThan(0.7);
    expect(env.rain?.object.visible).toBe(true);

    const drying = env.update(
      fixtureClock(12, { weatherKind: "clear", elapsedSeconds: 130 }),
      camera,
    );
    expect(drying.wetness).toBeLessThan(wet.wetness);
    expect(drying.wetness).toBeGreaterThan(0.5);
    env.dispose();
  });

  it("thickens fog and mist for foggy weather", () => {
    const env = new TagusEnvironment(scene, { shoreField: false, rain: false });
    const camera = cameraAt(100, 20, 300);
    const clear = env.update(fixtureClock(13, { elapsedSeconds: 0 }), camera);
    const fog = env.update(fixtureClock(13, { weatherKind: "fog", elapsedSeconds: 10 }), camera);
    expect(fog.fogDensity).toBeGreaterThan(clear.fogDensity * 4);
    expect(fog.mist).toBeGreaterThan(0.5);
    expect(env.mist.object.visible).toBe(true);
    expect(scene.fog).toBeInstanceOf(THREE.FogExp2);
    env.dispose();
  });

  it("uses the same optional haze floor for water and the streamed scene", () => {
    const env = new TagusEnvironment(scene, { minimumFogDensity: 0.00155, shoreField: false });
    const camera = cameraAt(100, 20, 300);
    const clear = env.update(fixtureClock(13, { weatherKind: "clear" }), camera);
    expect(clear.fogDensity).toBe(0.00155);
    expect((scene.fog as THREE.FogExp2).density).toBe(clear.fogDensity);
    expect(env.waterUniforms.uFogDensity.value).toBe(clear.fogDensity);
    const fog = env.update(fixtureClock(13, { weatherKind: "fog" }), camera);
    expect(fog.fogDensity).toBeGreaterThan(clear.fogDensity);
    env.dispose();
  });

  it("thins the haze floor for aerial views without touching real fog", () => {
    const env = new TagusEnvironment(scene, { minimumFogDensity: 0.0012, shoreField: false });
    const camera = cameraAt(0, 150, 0);
    env.hazeScale = 0.5;
    const clear = env.update(fixtureClock(13, { weatherKind: "clear" }), camera);
    expect(clear.fogDensity).toBeCloseTo(0.0006, 9);
    env.hazeScale = 1;
    const fog = env.update(fixtureClock(13, { weatherKind: "fog" }), camera).fogDensity;
    env.hazeScale = 0.5;
    expect(env.update(fixtureClock(13, { weatherKind: "fog" }), camera).fogDensity).toBe(fog);
    env.dispose();
  });

  it("moves the shadow map in whole texels as the camera moves", () => {
    const env = new TagusEnvironment(scene, { shadows: true, shoreField: false });
    const { camera: frustum, mapSize } = env.sunLight.shadow;
    const texel = (frustum.right - frustum.left) / mapSize.x;
    const offsets = [0, 0.03, 0.11, 0.4, 1.7].map((x) => {
      env.update(fixtureClock(10), cameraAt(x, 5, x * 0.6));
      const back = env.sunLight.position.clone().sub(env.sunTarget.position).normalize();
      const right = new THREE.Vector3(0, 1, 0).cross(back).normalize();
      const up = back.clone().cross(right);
      return [env.sunTarget.position.dot(right), env.sunTarget.position.dot(up)];
    });
    for (const offset of offsets.flat())
      expect(Math.abs(offset / texel - Math.round(offset / texel))).toBeLessThan(1e-3);
    env.dispose();
  });

  it("samples the shoreline field across the loaded set", () => {
    const fixture = loadEnvironmentFixture("tagus-bank");
    const env = new TagusEnvironment(scene, { shoreField: { cellSize: 6 } });
    for (const chunk of fixture.chunks) env.attachChunk(chunk);
    const stats = env.flushShoreField();
    expect(stats).not.toBeNull();
    expect(stats?.waterCells).toBeGreaterThan(0);
    env.update(fixtureClock(13, { elapsedSeconds: 0 }), cameraAt(500, 30, 100));
    expect(env.waterUniforms.uShoreEnabled.value).toBe(1);
    expect(env.waterUniforms.uShoreTexture.value).toBe(env.shoreField?.texture);
    const nearBank = env.shoreField?.distanceAt(fixture.shoreHint.x, fixture.shoreHint.z + 2);
    const deep = env.shoreField?.distanceAt(fixture.shoreHint.x, fixture.shoreHint.z + 180);
    expect(nearBank).toBeLessThan(deep as number);
    env.dispose();
  });

  it("is deterministic for the same clock sequence", () => {
    const fixture = loadEnvironmentFixture("tagus-bank");
    function run() {
      const target = makeScene();
      const env = new TagusEnvironment(target, { shoreField: { cellSize: 8 } });
      for (const chunk of fixture.chunks) env.attachChunk(chunk);
      const camera = cameraAt(500, 30, 100);
      for (let step = 0; step < 8; step++) {
        env.update(
          fixtureClock(6 + step * 2, {
            weatherKind: step > 4 ? "rain" : "clear",
            elapsedSeconds: step * 30,
          }),
          camera,
        );
      }
      const snapshot = {
        state: env.state,
        sky: env.sky.uniforms.uNight.value,
        waterTime: env.waterUniforms.uWaterTime.value,
        wetness: env.state.wetness,
        shore: env.shoreField
          ? {
              columns: env.shoreField.stats.columns,
              rows: env.shoreField.stats.rows,
              waterCells: env.shoreField.stats.waterCells,
              landCells: env.shoreField.stats.landCells,
              cellSize: env.shoreField.stats.cellSize,
            }
          : null,
      };
      env.dispose();
      return snapshot;
    }
    expect(run()).toEqual(run());
  });

  it("selects the software sky and water shaders when asked", () => {
    const env = new TagusEnvironment(scene, { shoreField: false, rain: false, software: true });
    expect(env.sky.material.userData.software).toBe(true);
    expect(env.waterMaterial.userData.software).toBe(true);
    expect(env.sky.material.fragmentShader).not.toContain("lisboaFbm");
    expect(env.waterMaterial.fragmentShader).not.toContain("lisboaValueNoise");
    env.dispose();
  });

  it("restores the scene and stops responding after disposal", () => {
    const fixture = loadEnvironmentFixture("seam-channel");
    const baseline = scene.children.length;
    const env = new TagusEnvironment(scene, { shoreField: true, rain: true, shadows: true });
    expect(scene.children.length).toBeGreaterThan(baseline);
    for (const chunk of fixture.chunks) env.attachChunk(chunk);
    const id = "3,1" as ChunkId;
    expect(env.detachChunk(id)).toBe(true);
    expect(env.detachChunk(id)).toBe(false);
    env.dispose();
    expect(scene.children.length).toBe(baseline);
    expect(scene.fog).toBeInstanceOf(THREE.Fog);
    expect(env.update(fixtureClock(12), cameraAt(0, 0, 0)).waterChunks).toBe(0);
    expect(env.attachChunk(fixture.chunks[0]!)).toBeUndefined();
  });
});
