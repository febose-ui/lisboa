import { Matrix4, PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import {
  accumulationWeight,
  clipToBox,
  halton,
  isCameraCut,
  jitterSequence,
  jitterTerms,
  karisWeight,
  settlingBlend,
  rgbToYCoCg,
  TAA_POLICY,
  temporalBlend,
  yCoCgToRgb,
} from "./taa-math";

describe("Halton jitter", () => {
  it("matches the published radical inverses", () => {
    expect([1, 2, 3, 4].map((i) => halton(i, 2))).toEqual([0.5, 0.25, 0.75, 0.125]);
    expect(halton(1, 3)).toBeCloseTo(1 / 3);
    expect(halton(2, 3)).toBeCloseTo(2 / 3);
    expect(halton(3, 3)).toBeCloseTo(1 / 9);
    expect(halton(0, 2)).toBe(0);
  });

  it("covers the pixel without bias over one cycle", () => {
    const samples = jitterSequence(TAA_POLICY.samples);
    expect(samples).toHaveLength(8);
    for (const [x, y] of samples) {
      expect(x).toBeGreaterThanOrEqual(-0.5);
      expect(x).toBeLessThan(0.5);
      expect(y).toBeGreaterThanOrEqual(-0.5);
      expect(y).toBeLessThan(0.5);
    }
    const meanX = samples.reduce((sum, [x]) => sum + x, 0) / samples.length;
    const meanY = samples.reduce((sum, [, y]) => sum + y, 0) / samples.length;
    expect(Math.abs(meanX)).toBeLessThan(0.07);
    expect(Math.abs(meanY)).toBeLessThan(0.07);
    // Every quadrant of the pixel is visited.
    const quadrants = new Set(samples.map(([x, y]) => `${x < 0}${y < 0}`));
    expect(quadrants.size).toBe(4);
  });

  it("moves a projected point by exactly the requested pixel offset", () => {
    const camera = new PerspectiveCamera(55, 16 / 9, 0.5, 2000);
    camera.updateMatrixWorld();
    const width = 1920,
      height = 1080;
    const point = new Vector3(3, 2, -40);
    const plain = point.clone().project(camera);
    const terms = jitterTerms(0.25, -0.5, width, height);
    const jittered = camera.projectionMatrix.clone();
    jittered.elements[8] += terms.x;
    jittered.elements[9] += terms.y;
    const moved = point.clone().applyMatrix4(camera.matrixWorldInverse).applyMatrix4(jittered);
    expect(((moved.x - plain.x) * width) / 2).toBeCloseTo(0.25, 6);
    expect(((moved.y - plain.y) * height) / 2).toBeCloseTo(-0.5, 6);
    // The shift is the same at every depth, so it is a pure screen translation.
    const far = new Vector3(-30, 5, -900);
    const farPlain = far.clone().project(camera);
    const farMoved = far.clone().applyMatrix4(new Matrix4().copy(jittered));
    expect(((farMoved.x - farPlain.x) * width) / 2).toBeCloseTo(0.25, 6);
  });
});

describe("temporal resolve weights", () => {
  it("accumulates still pixels and lets moving pixels follow the frame", () => {
    expect(temporalBlend(0, true)).toBe(TAA_POLICY.stillBlend);
    expect(temporalBlend(2, true)).toBeGreaterThan(TAA_POLICY.stillBlend);
    expect(temporalBlend(200, true)).toBe(TAA_POLICY.movingBlend);
    expect(temporalBlend(0, false)).toBe(1);
    expect(temporalBlend(Number.NaN, true)).toBe(1);
  });

  it("weights bright samples down so a single highlight cannot dominate", () => {
    expect(karisWeight(0, 0, 0)).toBe(1);
    expect(karisWeight(8, 8, 8)).toBeCloseTo(1 / 9);
    expect(karisWeight(-1, -1, -1)).toBe(1);
  });

  it("round-trips YCoCg", () => {
    for (const colour of [
      [1, 0, 0],
      [0.2, 0.7, 0.1],
      [3.5, 2, 0.25],
    ] as const) {
      const [r, g, b] = colour;
      const back = yCoCgToRgb(...rgbToYCoCg(r, g, b));
      back.forEach((value, i) => expect(value).toBeCloseTo(colour[i]!, 10));
    }
  });

  it("clips stale history onto the neighbourhood box and keeps valid history", () => {
    const mean = [0.5, 0, 0] as const;
    const extent = [0.1, 0.05, 0.05] as const;
    expect(clipToBox([0.55, 0.01, -0.02], mean, extent)).toEqual([0.55, 0.01, -0.02]);
    const clipped = clipToBox([1.5, 0, 0], mean, extent);
    expect(clipped[0]).toBeCloseTo(0.6);
    // Clipping moves along the line to the mean, preserving hue direction.
    const diagonal = clipToBox([0.9, 0.2, 0], mean, extent);
    expect(diagonal[0]).toBeCloseTo(0.6);
    expect(diagonal[1]).toBeCloseTo(0.05);
  });

  it("treats a teleport as a cut and ordinary driving as continuous", () => {
    expect(isCameraCut(undefined, [0, 0, 0])).toBe(true);
    // 80 km/h at 30 fps moves about 0.74 m per frame.
    expect(isCameraCut([0, 2, 0], [0.74, 2, 0])).toBe(false);
    expect(isCameraCut([0, 2, 0], [400, 2, -120])).toBe(true);
  });
});

describe("settlingBlend", () => {
  it("starts at the still weight and eases to the settled weight", () => {
    expect(settlingBlend(0, 0.04, 0.006, 64)).toBeCloseTo(0.04);
    expect(settlingBlend(32, 0.04, 0.006, 64)).toBeCloseTo(0.023);
    expect(settlingBlend(64, 0.04, 0.006, 64)).toBeCloseTo(0.006);
    expect(settlingBlend(1000, 0.04, 0.006, 64)).toBeCloseTo(0.006);
  });

  it("never raises the weight above the still weight", () => {
    expect(settlingBlend(64, 0.01, 0.05, 64)).toBeCloseTo(0.01);
  });
});

describe("accumulationWeight", () => {
  it("averages the first jitter cycle evenly after a reset", () => {
    // Blending sample n with weight 1/(n+1) is the running mean.
    let mean = 0;
    const samples = [8, 0, 4, 2, 6, 1, 7, 3];
    samples.forEach((value, n) => {
      mean += (value - mean) * accumulationWeight(n);
    });
    expect(mean).toBeCloseTo(samples.reduce((a, b) => a + b) / samples.length);
  });

  it("falls below the still weight after a second", () => {
    expect(accumulationWeight(0)).toBe(1);
    expect(accumulationWeight(60)).toBeLessThan(TAA_POLICY.stillBlend);
  });
});
