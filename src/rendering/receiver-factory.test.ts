import { expect, it, vi } from "vitest";
import {
  Mesh,
  MeshStandardMaterial,
  MeshBasicMaterial,
  Scene,
  MeshLambertMaterial,
  type WebGLRenderer,
  PerspectiveCamera,
  ShaderLib,
} from "three";
import { receiverFactory } from "./receiver-factory";
import { sunFilter, penumbraScale, vogelOffsets } from "./soft-sun";

it("registers streamed and replaced receivers once and releases disposed materials", () => {
  const draw = vi.fn();
  const renderer = { renderBufferDirect: draw } as unknown as WebGLRenderer;
  const scene = new Scene();
  const mesh = new Mesh(undefined, new MeshStandardMaterial());
  scene.add(mesh);
  const restore = vi.fn(),
    prepare = vi.fn(() => restore);
  const factory = receiverFactory(renderer, scene, prepare);
  expect(factory.count).toBe(1);
  const later = new MeshLambertMaterial();
  for (const material of [later, later, new MeshBasicMaterial()])
    renderer.renderBufferDirect(new PerspectiveCamera(), scene, mesh.geometry, material, mesh, {
      start: 0,
      count: 3,
      materialIndex: 0,
    });
  expect(factory.count).toBe(2);
  expect(draw).toHaveBeenCalledTimes(3);
  later.dispose();
  expect(factory.count).toBe(1);
  factory.dispose();
  expect(restore).toHaveBeenCalledTimes(2);
  expect(renderer.renderBufferDirect).toBe(draw);
});
it("uses depth sampling for contact hardening and leaves comparison sampling intact for PCF", () => {
  const source = ShaderLib.standard.fragmentShader;
  expect(sunFilter(source, true, false)).toContain("float blocker");
  expect(sunFilter(source, false, false)).toContain("#include <shadowmap_pars_fragment>");
  expect(penumbraScale(0.125, 2000)).toBeCloseTo(penumbraScale(0.25, 2000) * 2);
});

it("preserves the original blocker and filter positions under texel jitter", () => {
  for (const phase of [0, 1.57]) {
    const offsets = vogelOffsets(phase);
    expect(offsets).toHaveLength(16);
    offsets.forEach(([x, y], i) => {
      const jitter = 4.93;
      const theta = jitter + phase + i * 2.39996323;
      const r = Math.sqrt((i + 0.5) / 16);
      expect(x * Math.cos(jitter) - y * Math.sin(jitter)).toBeCloseTo(r * Math.cos(theta), 8);
      expect(x * Math.sin(jitter) + y * Math.cos(jitter)).toBeCloseTo(r * Math.sin(theta), 8);
    });
  }
});
