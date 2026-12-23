import { expect, it } from "vitest";
import { Vector3, type BufferGeometry } from "three";
import { artGeometry, mirrorX } from "./mesh";
import player from "./player.json";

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
