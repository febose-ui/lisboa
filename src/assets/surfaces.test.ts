import {
  BufferAttribute,
  BufferGeometry,
  Group,
  InterleavedBuffer,
  InterleavedBufferAttribute,
  Mesh,
  MeshStandardMaterial,
  Raycaster,
  Vector3,
} from "three";
import { expect, it } from "vitest";
import { bakeSurfaces } from "./surfaces";

it("expands quantized parts before transforming, merging and raycasting in metres", () => {
  const source = new BufferGeometry();
  source.setAttribute(
    "position",
    new InterleavedBufferAttribute(
      new InterleavedBuffer(new Int16Array([0, 0, 0, 0, 32767, 0, 0, 0, 0, 32767, 0, 0]), 4),
      3,
      0,
      true,
    ),
  );
  source.setAttribute(
    "normal",
    new InterleavedBufferAttribute(
      new InterleavedBuffer(new Int8Array([0, 0, 127, 0, 0, 0, 127, 0, 0, 0, 127, 0]), 4),
      3,
      0,
      true,
    ),
  );
  source.setIndex([0, 1, 2]);
  const material = new MeshStandardMaterial();
  const root = new Group();
  const part = new Mesh(source, material);
  part.scale.setScalar(12);
  part.rotation.y = Math.PI / 2;
  part.position.set(5, 0, 7);
  root.add(part, new Mesh(source, material));
  const { geometry } = bakeSurfaces(root, () => ({ slot: "stone" })).get("stone")!;
  expect(geometry.boundingBox!.max.y).toBeCloseTo(12);
  expect(geometry.boundingBox!.min.z).toBeCloseTo(-5);
  expect(geometry.getAttribute("normal").getX(1)).toBeCloseTo(1);
  expect(geometry.getAttribute("position").getX(4)).toBeCloseTo(1);
  const ray = new Raycaster(new Vector3(10, 1, 4), new Vector3(-1, 0, 0));
  expect(ray.intersectObject(new Mesh(geometry, material))[0]?.distance).toBeCloseTo(5);
  expect(source.getAttribute("position").normalized).toBe(true);
  source.dispose();
  geometry.dispose();
  material.dispose();
});

it("rebases large surface indices and transforms each part without editing shared GLB buffers", () => {
  const root = new Group();
  const source = new BufferGeometry();
  const positions = new BufferAttribute(new Float32Array(32769 * 3), 3);
  positions.setXYZ(1, 3, 2, 1);
  source.setAttribute("position", positions);
  source.setIndex([0, 1, 32768]);
  const material = new MeshStandardMaterial();
  root.add(new Mesh(source, material));
  const second = new Mesh(source, material);
  second.position.x = 4;
  root.add(second);
  const geometry = bakeSurfaces(root, () => ({ slot: "stone" })).get("stone")!.geometry;
  expect(geometry.index!.array).toBeInstanceOf(Uint32Array);
  expect([...geometry.index!.array]).toEqual([0, 1, 32768, 32769, 32770, 65537]);
  expect(geometry.getAttribute("position").getX(32770)).toBe(7);
  expect(geometry.boundingBox!.max.x).toBe(7);
  expect([...source.index!.array]).toEqual([0, 1, 32768]);
  expect(positions.getX(1)).toBe(3);
  geometry.dispose();
  source.dispose();
  material.dispose();
});

it("retains requested attributes and baked occlusion when paint is applied separately", () => {
  const source = new BufferGeometry();
  source.setIndex([0, 1, 2]);
  source.setAttribute(
    "position",
    new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3),
  );
  source.setAttribute(
    "color",
    new BufferAttribute(new Uint8Array([51, 102, 255, 0, 0, 0, 0, 0, 0]), 3, true),
  );
  source.setAttribute("uv", new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1]), 2));
  const material = new MeshStandardMaterial({ color: 0xff0000 });
  const mesh = new Mesh(source, material);
  const { geometry, color } = bakeSurfaces(mesh, () => ({ slot: "paint", repaint: true }), [
    "uv",
  ]).get("paint")!;
  expect(color.getHex()).toBe(0xff0000);
  expect(geometry.getAttribute("color").getY(0)).toBeCloseTo(0.4);
  expect(geometry.getAttribute("uv").getX(1)).toBe(1);
  geometry.index!.setX(1, 2);
  expect(source.index!.getX(1)).toBe(1);
  const fixed = bakeSurfaces(mesh, () => ({ slot: "fixed" })).get("fixed")!.geometry;
  expect(fixed.getAttribute("color").getY(0)).toBe(0);
  expect(fixed.getAttribute("uv")).toBeUndefined();
  geometry.dispose();
  fixed.dispose();
  source.dispose();
  material.dispose();
});
