import { MeshStandardMaterial, type WebGLRenderer } from "three";
import { describe, expect, it, vi } from "vitest";
import type { TerrainSampler, Vec3, WorldChunk } from "../contracts";
import { createStreetLighting } from "./lisbon-lamp-pools";
import { wallLanterns } from "./lisbon-street-inventory";

const ground: TerrainSampler = { getHeightAt: () => 14, raycastGround: () => undefined };
const block = (reverse = false) => {
  const ring = [
    { x: 0, z: 0 },
    { x: 70, z: 0 },
    { x: 70, z: 16 },
    { x: 0, z: 16 },
  ];
  return {
    bounds: { minX: -50, maxX: 200, minZ: -50, maxZ: 200 },
    lod: 0,
    buildings: [
      {
        footprint: { outer: reverse ? ring.reverse() : ring, holes: [] },
        tags: { building: "yes" },
      },
    ],
    roads: [
      {
        class: "pedestrian",
        layer: 0,
        points: [
          { x: 0, y: 14, z: -6 },
          { x: 75, y: 14, z: -6 },
        ],
      },
    ],
  } as unknown as WorldChunk;
};

describe("street lanterns", () => {
  it.each([true, false])("mounts above the footway, facing the street, winding %s", (reverse) => {
    const fixtures = wallLanterns(block(reverse), [], ground);
    expect(fixtures).toHaveLength(4);
    for (const light of fixtures) {
      expect(light.z).toBe(0);
      expect(Math.cos(light.yaw)).toBeCloseTo(-1);
      expect(light.y).toBe(14);
    }
    expect(wallLanterns(block(reverse), [[35, -3, 1]], ground)).toHaveLength(4);
  });
  it("omits ungrounded brackets and distant geometry", () => {
    expect(wallLanterns(block(), [], { ...ground, getHeightAt: () => undefined })).toEqual([]);
    expect(wallLanterns({ ...block(), lod: 1 }, [], ground)).toEqual([]);
  });
});

describe("street light field", () => {
  const lamp = { x: 2.5, y: 14, z: 3.5 };
  it("lights a car continuously through a pool and caps overlapping sources", () => {
    const field = createStreetLighting();
    const bake = vi.fn((add: (p: Vec3) => void) => {
      add(lamp);
      add(lamp);
    });
    field.update(lamp, 0, 0, bake);
    expect(bake).not.toHaveBeenCalled();
    field.update(lamp, 0, 1, bake);
    expect(field.sample(lamp)).toBe(1);
    expect(field.sample({ ...lamp, x: 6 })).toBeGreaterThan(field.sample({ ...lamp, x: 9 }));
    expect(field.sample({ ...lamp, x: 15 })).toBe(0);
    field.update(lamp, 0, 0.4, bake);
    expect(field.sample(lamp)).toBeCloseTo(0.4);
    expect(bake).toHaveBeenCalledTimes(1);
    field.update(lamp, 0, 0, bake);
    expect(field.sample(lamp)).toBe(0);
    field.dispose();
  });

  it("composes with material patches and shares live beam uniforms", () => {
    const field = createStreetLighting();
    const material = new MeshStandardMaterial();
    const base = vi.fn();
    material.onBeforeCompile = base as typeof material.onBeforeCompile;
    const baseKey = material.customProgramCacheKey();
    field.apply(material);
    expect(material.customProgramCacheKey()).not.toBe(baseKey);
    const shader = {
      uniforms: {},
      vertexShader: "#include <common>\n#include <begin_vertex>",
      fragmentShader: "#include <common>\n#include <emissivemap_fragment>",
    } as unknown as Parameters<typeof material.onBeforeCompile>[0];
    const renderer = {} as WebGLRenderer;
    material.onBeforeCompile(shader, renderer);
    expect(base).toHaveBeenCalledWith(shader, renderer);
    expect(shader.vertexShader).toContain("streetPoint");
    expect(shader.fragmentShader).toContain("beamWidth=side/spread");
    expect(shader.uniforms.streetField).toBeTruthy();
    field.headlights({ x: 10, y: 2, z: 20 }, 0, 2, 0.5);
    expect(shader.uniforms.dippedBeam?.value.toArray()).toEqual([10, 18, -0, -1]);
    expect(shader.uniforms.beamLevel?.value.toArray()).toEqual([2, 0.5]);
    material.dispose();
    field.dispose();
  });

  it("rebuilds on eviction or travel, preserving the world grid between updates", () => {
    const field = createStreetLighting();
    field.update(lamp, 1, 1, (add) => add(lamp));
    const near = field.sample({ ...lamp, x: 4.7 });
    field.update({ x: -42, z: 12 }, 1, 1, (add) => add(lamp));
    expect(field.sample({ ...lamp, x: 4.7 })).toBeCloseTo(near);
    field.update(lamp, 2, 1, () => {});
    expect(field.sample(lamp)).toBe(0);
    field.update({ x: 300, z: 200 }, 3, 1, (add) => add(lamp));
    expect(field.sample(lamp)).toBe(0);
    field.dispose();
  });
});
