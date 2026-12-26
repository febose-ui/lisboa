import { expect, it } from "vitest";
import { Vector3, type BufferGeometry } from "three";
import { artGeometry, mirrorX } from "./mesh";
import player from "./player.json";
import torreao from "./torreao.json";

function agreement(geometry: BufferGeometry) {
  const position = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");
  const index = geometry.index!;
  const [a, b, c, n] = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
  let agree = 0;
  for (let i = 0; i < index.count; i += 3) {
    a.fromBufferAttribute(position, index.getX(i));
    b.fromBufferAttribute(position, index.getX(i + 1)).sub(a);
    c.fromBufferAttribute(position, index.getX(i + 2)).sub(a);
    n.fromBufferAttribute(normal, index.getX(i));
    if (b.cross(c).dot(n) >= 0) agree++;
  }
  return agree / (index.count / 3);
}

it("keeps winding and normals together through export and reflection", () => {
  for (const key of ["head", "hair", "hand", "eye"]) {
    const geometry = artGeometry(player, key);
    expect(agreement(geometry), key).toBeGreaterThan(0.97);
    expect(agreement(mirrorX(geometry)), `${key} mirrored`).toBeGreaterThan(0.97);
    geometry.dispose();
  }
});

it("rejects a part the file does not contain", () => {
  expect(() => artGeometry(player, "wing")).toThrow("Missing art part wing");
});

it("decodes independent, editable vertex and index buffers even for repeated pavilions", () => {
  const west = artGeometry(torreao, "stone");
  const east = artGeometry(torreao, "stone");
  for (const name of ["position", "normal", "color", "uv"]) {
    const left = west.getAttribute(name);
    const right = east.getAttribute(name);
    expect(left.array).toBeInstanceOf(Float32Array);
    expect(left.getX(0)).toBe(right.getX(0));
    left.setX(0, left.getX(0) + 1);
    expect(left.getX(0)).not.toBe(right.getX(0));
  }
  west.index!.setX(0, west.index!.getX(0) + 1);
  expect(west.index!.getX(0)).not.toBe(east.index!.getX(0));
  west.dispose();
  east.dispose();
});
