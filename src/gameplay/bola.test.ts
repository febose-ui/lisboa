import { readFileSync } from "node:fs";
import { Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { expect, it } from "vitest";
import { bakeSculpts } from "../world/landmarks/lisbon/sculpts";
import { radius } from "./leash";

it("matches the stitched ball and wrist reel to their physical sizes and exterior normals", async () => {
  const bytes = readFileSync(new URL("../assets/models/bola.glb", import.meta.url));
  const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, "");
  const parts = bakeSculpts(scene);
  expect([...parts.keys()].sort()).toEqual(["bola", "punho"]);
  let triangles = 0;
  const point = new Vector3();
  const normal = new Vector3();
  for (const [name, shape] of parts) {
    const vertices = shape.getAttribute("position");
    const normals = shape.getAttribute("normal");
    triangles += (shape.index?.count ?? vertices.count) / 3;
    expect(shape.getAttribute("color").count).toBe(vertices.count);
    for (let i = 0; i < vertices.count; i++) {
      point.fromBufferAttribute(vertices, i);
      normal.fromBufferAttribute(normals, i);
      expect(normal.length()).toBeCloseTo(1, 2);
      if (name === "bola") expect(Math.abs(point.length() - radius)).toBeLessThan(0.008);
      else expect(point.length()).toBeLessThan(0.09);
      expect(point.dot(normal)).toBeGreaterThan(0);
    }
    shape.dispose();
  }
  expect(triangles).toBeLessThan(400);
});
