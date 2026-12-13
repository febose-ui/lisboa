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
import { sunFilter, penumbraScale } from "./soft-sun";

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
