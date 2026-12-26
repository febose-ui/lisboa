import { BoxGeometry, BufferAttribute, BufferGeometry } from "three";
import { expect, it } from "vitest";
import { setStaticBounds } from "./static-bounds";

it("matches the renderer's culling bounds for static, empty and normalised positions", () => {
  for (const shape of [
    new BoxGeometry(17, 2, 5).rotateY(0.72).translate(67, 3.85, -5437),
    new BufferGeometry().setAttribute("position", new BufferAttribute(new Float32Array(), 3)),
    new BufferGeometry().setAttribute(
      "position",
      new BufferAttribute(new Int8Array([24, 62, -36, -44, 99, -126]), 3, true),
    ),
  ]) {
    setStaticBounds(shape);
    const box = shape.boundingBox!.clone();
    const sphere = shape.boundingSphere!.clone();
    shape.computeBoundingBox();
    shape.computeBoundingSphere();
    expect(shape.boundingBox).toEqual(box);
    expect(shape.boundingSphere).toEqual(sphere);
    shape.dispose();
  }
});
