import { describe, expect, it } from "vitest";
import { Matrix4, PerspectiveCamera } from "three";
import { bandDifference, edgeMotion, panTransform } from "./swim-math.mjs";

const W = 64;
const H = 48;

/** A soft shadow edge (3 px ramp, 5:1) at column `edge`, rows all. */
function shadowEdge(edge: number) {
  const image = new Float32Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const t = Math.min(1, Math.max(0, (x + 0.5 - edge) / 3 + 0.5));
      image[y * W + x] = 30 + 120 * t;
    }
  return image;
}

function cameraAt(yaw: number) {
  const camera = new PerspectiveCamera(55, W / H, 0.1, 1000);
  camera.position.set(3, 1.5, -2);
  camera.rotation.set(-0.05, yaw, 0, "YXZ");
  camera.updateMatrixWorld();
  return { projection: camera.projectionMatrix.toArray(), world: camera.matrixWorld.toArray() };
}

const IDENTITY = new Matrix4().toArray();

describe("shadow swimming metric", () => {
  it("maps a pan back onto itself and composes to identity for one camera", () => {
    const same = panTransform(cameraAt(0.3), cameraAt(0.3));
    same.forEach((value, index) => expect(value).toBeCloseTo(IDENTITY[index]!, 9));
  });

  it("reads a static edge as still and a shifted edge as its shift", () => {
    const roi = [0, 0, W, H] as const;
    expect(edgeMotion(shadowEdge(30), shadowEdge(30), W, H, IDENTITY, roi).p95).toBeCloseTo(0, 6);
    const moved = edgeMotion(shadowEdge(30), shadowEdge(30.6), W, H, IDENTITY, roi);
    expect(moved.edges).toBeGreaterThan(0);
    // Exact in the ramp, over-reads where the ramp ends: the bound is conservative.
    expect(moved.p50).toBeGreaterThanOrEqual(0.55);
    expect(moved.p50).toBeLessThan(0.8);
  });

  it("ignores low-contrast texture edges", () => {
    const texture = new Float32Array(W * H).map((_, i) => 100 + ((i % W) % 4 < 2 ? 12 : 0));
    expect(edgeMotion(texture, texture, W, H, IDENTITY, [0, 0, W, H]).edges).toBe(0);
  });

  it("finds a seam band between two renders of one view", () => {
    const base = shadowEdge(30);
    const seam = Float32Array.from(base, (v, i) => (Math.floor(i / W) === 20 ? v + 8 : v));
    const same = bandDifference(base, base, W, H, [0, 0, W, H]);
    expect(same.worstRow).toBe(0);
    const band = bandDifference(base, seam, W, H, [0, 0, W, H]);
    expect(band.worstRow).toBeCloseTo(8, 6);
    expect(band.worstRowY).toBe(20);
  });
});
