import { Texture, WebGLRenderTarget, type WebGLRenderer } from "three";
import { expect, it } from "vitest";
import { BloomPyramid, bloomSizes } from "./bloom";
import { createGradedOutput } from "./grade-output";

it("keeps odd edges and clamps small mip levels to a texel", () => {
  expect(bloomSizes(15, 9)).toEqual([
    [8, 5],
    [4, 3],
    [2, 2],
    [1, 1],
    [1, 1],
  ]);
  expect(bloomSizes(2048, 1152).at(-1)).toEqual([64, 36]);
});

it("reconstructs into separate HDR targets and restores the incoming binding", () => {
  const pass = new BloomPyramid({ value: new Texture() });
  pass.setSize(2048, 1152);
  const read = new WebGLRenderTarget(2048, 1152);
  const targets: WebGLRenderTarget[] = [];
  const renderer = {
    getRenderTarget: () => read,
    setRenderTarget: (target: WebGLRenderTarget) => targets.push(target),
    render() {},
    toneMappingExposure: 1,
  } as unknown as WebGLRenderer;
  pass.render(renderer, read, read);
  expect(targets.map((t) => t.width)).toEqual([1024, 512, 256, 128, 64, 128, 256, 512, 1024, 2048]);
  expect(new Set(targets).size).toBe(10);
  expect(targets.at(-2)?.texture).toBe(pass.texture);
  expect(targets.at(-1)).toBe(read);
  expect(pass.needsSwap).toBe(false);
  pass.dispose();
  read.dispose();
});

it("returns the extracted light before tone mapping with bounded energy", () => {
  const grade = createGradedOutput();
  const texture = new Texture();
  grade.setBloom(texture, 2);
  expect(grade.pass.uniforms.gradeScatter!.value).toBe(1);
  expect(grade.pass.uniforms.gradeBloom!.value).toBe(texture);
  const shader = grade.pass.material.fragmentShader;
  expect(shader).toContain("texture2D(gradeBloom,vUv).rgb - local");
  expect(shader.indexOf("texture2D(gradeBloom")).toBeLessThan(
    shader.indexOf("ToneMapping( gl_FragColor.rgb )"),
  );
  grade.setBloom(texture, 0);
  expect(grade.pass.uniforms.gradeBloom!.value).toBeNull();
});
